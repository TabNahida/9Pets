"""Register 4.2 after build_cubism42.py, using the same exporters as pipeline.build_all."""
import argparse
import hashlib
import gzip
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from extract_bundle_audio import UnityPy, read_bundle

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.catalog import skin_slug
from pipeline.exporters.packager import package_canonical_dir, release_tag_for_format
from pipeline.sanitize.live2d import sanitize_live2d_model
from pipeline.sanitize.spine import sanitize_spine_model

REG = ROOT / 'docs/registry/v1'
LIB = ROOT / 'dist/reslib'
CANON = ROOT / 'dist/canonical'


def read(path):
    return json.loads(path.read_text('utf8'))


def save(path, data, compact=False):
    string = json.dumps(data, ensure_ascii=False, indent=None if compact else 2,
                        separators=(',', ':') if compact else None)
    path.write_text(string + '\n', encoding='utf8', newline='\n')


def load(root, name):
    path = root / 'bundles' / (hashlib.md5(name.encode()).hexdigest()+'.dat')
    return UnityPy.load(read_bundle(path)[0], path=str(LIB/'no-dependencies')).objects


def artifact(directory, stem, fmt):
    a = package_canonical_dir(directory, format_id=fmt, release_tag=release_tag_for_format(fmt),
                              package_stem='9Pets-' + stem)
    return dict(formatId=fmt, releaseTag=a.release_tag, filename=a.filename, downloadUrl=a.download_url,
                bytes=a.bytes, sha256=a.sha256)


def live(root, src, folder, directory, options):
    # Keep native PNG textures for desktop software, separate from the WebP preview.
    for name in ['motions','expressions','textures']:
        (src/name).mkdir()
    model = read(directory/'model.model3.json')
    refs = model['FileReferences']
    shutil.copyfile(directory/refs['Moc'], src/(folder+'.moc3'))
    refs['Moc'] = folder+'.moc3'
    textures = {}
    for obj in load(root, 'live2d/roles/'+folder):
        if obj.type.name == 'Texture2D':
            textures[obj.peek_name()] = obj
    refs['Textures'] = [f'textures/{folder[5:]}_{i:02d}.png' for i in range(len(refs['Textures']))]
    for rel in refs['Textures']:
        textures[Path(rel).stem].read().image.save(src/rel)
    for group in refs['Motions'].values():
        for v in group:
            shutil.copyfile(directory/v['File'], src/'motions'/v['File'])
    for v in refs['Expressions']:
        shutil.copyfile(directory/v['File'], src/'expressions'/v['File'])
    save(src/(folder+'.model3.json'), model)
    out = CANON/'live2d'/directory.name
    r = sanitize_live2d_model(src, out, **options)
    if r.errors or not r.motions_total or r.expressions_total != len(refs['Expressions']):
        raise ValueError(r)
    return dict(modelClass='portrait-live2d', resourcePath=f'cubism42/{directory.name}/model.model3.json',
                localPath=f'models/live2d/{directory.name}/{r.model_json}', entryFile=r.model_json,
                texturesKept=r.textures_kept, bloomReplaced=0, missingReplaced=0,
                motionGroups=r.motion_groups, motionsTotal=r.motions_total, expressionsTotal=r.expressions_total)


def spine(root, src, folder, sid, options, standing=False):
    kind = 'standing' if standing else 'chibi'
    path = 'rolesstory/rolesprefab/'+folder+'_p' if standing else 'roles/'+folder
    src.mkdir()
    for obj in load(root, path):
        name = obj.peek_name() if obj.type.name in ('TextAsset','Texture2D') else ''
        if not name or Path(name).name != name:
            continue
        # Door's outfit also contains another actor's half-length skeleton.
        if standing and sid == '305903' and not name.startswith('305903_m_p'):
            continue
        if name.endswith(('.skel','.atlas')):
            (src/name).write_bytes(obj.read().m_Script.encode('utf8','surrogateescape'))
        elif obj.type.name == 'Texture2D' and 'bloom' not in name:
            obj.read().image.save(src/(name+'.png'))
    out = CANON/('spine-'+kind)/sid
    report = sanitize_spine_model(src, out, kind=kind, **options)
    if report.errors or len(report.variants) != (1 if standing else 2):
        raise ValueError(report)
    variants = []
    webdir = LIB/'rigs42'/sid
    webdir.mkdir(exist_ok=True, parents=True)
    for v in report.variants:
        local = f'models/spine-{kind}/{sid}/{v.variant}/'
        for name in [v.skel_file, v.atlas_file, *v.textures]:
            shutil.copyfile(out/v.variant/name, webdir/name)
        variant = dict(localSkel=local+v.skel_file, localAtlas=local+v.atlas_file,
                       resourceDir=f'reslib/rigs42/{sid}/', skelFile=v.skel_file, atlasFile=v.atlas_file,
                       spineVersion=v.spine_version, pma=v.pma)
        if standing:
            return dict(modelClass='portrait-spine', **variant)
        variants.append(dict(name=v.variant, **variant))
    return dict(modelClass='ingame-sd-spine', spineVersions=report.spine_versions, variants=variants)


