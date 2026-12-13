"""Complete the Codex downloads for the visible catalog from local rendered sheets.

Run render_missing_pets.mjs against pipeline.server first. Existing archives stay
byte-identical. The Release inventory is used to guard against replacing assets.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import sys
from zipfile import ZipFile

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.exporters.packager import file_sha256, package_canonical_dir
from pipeline.config import release_download_url

REG = ROOT/'docs/registry/v1'
TAG = 'assets-codex-v2'
DEST = ROOT/'release-assets'/TAG
SHEETS = ROOT/'dist/pet-sheets'
COUNTS = [6,8,8,4,5,8,6,6,6]


def read(path):
    return json.loads(path.read_text('utf8'))


def write(path, obj, **kw):
    path.write_text(json.dumps(obj, ensure_ascii=False, **kw)+'\n', encoding='utf8',newline='\n')


def verify_sheet(path):
    with Image.open(path) as img:
        assert img.size == (1536,1872) and 'A' in img.getbands(), path
        alpha = img.getchannel('A')
        for i, count in enumerate(COUNTS):
            for j in range(8):
                box = (192*j,208*i,192*(j+1),208*(i+1))
                visible = alpha.crop(box).getbbox()
                if bool(visible) != (j<count):
                    raise ValueError((path, i, j, visible))


def build(job):
    char, skin, kind, name, existing = job
    sid = skin['skinId']
    cute = kind == 'cute'
    fmt = 'codex-'+kind
    path = DEST/(name+'.zip')
    if not existing:
        sheet = SHEETS/(sid+'-'+kind+'.webp')
        verify_sheet(sheet)
        base = ROOT/'dist/codex'/name
        base.mkdir(parents=True,exist_ok=True)
        (base/'spritesheet.webp').write_bytes(sheet.read_bytes())
        mode = ('room' if any(v['name']=='room' for v in skin['models']['chibiSpine']['variants']) else 'fight') if cute else ('live2d' if 'live2d' in skin['models'] else 'standing')
        title = ('9Pets Cute' if cute else '9Pets')+' - '+char['nameEn']+' - '+skin['skinNameEn']
        link = f"https://9pets.tab.homes/character.html?id={char['charId']}&skin={sid}&mode={mode}&companion=1"
        write(base/'pet.json',dict(id=name.lower(),displayName=title,
              description=f"{char['nameZh']} · {skin['skinNameZh']} · {sid} · {mode}",
              spritesheetPath='spritesheet.webp'),indent=2)
        (base/'README.md').write_text(f"# {title}\n\nOfficial asset id: {sid}.\n\n"
            f"Copy this folder to the Codex pets directory.\n\n[Open the web pet with voice bindings]({link})\n\n"
            "网页桌宠可绑定轻触、拖动和闲置录音。Codex 动画包本身不播放录音。\n",encoding='utf8',newline='\n')
        package_canonical_dir(base, format_id=fmt, release_tag=TAG, package_stem=name)
    sha = file_sha256(path)
    if existing and existing['digest'] != 'sha256:'+sha:
        raise ValueError('Release digest differs: '+path.name)
    with ZipFile(path) as z:
        assert not z.testzip()
        meta = json.loads(z.read(name+'/pet.json'))
        with Image.open(BytesIO(z.read(name+'/'+meta['spritesheetPath']))) as sheet:
            assert sheet.size == (1536,1872)
    return dict(formatId=fmt,releaseTag=TAG,filename=path.name,downloadUrl=release_download_url(TAG,path.name),
                bytes=path.stat().st_size,sha256=sha)


def main(inventory):
    remote={r['name']:r for r in read(inventory)}
    index=read(REG/'index.json')
    jobs, pending, files = [], [], {}
    for card in index['characters']:
        cid=card['charId']
        if cid in ('3999','9998'):
            continue
        file=REG/f'characters/{cid}.json'
        payload=read(file)
        for s in payload['character']['skins']:
            for kind,prefix in [('normal','9Pets-'),('cute','9Pets-Cute-')]:
                if any(a['formatId']=='codex-'+kind for a in s['artifacts']):
                    continue
                if kind=='normal' and not ('live2d' in s['models'] or 'standingSpine' in s['models']):
                    continue
                name=prefix+card['slug']+'-'+s['skinSlug']
                existing=remote.get(name+'.zip')
                jobs.append((card,s,kind,name,existing))
                if not existing:
                    pending.append(name+'.zip')
                files[file]=payload
                card['hasCodex']=True
    assert len(set(pending))==len(pending)
    with ThreadPoolExecutor(5) as pool:
        for job,record in zip(jobs,pool.map(build,jobs)):
            job[1]['artifacts'].append(record)
    order = ['live2d-std','spine-standing','spine-sd','codex-normal','codex-cute']
    for path,payload in files.items():
        for skin in payload['character']['skins']:
            skin['artifacts'].sort(key=lambda a: order.index(a['formatId']))
        write(path,payload,indent=2)
    all_packs={a['filename']:a for c in index['characters'] if c['charId'] not in ('3999','9998')
               for s in read(REG/f"characters/{c['charId']}.json")['character']['skins']
               for a in s['artifacts'] if a['formatId'].startswith('codex-')}
    index['stats']['codexPackages']=len(all_packs)
    write(REG/'index.json',index,separators=(',',':'))
    write(ROOT/'dist/pet-publish.json',{k:v['sha256'] for k,v in all_packs.items() if k not in remote})
    print(len(jobs),'records added,',len(all_packs),'archives,',len(pending),'new')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inventory',type=Path)
    main(parser.parse_args().inventory)
