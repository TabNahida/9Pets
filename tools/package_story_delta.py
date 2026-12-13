"""Mount additional backgrounds from the Android manifest alongside the story scripts."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip
import hashlib
import json
import sys
from zipfile import ZipFile, ZIP_DEFLATED

from build_story_backgrounds import export_bank, STORY_DIR, OUT
from package_cinema import MANIFEST, pin


def build(root, web):
    bundles = json.loads(gzip.decompress((root/'configs/allmanifest.dat').read_bytes()))
    src = web/'web-dialogue-01.zip'
    out = web/'web-dialogue-02.zip'
    index_name = 'reslib/story/backgrounds.json'
    with ZipFile(src) as old, ZipFile(out, 'w', ZIP_DEFLATED, compresslevel=4) as z:
        index = json.loads(old.read(index_name))
        wanted = {v['bg'] for name in old.namelist() if name.startswith('reslib/story/steps/')
                  for v in json.loads(old.read(name))['frames'].values() if v.get('bg')} - index.keys()
        tasks = []
        for entry in bundles:
            if not any(STORY_DIR in x and x.split(STORY_DIR)[-1] in wanted for x in entry['assets']):
                continue
            file = root/'bundles'/(hashlib.md5(entry['abName'].encode()).hexdigest()+'.dat')
            if file.is_file():
                tasks.append((file.resolve(), wanted, OUT/'bg'))
        # On rebuild the local index can already include the Android paths,
        # while the previous cinema pack still only covers the PC inventory.
        with ZipFile(web/'web-cinema-01.zip') as cinema:
            covered = set(cinema.namelist())
        added = {name:key for name,key in index.items()
                 if 'reslib/story/bg/'+key+'.webp' not in covered}
        with ThreadPoolExecutor(4) as pool:
            for group in pool.map(export_bank, tasks):
                added.update(group)
        if not added:
            raise ValueError('No additional backgrounds')
        for name in old.namelist():
            if name != index_name:
                z.writestr(name, old.read(name))
        index.update(added)
        z.writestr(index_name, json.dumps(index, separators=(',',':'), sort_keys=True))
        for key in sorted(set(added.values())):
            name = 'reslib/story/bg/'+key+'.webp'
            z.write(OUT/'bg'/(key+'.webp'),name)
        print('New backgrounds',len(added),'total',len(index))
    media = json.loads(MANIFEST.read_text('utf8'))
    media.pop(src.name,None)
    media[out.name] = pin(out)
    size = sum(v['bytes'] for v in media.values())
    print(size,'bytes of media')
    if size > 947000000:
        raise ValueError('Media exceeds site budget')
    MANIFEST.write_text(json.dumps(media,sort_keys=True,indent=2)+'\n',encoding='utf8',newline='\n')
    local = OUT/'backgrounds.json'
    local.write_text(json.dumps({**json.loads(local.read_text('utf8')),**added}, sort_keys=True, separators=(',',':')),encoding='utf8')


if __name__ == '__main__':
    build(Path(sys.argv[1]),Path(sys.argv[2]))
