"""Check every script against the exact release audio and emit language counts."""
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile
import csv
import gzip
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT/'docs/registry/v1/media'


def add_streams(web):
    """Include streamed dialogue stored outside the per-character voice banks."""
    manifest = ROOT/'pipeline/stream-packs-v42.json'
    packs = json.loads(manifest.read_text('utf8'))
    source = web/'web-dialogue-02.zip'
    out = web/'web-dialogue-04.zip'
    with ZipFile(source) as old, ZipFile(out,'w') as new:
        events = json.loads(old.read('reslib/events.json'))
        hosted = set(events['hosted'])
        for name in old.infolist():
            if name.filename=='reslib/events.json':
                continue
            content = old.read(name)
            new.writestr(name, content)
            if not name.filename.startswith('reslib/story/steps/'):
                continue
            for row in json.loads(content)['frames'].values():
                if not row.get('audio'):
                    continue
                event = events['events'].get(str(row['audio']),{})
                shared = set(event)=={'common'}
                for lang in (('common',) if shared else ('zh','en')):
                    value = event.get(lang)
                    for path in (value if isinstance(value,list) else [value]):
                        if path and (shared or path.startswith('Media/'+lang+'/')) and path not in hosted:
                            new.write(ROOT/'dist/reslib/audio'/path,'reslib/audio/'+path)
                            hosted.add(path)
        events['hosted']=sorted(hosted)
        new.writestr('reslib/events.json',json.dumps(events,separators=(',',':')),compress_type=8)
        packs.pop(source.name,None)
        packs[out.name]=dict(bytes=sum(f.file_size for f in new.infolist()),entries=len(new.infolist()))
    packs[out.name]['sha256']=hashlib.sha256(out.read_bytes()).hexdigest()
    print(out.name,packs[out.name])
    manifest.write_text(json.dumps(packs,indent=2,sort_keys=True)+'\n',encoding='utf8',newline='\n')


def audit(web):
    packs = json.loads((ROOT/'pipeline/stream-packs-v42.json').read_text('utf8'))
    paths = set()
    for name, meta in packs.items():
        if not name.startswith(('web-voices-', 'web-dialogue-', 'web-cinema-')):
            continue
        assert hashlib.sha256((web/name).read_bytes()).hexdigest() == meta['sha256'], name
        with ZipFile(web/name) as z:
            if name.startswith('web-dialogue-'):
                data = json.loads(z.read('reslib/events.json'))
                scripts = json.loads(z.read('reslib/story/index.json'))['scripts']
                refs = {}
                for sid in scripts:
                    path=f'reslib/story/steps/{sid}.json'
                    body=z.read(path) if path in z.NameToInfo else gzip.decompress(z.read(path+'.gz'))
                    frames=json.loads(body)['frames']
                    refs[sid] = [str(f['audio']) for f in frames.values() if f.get('audio') and f.get('text')]
            for member in z.namelist():
                if member.startswith('reslib/audio/'):
                    # Reading the whole member also validates its CRC.
                    content = z.read(member)
                    assert content.startswith((b'OggS', b'RIFF')), member
                    paths.add(member.removeprefix('reslib/audio/'))
    assert paths == set(data['hosted'])
    print(len(paths),'verified recordings')
    shared = {i for i in set().union(*refs.values()) if set(data['events'].get(i,{}))=={'common'}}
    assert all(data['events'][i]['common'] in paths for i in shared)
    print(len(shared),'non-localized cues')
    refs={sid:[i for i in ids if i not in shared] for sid,ids in refs.items()}
    spoken = defaultdict(set)
    for event in set().union(*refs.values()):
        row = data['events'].get(event, {})
        for lang in ('zh','en','ja','ko'):
            for item in [row.get(lang), *row.get('layers', {}).get(lang, [])]:
                if any(path in paths for path in (item if isinstance(item,list) else [item])):
                    spoken[lang].add(event)
    coverage = {sid:[len(ids), *(sum(event in spoken[lang] for event in ids) for lang in ('zh','en','ja','ko'))]
                for sid,ids in refs.items()}
    print('Distinct dialogue IDs',len(set().union(*refs.values())),{k:len(v) for k,v in spoken.items()})
    for lang in ('zh','en'):
        print(lang, 'only',len(spoken[lang]-spoken['zh' if lang=='en' else 'en']))
    def state(sid):
        n,zh,en,*_ = coverage[sid]
        return 'text' if not n else 'missing' if not en else 'partial' if en<n else 'full'
    chapters = json.loads((MEDIA/'stories.json').read_text('utf8'))['chapters']
    groups = defaultdict(set)
    for c in chapters:
        for row in c['entries']:
            groups[c['kind']].update(str(i) for i in row['storyIds'] if str(i) in coverage)
    visible = set().union(*groups.values())
    groups['extra'] = {key for key,s in scripts.items() if int(key)>=100000 and '测试' not in s['name']} - visible
    groups['visible'] = visible | groups['extra']
    for name, ids in groups.items():
        print(name,len(ids),Counter(map(state,ids)))
    print('all scripts',len(refs),Counter(map(state,refs)))
    for k in ('missing','partial','full','text'):
        print(k,[(sid,scripts[sid]['name'],coverage[sid]) for sid in sorted(groups['visible']) if state(sid)==k][:3])
    report=ROOT/'dist/coverage-v42'
    report.mkdir(parents=True,exist_ok=True)
    table=ROOT/'.tmp/v2/media/event-tables'
    banks={str(r['id']):r['bankName'] for path in table.glob('*.json')
           for r in json.loads(path.read_text('utf8')) if 'bankName' in r}
    with (report/'story-recordings.csv').open('w',encoding='utf-8-sig',newline='') as stream:
        writer=csv.writer(stream)
        writer.writerow(['剧情编号','剧本名称','分类','配音标记数（不含共用音效）','中文','英文','缺英文编号','关联音库','链接'])
        for sid in sorted(groups['visible']):
            category=next(k for k,ids in groups.items() if sid in ids)
            missing=sorted(set(refs[sid])-spoken['en'])
            title=scripts[sid]['name']
            if title.startswith(('=', '+', '-', '@')):
                title="'"+title
            writer.writerow([sid,title,category,*coverage[sid][:3],', '.join(missing),
                             ', '.join(sorted({banks.get(i) or '未知' for i in missing})),
                             'https://9pets.tab.homes/stories.html?story='+sid])
    (MEDIA/'story-coverage.json').write_text(json.dumps(coverage,separators=(',',':'))+'\n',encoding='utf8',newline='\n')


if __name__ == '__main__':
    if '--add-streams' in sys.argv:
        add_streams(Path(sys.argv[1]))
    audit(Path(sys.argv[1]))
