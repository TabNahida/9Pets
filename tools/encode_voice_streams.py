"""Encode the local voice-event library for the Pages streaming tier."""
from pathlib import Path
import json,os,sys,io,zipfile
from concurrent.futures import ProcessPoolExecutor
import av

def read(path):
    return json.loads(Path(path).read_text('utf8'))


def paths(v):
    if isinstance(v,str):
        yield v
    if isinstance(v,(list,dict)):
        for x in (v.values() if isinstance(v,dict) else v):
            yield from paths(x)


def encode(job):
    root, name, rate = job
    raw = (root/'library'/name).read_bytes()
    result = io.BytesIO()
    with av.open(io.BytesIO(raw)) as source, av.open(result,mode="w",format="ogg") as dest:
        st=dest.add_stream("libopus",rate=16000,options={"application":"voip","compression_level":"5","vbr":"constrained","frame_duration":"60"})
        st.layout="mono"
        st.bit_rate=rate
        for frame in source.decode(audio=0):
            frame.pts=None
            for packet in st.encode(frame):
                dest.mux(packet)
        for packet in st.encode():
            dest.mux(packet)
    data=result.getvalue()
    if not data.startswith(b'OggS'):
        raise ValueError(name)
    return name,min(raw,data,key=len)


def main(root):
    reg=Path("docs/registry/v1")
    ev=read(root/'library/events.json')['events']
    cast={str(i[0]) for rows in read(reg/'media/voices.json')['characters'].values() for i in rows}
    roles={f for k in cast for f in paths(ev.get(k,{}))}
    # Include every matched localized bank, even when no line has been
    # assigned to a chapter yet. Ambient/effect layers are packaged separately.
    files={f for f in paths(ev) if f.startswith(('zh/','en/','jp/','kr/'))}
    for path in Path('release-assets/assets-stream-v1').glob('web-*.zip'):
        with zipfile.ZipFile(path) as z:
            files.update(x[13:] for x in z.namelist() if x.startswith(('reslib/audio/en/','reslib/audio/zh/')))
    print(len(files),len(roles),flush=True)
    out=root/'web'
    out.mkdir(exist_ok=True)
    with ProcessPoolExecutor(max_workers=min(os.cpu_count() or 6,16)) as pool:
        files=sorted(files,key=lambda x:(x not in roles,x))
        for n in range(0,len(files),6000):
            batch=files[n:n+6000]
            target=out/f'web-voices-{n//6000+1:02}.zip'
            with zipfile.ZipFile(target.with_suffix('.part'),'w') as z:
                jobs=[(root,x,10000 if x in roles else 7800) for x in batch]
                for name,data in pool.map(encode,jobs,chunksize=10):
                    z.writestr('reslib/audio/'+name,data)
            target.with_suffix('.part').replace(target)
            print(target.name,target.stat().st_size,flush=True)


if __name__=='__main__':
    main(Path(sys.argv[1]))
