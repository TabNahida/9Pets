"""Refresh online story imagery from original local renders, never the old thumbnails."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import gzip
import json
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / 'dist/reslib'
MANIFEST = ROOT / 'pipeline/stream-packs-v42.json'


def picture(name):
    source = ROOT / 'dist' / name
    with Image.open(source) as img:
        if img.width <= 1440 and img.height <= 960:
            return source.read_bytes()
        img.thumbnail((1440, 960), Image.Resampling.LANCZOS)
        buf = BytesIO()
        img.save(buf, 'WEBP', quality=71, method=4)
        return min(buf.getvalue(), source.read_bytes(), key=len)


def pin(path):
    with ZipFile(path) as z:
        assert z.testzip() is None
        meta = dict(bytes=sum(i.file_size for i in z.infolist()), entries=len(z.infolist()),
                    sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    print(path.name, meta, flush=True)
    return meta


def package_wardrobe(web):
    reg = ROOT / 'docs/registry/v1'
    index = json.loads((reg/'index.json').read_text('utf8'))
    out = web/'web-wardrobe-03.zip'
    with ZipFile(out, 'w') as z:
        for card in index['characters']:
            if card['charId'] in ('3999', '9998'):
                continue
            char = reg/f"characters/{card['charId']}.json"
            for skin in json.loads(char.read_text('utf8'))['character']['skins']:
                path = LIB/'wardrobe'/(skin['skinId']+'.webp')
                with Image.open(path) as img:
                    assert img.size == (240, 240) and img.getbbox(), path
                z.write(path, 'reslib/wardrobe/'+path.name)
        for path in sorted((LIB/'rigs42/305903').glob('*.*')):
            z.write(path, 'reslib/rigs42/305903/'+path.name)
    return out


def build(web):
    out = web / 'web-cinema-01.zip'
    with ZipFile(web/'web-ambience-01.zip') as old, ZipFile(out, 'w', ZIP_DEFLATED, compresslevel=2) as z:
        images = []
        for name in old.namelist():
            if name.startswith('reslib/story/bg/'):
                images.append(name)
            else:
                z.writestr(name, old.read(name))
        with ThreadPoolExecutor(8) as pool:
            for name, data in zip(images, pool.map(picture, images)):
                z.writestr(name, data)
    # Use the higher resolution cutscenes from the local renderer.
    movie = web/'web-movies-01.zip'
    with ZipFile(movie, 'w', ZIP_DEFLATED) as z:
        for f in sorted((LIB/'story-video').glob('*.*')):
            z.write(f, 'reslib/story-video/'+f.name)
    models = web/'web-models-01.zip'
    with ZipFile(models, 'w', ZIP_DEFLATED) as z:
        for folder in ('cubism42','rigs42'):
            for f in sorted((LIB/folder).rglob('*.*')):
                if f.parent == LIB/'rigs42/305903':
                    continue
                path = 'reslib/'+f.relative_to(LIB).as_posix()
                if f.suffix == '.moc3':
                    z.writestr(path+'.gz', gzip.compress(f.read_bytes(), compresslevel=6, mtime=0))
                elif f.name=='model.model3.json':
                    model = json.loads(f.read_text('utf8'))
                    model['FileReferences']['Moc'] += '.gz'
                    z.writestr(path, json.dumps(model,ensure_ascii=False))
                else:
                    z.write(f, path)
    index = json.loads(MANIFEST.read_text('utf8'))
    for file in ('web-story-video-01.zip','web-ambience-01.zip','web-cubism-01.zip'):
        index.pop(file, None)
    for name in list(index):
        if name.startswith('web-wardrobe-') or (name.startswith('web-dialogue-') and 'web-dialogue-01.zip' in index):
            if name != 'web-dialogue-01.zip':
                index.pop(name)
    for f in (out, movie, models, package_wardrobe(web)):
        index[f.name] = pin(f)
    print('Total media', sum(meta['bytes'] for meta in index.values()))
    MANIFEST.write_text(json.dumps(index,indent=2,sort_keys=True)+'\n',encoding='utf8',newline='\n')


if __name__ == '__main__':
    build(Path(sys.argv[1]))
