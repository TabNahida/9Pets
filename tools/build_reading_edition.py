"""Enrich the existing streaming release, keeping original locales and story IDs."""
import gzip,json,sys,re
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from build_story_reels import UnityPy, read_bundle, compact
from translate_reels import load,glossary,REG,read
from story_english import INTRO, BIRTHDAYS, OUTFITS, TITLES, NOTES, STRINGS
from package_cinema import pin, MANIFEST, LIB
from pack_soundtracks import paths

def sequence(values):
    return values[0] if len(set(values))==1 else values

def build(web, bundle):
    dictionary={**load(),**glossary(),**STRINGS}
    def en(text):
        if not text:return ''
        if text in dictionary:return dictionary[text].replace('⁇','…').strip()
        return text if not re.search('[一-龥]',text) else ''
    terms={}
    def label(text):
        if text:
            words=en(text).rstrip('.')
            if words and words!=text:terms[text]=words
    for chapter in read(REG/'media/stories.json')['chapters']:
        label(chapter.get('hero'))
        label(chapter['title'])
        if chapter['kind']=='main' and 1<=chapter['id']<=len(TITLES):
            terms[chapter['title']]=TITLES[chapter['id']-1]
        for r in chapter['entries']:label(r['name'])
    for k,v in read(REG/'media/reading-notes.json').items():
        terms[v['text']]=NOTES.get(k,en(v['text']))
    characters={}
    bios=read(REG/'media/birthdays.json')['characters']
    for c in read(REG/'index.json')['characters']:
        cid=c['charId']
        char=read(REG/f'characters/{cid}.json')['character']
        if c.get('nameZh'):terms[c['nameZh']]=c['nameEn']
        lines=bios.get(cid,{}).get('lines',[])
        characters[cid]=dict(name=c['nameEn'],lines=BIRTHDAYS.get(cid,[en(x) for x in lines]),
            intro=INTRO.get(cid,en(char.get('intro'))),
            garments={s['skinId']:OUTFITS.get(s['skinId'],en(s.get('skinDescription'))) for s in char['skins']})
        assert len(characters[cid]['lines'])==len(lines) and all(characters[cid]['lines']),cid
    env=UnityPy.load(read_bundle(bundle)[0],path=str(LIB/'.unused'))
    table={o.peek_name():o for o in env.objects if o.type.name=='TextAsset'}
    out=web/'web-dialogue-05.zip'
    count=timed=missing=0
    original_titles={}
    with ZipFile(web/'web-dialogue-04.zip') as source, ZipFile(out,'w',ZIP_DEFLATED,compresslevel=3) as z:
        idx=json.loads(source.read('reslib/story/index.json'))
        events=json.loads(source.read('reslib/events.json'))['events']
        cinema=read(LIB/'story-video/index.json')
        sync=set()
        for name in source.namelist():
            raw=source.read(name)
            if name=='reslib/story/index.json':continue
            if not name.startswith('reslib/story/steps/'):
                z.writestr(name,raw)
                continue
            sid=Path(name).stem
            reel=json.loads(raw)
            info=idx['scripts'][sid]
            title=info['name']
            label(title)
            trimmed=re.sub(r'【[^】]*】','',title)
            group=re.sub(r'-?\d+(?:\.\d+)?$','',trimmed)
            if group and group not in terms:
                group_en=re.sub(r'^(?:\[.*?\]|【.*?】)?\s*','',terms.get(title,'')).rstrip('0123456789.- ')
                if group_en:terms[group]=group_en
            source_rows=json.loads(table['json_story_step_'+sid].read().m_Script.lstrip('\ufeff'))[2]
            for row in source_rows:
                f=reel['frames'].get(str(row[0]))
                if f is None:continue
                for typ,local,sub,*_ in row[9]:
                    if not local[0] and not sub:continue
                    if local[0] and local[2]:original_titles[local[0].strip()]=local[2].strip()
                    if typ in (3,8) and local[2]:terms[title]=local[2].strip()
                    f['card']=[typ,dict(zh=local[0],en=local[2] or en(local[0]),ja=local[4]),sub]
                dlg=row[2]
                f['hold']=sequence(dlg[1])
                if dlg[0] and any(dlg[17]): f['read']=sequence(dlg[17])
                if any(dlg[16]): f['textDelay']=sequence(dlg[16])
                if row[4][1] and any(row[4][5]):f['fade']=sequence(row[4][5])
                if f.get('fx'):
                    f['fx']=[[a[0],a[3],sequence(a[2]),a[4],sequence(a[5])] for a in row[5] if a[0]]
                timed+=1
                for key in ('names','text'):
                    item=f.get(key)
                    if not item or item.get('en'):continue
                    text=item.get('zh')
                    if text:
                        if not en(text):missing+=1;continue
                        item['en']=en(text)
                        if key=='text':count+=1;f['translated']=True
                for opt in f.get('options',[]):
                    if opt[0]:opt.append(en(opt[0]))
            if sid in cinema:
                for cut in cinema[sid]:
                    for step,_ in cut['cues']:
                        f=reel['frames'][str(step)]
                        for i in [f.get('audio'),*[r[0] for r in f.get('fx',[]) if r[1]==1]]:
                            sync.update(paths(events.get(str(i))))
            z.writestr(name+'.gz',gzip.compress(compact(reel).encode(),compresslevel=5,mtime=0))
        terms.update(original_titles)
        idx['compressed']=True
        z.writestr('reslib/story/index.json',compact(idx))
        for path in sync:z.write(LIB/'audio'/path,'reslib/sync/'+path)
        z.writestr('reslib/story/english.json',compact(dict(terms=terms,characters=characters)))
    print('frames',timed,'translated',count,'missing',missing,'synced',len(sync))
    data=read(MANIFEST)
    data.pop('web-dialogue-04.zip',None)
    data[out.name]=pin(out)
    MANIFEST.write_text(json.dumps(data,indent=2,sort_keys=True)+'\n',encoding='utf8',newline='\n')

if __name__=='__main__':
    build(Path(sys.argv[1]),Path(sys.argv[2]))
