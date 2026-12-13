"""Combine streamed voice parts with verified non-voice assets from the prior Release."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from collections import Counter
import hashlib,json,re,sys
from build_stream_packs import encode_sound
from package_reslib import paths

def load(f):
    return f.read_text(encoding='utf8')

def read(f):
    return json.loads(load(f))

def package_cards(web, lib):
    # Card art is rendered independently of the square garment selector icons.
    with ZipFile(web / "web-cards-01.zip", "w") as archive:
        for card in sorted(read(Path("docs/registry/v1/index.json"))["characters"], key=lambda x: x["charId"]):
            if thumb := card.get("cardThumb"):
                archive.write(lib / thumb.removeprefix("reslib/"), thumb)


def package(web):
    base=Path("release-assets/assets-stream-v1")
    lib=Path("dist/reslib")
    package_cards(web, lib)
    files=set()
    for f in sorted(web.glob("web-voices-*.zip")):
        with ZipFile(f) as z:
            files.update(x.removeprefix('reslib/audio/') for x in z.namelist())
    updates={}
    def pack(name):
        return ZipFile(web/f"web-{name}-01.zip",'w',compression=ZIP_DEFLATED,compresslevel=4)
    with pack("cubism") as z:
        for f in sorted((lib/'cubism42').rglob('*.*')):
            z.write(f,'reslib/'+f.relative_to(lib).as_posix())
    with pack("ambience") as z:
        for src in sorted(base.glob('web-*.zip')):
            if not re.match(r'web-(cast|battle|lines|story)-\d',src.name):
                continue
            with ZipFile(src) as old:
                for k in old.namelist():
                    if k.startswith('reslib/audio/'):
                        audio=k.removeprefix('reslib/audio/')
                        if audio in files:continue
                        if audio.startswith(('en/','zh/')): raise ValueError(k)
                        files.add(audio)
                    elif not (k.startswith('reslib/story/') and k.endswith('.webp')): continue
                    z.writestr(k,old.read(k))
    with pack('dialogue') as z:
        for f in sorted((lib/'story').rglob('*.json')):
            z.write(f,'reslib/'+f.relative_to(lib).as_posix())
        bonus=read(lib/'bonus/index.json')
        for name in sorted({v for rows in bonus["characters"].values() for r in rows for k,v in r.items() if k in ('en','zh','ja','ko')}):
            # Retain the bonus namespace for older clients and offline packs.
            raw=(lib/'bonus/audio'/name).read_bytes()
            z.writestr('reslib/bonus/audio/'+name,encode_sound(raw,'/'+name,'bonus'))
        z.write(lib/'bonus/index.json','reslib/bonus/index.json')
        data=read(lib/'events.json')
        missing={x for x in paths(data["events"]) if x.startswith(('en/','zh/','jp/','kr/')) and x not in files}
        if missing:raise ValueError(sorted(missing)[:4])
        # Preserve offline paths. Only enable missing common tracks with their mounted packs.
        data['hosted']=sorted(files)
        z.writestr('reslib/events.json',json.dumps(data,ensure_ascii=False,separators=(',',':')))
    for f in sorted(web.glob('web-*.zip')):
        with ZipFile(f) as z:
            if z.testzip() is not None: raise ValueError(f)
            updates[f.name]=dict(bytes=sum(x.file_size for x in z.infolist()),entries=len(z.infolist()),sha256=hashlib.sha256(f.read_bytes()).hexdigest())
    original=read(Path('pipeline/stream-packs.json'))
    keep={k:v for k,v in original.items() if not re.match(r'web-(cast|battle|lines|core|bonus|story)-\d',k)}
    print(len(files),len(keep),len(updates),sum(v['bytes'] for v in {**keep,**updates}.values()),flush=True)
    Path('pipeline/stream-packs-v42.json').write_text(json.dumps({**keep,**updates},indent=2,sort_keys=True)+'\n',encoding='utf8',newline='\n')

if __name__=='__main__':
    from package_cinema import build as build_cinema
    package(Path(sys.argv[1]))
    build_cinema(Path(sys.argv[1]))
    if len(sys.argv)>2:
        from package_story_delta import build as add_story_backgrounds
        add_story_backgrounds(Path(sys.argv[2]),Path(sys.argv[1]))
