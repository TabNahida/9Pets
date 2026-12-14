"""Create seekable audio reels from the local pre-stream library."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from zipfile import ZipFile
import json, sys, subprocess, hashlib
import numpy as np
import soundfile as sf
import soxr

LIB=Path('dist/reslib')
DIR=Path('release-assets/assets-sound-v1')
PLAN=Path('dist/sound-plan.json')
def read(f):return json.loads(f.read_text('utf8'))

def paths(row):
    if isinstance(row,str):yield row
    elif isinstance(row,(list,dict)):
        for v in (row.values() if isinstance(row,dict) else row):yield from paths(v)

def source(path):
    return LIB/('bonus/audio' if path.startswith('bonus/') else 'audio')/path.removeprefix('bonus/')

def plan(web):
    with ZipFile(web/'web-dialogue-04.zip') as z:
        data=json.loads(z.read('reslib/events.json'))
        hosted=set(data['hosted'])
        cues=set()
        for name in z.namelist():
            if 'story/steps/' in name:
                for step in json.loads(z.read(name))['frames'].values():
                    cues.update(str(r[0]) for r in step.get('fx',[]))
        for i in cues:hosted.update(paths(data['events'].get(i)))
    extra=set(paths(read(LIB/'bonus/index.json')))
    hosted.update('bonus/'+v for v in extra if v.endswith(('.ogg','.wav')) and v not in hosted)
    groups={}
    missing=[]
    for path in sorted(hosted):
        f=source(path)
        if not f.is_file():
            missing.append(path)
            continue
        kind=path.split('/')[0]
        if kind not in ('zh','en','jp','kr','bonus'):kind='fx'
        groups.setdefault(kind,[]).append((path,f.stat().st_size))
    chunks=[]
    for kind,files in sorted(groups.items()):
        size=0
        for path,n in files:
            if not size or size+n>9_000_000:
                chunks.append([kind,[]])
                size=0
            chunks[-1][1].append(path)
            size+=n
    print(len(chunks),len(hosted),len(missing),missing[:3],sum(n for rows in groups.values() for k,n in rows))
    PLAN.write_text(json.dumps(chunks),encoding='utf8')

def encode(job):
    idx,(kind,items)=job
    name=f'{kind}-{idx:04d}'
    meta=DIR/(name+'.mp3.json')
    out=DIR/(name+'.mp3')
    if meta.exists() and out.exists():return
    music=kind=='fx'
    channels,rate,br=(2,44100,'160k') if music else (1,24000,'80k')
    times=[]
    start=0
    args=['ffmpeg','-nostdin','-loglevel','error','-y','-f','f32le','-ar',str(rate),'-ac',str(channels),'-i','pipe:0',
           '-threads','1','-c:a','libmp3lame','-b:a',br,'-compression_level','5',str(out)]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as proc:
        for path in items:
            pcm,sr=sf.read(source(path),dtype='float32',always_2d=True)
            if channels==1:pcm=pcm.mean(axis=1)
            elif pcm.shape[1]==1:pcm=pcm.repeat(2,axis=1)
            else:pcm=pcm[:,:2]
            if sr!=rate:pcm=soxr.resample(pcm,sr,rate)
            if not len(pcm):raise ValueError(path)
            times.append([round(start*1000/rate),round(len(pcm)*1000/rate)])
            proc.stdin.write(pcm.tobytes())
            silence=rate//3
            proc.stdin.write(bytes(silence*channels*4))
            start+=len(pcm)+silence
        proc.stdin.close()
        if proc.wait():raise ValueError(out)
    meta.write_text(json.dumps(times),encoding='utf8')
    print(name,out.stat().st_size,flush=True)

def publish(web):
    from package_cinema import pin,MANIFEST
    import gzip
    index={}
    reels=[]
    for i,(kind,files) in enumerate(read(PLAN)):
        name=f'{kind}-{i:04d}.mp3'
        times=read(DIR/(name+'.json'))
        assert len(files)==len(times) and (DIR/name).stat().st_size>0
        reels.append(name)
        for path,(start,duration) in zip(files,times):
            assert duration>0
            index[path]=[i,start,duration]
    out=web/'web-sound-01.zip'
    with ZipFile(out,'w') as z:
        data=json.dumps(dict(reels=reels,index=index),separators=(',',':')).encode()
        z.writestr('reslib/sound.json.gz',gzip.compress(data,mtime=0))
    config=read(MANIFEST)
    config[out.name]=pin(out)
    MANIFEST.write_text(json.dumps(config,sort_keys=True,indent=2)+'\n',encoding='utf8',newline='\n')
    print(len(index),'cues')

if __name__=='__main__':
    DIR.mkdir(exist_ok=True)
    if sys.argv[1]=='publish':publish(Path(sys.argv[2]))
    elif sys.argv[1]=='plan':plan(Path(sys.argv[2]))
    else:
        jobs=list(enumerate(read(PLAN)))
        if sys.argv[1]=='pilot':encode(next(job for job in jobs if job[1][0]=='en'))
        else:
            with ProcessPoolExecutor(12) as pool:list(pool.map(encode,jobs))
