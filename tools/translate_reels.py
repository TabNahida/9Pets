"""Build the English supplement locally with a converted opus-mt-zh-en model."""
from pathlib import Path
import os, sys, re, json, time
from zipfile import ZipFile
from collections import Counter

REG=Path('docs/registry/v1')
CACHE=Path('.tmp/reading-en.jsonl')
def read(path):
    return json.loads(Path(path).read_text('utf8'))
def walk(data):
    if isinstance(data,dict):
        for item in data.values():yield from walk(item)
    elif isinstance(data,list):
        for item in data:yield from walk(item)
    elif isinstance(data,str) and re.search('[一-龥]',data):
        yield data

def collect(web):
    words=[]
    for f in ('stories','reading-notes','birthdays'):
        words.extend(walk(read(REG/f'media/{f}.json')))
    for path in (REG/'characters').glob('*.json'):
        char=read(path)['character']
        words.extend(walk([char.get('intro'),*[s.get('skinDescription') for s in char['skins']]]))
    with ZipFile(web/'web-dialogue-04.zip') as z:
        words.extend(walk(json.loads(z.read('reslib/story/index.json'))))
        for name in z.namelist():
            if not name.startswith('reslib/story/steps/'):continue
            for f in json.loads(z.read(name))['frames'].values():
                for field in ('text','names'):
                    if f.get(field) and not f[field].get('en'):
                        words.extend(walk(f[field].get('zh')))
                words.extend(walk(f.get('options')))
    return sorted(set(words),key=lambda s:(len(s),s))

def load():
    if not CACHE.exists():return {}
    return dict(json.loads(line) for line in CACHE.read_text('utf8').split('\n') if line)

def glossary():
    names={x['nameZh']:x['nameEn'] for x in read(REG/'index.json')['characters'] if x['nameEn']}
    names.update({'维尔汀':'Vertin','司辰':'Timekeeper','十四行诗':'Sonetto','基金会':'Foundation',
                  '神秘学家':'arcanist','神秘术':'incantation','重塑之手':'Manus Vindictae','槲寄生':'Druvis III',
                  '阿尔卡纳':'Arcana','暴雨':'Storm','斯奈德':'Schneider','参观者Ⅰ':'Visitor I','参观者Ⅱ':'Visitor II'})
    return names

def translate(web):
    import torch, ctranslate2, sentencepiece as spm
    model=ctranslate2.Translator('.tmp/opus-fast',device='cuda',compute_type='float16')
    source=spm.SentencePieceProcessor(model_file='.tmp/opus-en/source.spm')
    target=spm.SentencePieceProcessor(model_file='.tmp/opus-en/target.spm')
    names=glossary()
    terms=re.compile('|'.join(map(re.escape,sorted((t for t in names if len(t)>1 and re.search('[一-龥]',t)),key=len,reverse=True))))
    words=[t for t in collect(web) if t not in existing or ('--names' in sys.argv and terms.search(t))]
    print('Remaining',len(words),flush=True)
    before=time.monotonic()
    with CACHE.open('a',encoding='utf8',newline='\n') as fp:
        for start in range(0,len(words),192):
            chunk=words[start:start+192]
            clean=[terms.sub(lambda m:' '+names[m.group()]+' ',w).strip() for w in chunk]
            tokens=[source.encode(w,out_type=str)+['</s>'] for w in clean]
            output=model.translate_batch(tokens,beam_size=2,max_batch_size=3072,batch_type='tokens',
                max_decoding_length=min(350,max(len(x) for x in tokens)*2+12),no_repeat_ngram_size=4)
            for w,translation in zip(chunk,output):
                line=target.decode(translation.hypotheses[0]).strip()
                fp.write(json.dumps([w,line],ensure_ascii=False)+'\n')
            fp.flush()
            if start%1920==0:print(start,round(time.monotonic()-before,1),w,line,flush=True)

if __name__=='__main__':
    existing=load()
    translate(Path(sys.argv[1]))