def garment(root, char, sid, values, work):
    folder, zh, en, desc = values
    default = sid.endswith('01')
    slug = skin_slug(en, zh, sid, default)
    stem = f"{char['slug']}-{slug}-{sid}"
    info = dict(skinNameZh=zh, skinNameEn=en, skinId=sid, isDefault=default)
    meta = dict(charId=char['charId'], charNameZh=char['nameZh'], charNameEn=char['nameEn'], **info)
    options = dict(char_name=char['nameEn']+' ('+char['nameZh']+')', skin_name=en+' ('+zh+')', meta_extra=meta)
    directory = LIB/'cubism42'/sid
    if sid == '313603':
        model = spine(root, work/'standing', folder, sid, options, True)
        models = dict(standingSpine=model)
        pack = artifact(CANON/'spine-standing'/sid, 'Spine-Standing-'+stem, 'spine-standing')
        thumb = f'reslib/rigs42/{sid}/portrait.webp'
        manifest = json.loads(gzip.decompress((root/'configs/allmanifest.dat').read_bytes()))
        for r in manifest:
            if any(x.startswith('singlebg/headicon_middle/') and Path(x).stem == sid for x in r['assets']):
                for obj in load(root, r['abName']):
                    if obj.type.name == 'Texture2D' and obj.peek_name() == sid:
                        obj.read().image.save(ROOT/'dist'/thumb, quality=94)
                        break
    else:
        models = dict(live2d=live(root, work, folder, directory, options))
        pack = artifact(CANON/'live2d'/sid, 'Live2D-'+stem, 'live2d-std')
        thumb = f'reslib/cubism42/{sid}/portrait.webp'
    models['chibiSpine'] = spine(root, work/'chibi', folder, sid, options)
    sd = artifact(CANON/'spine-chibi'/sid, 'Spine-SD-'+stem, 'spine-sd')
    if not (ROOT/'dist'/thumb).is_file():
        raise FileNotFoundError(thumb)
    print(pack['filename'], sd['filename'], flush=True)
    return dict(**info, skinSlug=slug, skinDescription=desc, thumb=thumb, models=models,
                artifacts=[pack,sd], qa=dict(standingType='live2d' if 'live2d' in models else 'spine',
                                             hasChibi=True,spineVersions=models['chibiSpine']['spineVersions']))


def register_door(root):
    file = REG/'characters/3059.json'
    data = read(file)
    char = data['character']
    skin = next(s for s in char['skins'] if s['skinId']=='305903')
    sid = skin['skinId']
    if 'standingSpine' in skin['models']:
        return
    opts = dict(char_name=char['nameEn']+' ('+char['nameZh']+')',
                skin_name=skin['skinNameEn']+' ('+skin['skinNameZh']+')',
                meta_extra=dict(charId='3059',charNameZh=char['nameZh'],charNameEn=char['nameEn'],
                                skinId=sid,skinNameZh=skin['skinNameZh'],skinNameEn=skin['skinNameEn'],isDefault=False))
    with TemporaryDirectory(dir=ROOT/'dist') as tmp:
        model = spine(root, Path(tmp)/'standing', 'v4a1_305903_m', sid, opts, True)
    skin['models']['standingSpine'] = model
    stem = f"Spine-Standing-{char['slug']}-{skin['skinSlug']}-{sid}"
    pack = artifact(CANON/'spine-standing'/sid, stem, 'spine-standing')
    skin['artifacts'].insert(0,pack)
    skin['qa']['standingType']='spine'
    index=read(REG/'index.json')
    index['stats']['standingSpineModels']+=1
    save(file,data)
    save(REG/'index.json',index,True)
    print(pack)


def update(root):
    register_door(root)
    index = read(REG/'index.json')
    cards = {r['charId']:r for r in index['characters']}
    records = {}
    for sid, values in read(ROOT/'pipeline/garments42.json').items():
        cid = sid[:4]
        record = records.setdefault(cid, read(REG/f'characters/{cid}.json'))
        card, char = cards[cid], record['character']
        skins = {s['skinId']:s for s in char['skins']}
        before = skins.get(sid, {}).get('models', {})
        pets = [a for a in skins.get(sid, {}).get('artifacts', []) if a['formatId'].startswith('codex-')]
        with TemporaryDirectory(dir=ROOT/'dist') as tmp:
            skins[sid] = garment(root, char, sid, values, Path(tmp))
        skins[sid]['artifacts'].extend(pets)
        for key in ['live2d','standingSpine','chibiSpine']:
            index['stats'][key+'Models'] += int(key in skins[sid]['models'])-int(key in before)
        char['skins'] = list(skins.values())
        for row in (card,char):
            row.pop('profileOnly', None)
            if not row.get('thumb'):
                row['thumb'] = char['skins'][0]['thumb']
        card.pop('profileModel', None)
        if (LIB/'cards'/f'{cid}01.webp').is_file():
            card['cardThumb'] = f'reslib/cards/{cid}01.webp'
        card.update(hasLive2D=any('live2d' in s['models'] for s in skins.values()),
                    hasChibiSpine=True, skinCount=len(skins),
                    skinNames=[s['skinNameEn']+' '+s['skinNameZh'] for s in skins.values() if not s['isDefault']])
    for cid, record in records.items():
        save(REG/f'characters/{cid}.json', record)
    index['stats']['skins'] = sum(r['skinCount'] for r in cards.values())
    save(REG/'index.json', index, True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    update(parser.parse_args().root)
