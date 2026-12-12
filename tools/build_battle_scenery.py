"""Project the original skill set meshes into panoramic WebP backplates.

Run after tools/build_battle_effects.py. Requires its dependencies plus numpy
and numba. Only local resources are processed. Intermediates go to .tmp.
"""
import argparse
import hashlib
import math
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
import re
import numpy as np
from numba import njit
from PIL import Image


from build_battle_effects import ROOT, CACHE, OUT, PREFIX, filename, manifest, open_ab, read, write, resolve_texture, texture_key
from UnityPy.helpers.MeshHelper import MeshHandler

DEST = ROOT / "dist/reslib/scenery"
WORK = CACHE / "scenery"


def key(obj, ref):
    af = obj.assets_file
    cab = af.externals[ref["m_FileID"]-1].path.split("/")[-1] if ref["m_FileID"] else af.name
    return texture_key(cab, ref["m_PathID"])


def matrix(tr):
    x, y, z, w = tr["m_LocalRotation"].values()
    m = np.eye(4)
    m[:3, :3] = np.array([
        [1 - 2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1 - 2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1 - 2*(x*x+y*y)]
    ]) * list(tr["m_LocalScale"].values())
    m[:3, 3] = list(tr["m_LocalPosition"].values())
    return m


def gather(task):
    ab, names = task
    if not filename(ab).exists():
        return {}
    env = open_ab(ab)
    objs = {o.path_id:o for o in env.objects}
    paths = dict(env.container.items())
    mats = {}
    result = {}

    def walk(pid, parent, depth):
        go = objs[pid].read_typetree()
        if depth == 1 and go["m_Name"].endswith("_l"):
            return
        children = [objs.get(r["component"]["m_PathID"]) for r in go["m_Component"]]
        parts = {item.type.name:item for item in children if item}
        if "Transform" not in parts:
            return
        tr = parts["Transform"].read_typetree()
        world = parent @ matrix(tr)
        if "MeshFilter" in parts and "MeshRenderer" in parts:
            mf = parts["MeshFilter"]
            mr = parts["MeshRenderer"].read_typetree()
            mesh = mf.read_typetree()["m_Mesh"]
            for i, ref in enumerate(mr["m_Materials"]):
                mid = ref["m_PathID"]
                if mid not in objs or not mesh["m_PathID"]:
                    continue
                if mid not in mats:
                    mats[mid] = resolve_texture(objs[mid])
                mat = mats[mid]
                if not mat:
                    continue
                tex, name, tint = mat
                if "zwrite" in name.lower() or not re.search(r"scene|s05_|^m_s\d", name, re.I):
                    continue
                yield [key(mf, mesh),i,tex,name,world.tolist(),list(tint.values())]
        for child in tr["m_Children"]:
            tr2 = objs[child["m_PathID"]].read_typetree()
            yield from walk(tr2["m_GameObject"]["m_PathID"], world, depth+1)

    for name in sorted(names):
        root = paths.get(PREFIX + name + ".prefab")
        if root:
            rows = list(walk(root.path_id,np.eye(4),0))
            if rows:
                result[name] = rows
    return result


def scan(workers):
    idx = manifest()
    abids = {p[16:-7]:m["abName"] for m in idx for p in m["assets"]
             if p.startswith("effects/prefabs/") and p.endswith(".prefab")}
    jobs = defaultdict(set)
    for path in sorted(OUT.glob("3???.json")):
        for name, (length, clips) in read(path)["timelines"].items():
            if length < 4 and "unique" not in name:
                continue
            for c in clips:
                if c[0] in (5,6,7,8) and c[3] in abids:
                    jobs[abids[c[3]]].add(c[3])
    scenes = {}
    with ProcessPoolExecutor(workers) as pool:
        for result in pool.map(gather, jobs.items()):
            scenes.update(result)
    share = [m["abName"] for m in idx if m["abName"].startswith("effects/effects_share")]
    write(WORK/"sets.json", scenes)
    write(WORK/"bundles.json", share + sorted(set(abids[n] for n in scenes)))
    print(len(scenes), "sets", sum(len(v) for v in scenes.values()), "meshes", flush=True)


def unpack(task):
    ab, meshes, textures = task
    if not filename(ab).exists():
        return
    for obj in open_ab(ab).objects:
        if obj.type.name not in ("Mesh","Texture2D"):
            continue
        uid = texture_key(obj.assets_file.name,obj.path_id)
        if uid in meshes and not (WORK/(uid+".npz")).exists():
            handler = MeshHandler(obj.read())
            handler.process()
            if not handler.m_UV0 or not handler.m_Vertices:
                continue
            np.savez(WORK/(uid+".npz"), xyz=np.array(handler.m_Vertices, dtype=np.float32),
                     uv=np.array(handler.m_UV0, dtype=np.float32),
                     **{str(i):np.array(tris,dtype=np.int32) for i,tris in enumerate(handler.get_triangles())})
        if uid in textures and not (WORK/(uid+".png")).exists():
            image = obj.read().image.convert("RGBA")
            image.thumbnail((1024,1024),Image.Resampling.LANCZOS)
            image.save(WORK/(uid+".png"),compress_level=1)


def prepare(workers):
    sets = read(WORK/"sets.json")
    meshes = {row[0] for rows in sets.values() for row in rows}
    textures = {row[2] for rows in sets.values() for row in rows}
    jobs = [(ab,meshes,textures) for ab in read(WORK/"bundles.json")]
    with ProcessPoolExecutor(workers) as pool:
        list(pool.map(unpack, jobs))
    print(len(list(WORK.glob('*.npz'))),"/",len(meshes),"meshes,",
          len(list(WORK.glob('*.png'))),"/",len(textures),"textures", flush=True)


@njit(cache=True)
def raster(output, depth, image, xyz, uv, tri):
    """Perspective-correct texture sampling, in Unity's left-handed space."""
    rows, cols = depth.shape
    th, tw = image.shape[:2]
    for i in range(len(tri)):
        a,b,c = tri[i]
        ax,ay,az = xyz[a]
        bx,by,bz = xyz[b]
        cx,cy,cz = xyz[c]
        if min(az,bz,cz) < .2:
            continue
        denom=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
        if abs(denom)<.02:
            continue
        u1,v1 = uv[a]
        u2,v2 = uv[b]
        u3,v3 = uv[c]
        lowX=max(0,int(min(ax,bx,cx)))
        highX=min(cols,int(max(ax,bx,cx))+1)
        for j in range(max(0,int(min(ay,by,cy))),min(rows,int(max(ay,by,cy))+1)):
            for k in range(lowX,highX):
                aa=((by-cy)*(k-cx)+(cx-bx)*(j-cy))/denom
                bb=((cy-ay)*(k-cx)+(ax-cx)*(j-cy))/denom
                cc=1-aa-bb
                if min(aa,bb,cc)<-0.000001:
                    continue
                aa/=az
                bb/=bz
                cc/=cz
                distance=1/(aa+bb+cc)
                if distance>depth[j,k]+.0001:
                    continue
                u=(aa*u1+bb*u2+cc*u3)*distance
                v=(aa*v1+bb*v2+cc*v3)*distance
                u=(u-math.floor(u))*(tw-1)
                v=(1-v+math.floor(v))*(th-1)
                x=min(tw-2,int(u))
                y=min(th-2,int(v))
                dx=u-x
                dy=v-y
                color=image[y,x]
                alpha=color[3]/255
                if alpha<.03:
                    continue
                old=output[j,k,3]/255
                new=alpha+old*(1-alpha)
                for q in range(3):
                    s0=image[y,x,q]*(1-dx)+image[y,x+1,q]*dx
                    s1=image[y+1,x,q]*(1-dx)+image[y+1,x+1,q]*dx
                    channel=s0*(1-dy)+s1*dy
                    output[j,k,q]=min(255,(channel*alpha+output[j,k,q]*old*(1-alpha))/new)
                output[j,k,3]=min(255,255*new)
                if alpha>.68:
                    depth[j,k]=distance


def project(rows, width=1536, height=864, center=(0,2.,0), distance=15., pitch=.21):
    output=np.zeros((height,width,4),dtype=np.uint8)
    depth=np.full((height,width),np.inf,dtype=np.float32)
    images={}
    chunks=[]
    focal=.68*width
    for m,i,tex,name,tr,tint in rows:
        if not (WORK/(m+".npz")).exists() or not (WORK/(tex+".png")).exists():
            continue
        with np.load(WORK/(m+".npz")) as geom:
            if str(i) not in geom:
                continue
            verts,uv,tri=geom["xyz"][:,:3],geom["uv"][:,:2],geom[str(i)]
        if not tri.size or np.max(tri)>=min(len(verts),len(uv)):
            continue
        mat=np.array(tr)
        world=verts @ mat[:3,:3].T+mat[:3,3]-np.array(center)
        x,y,z=world.T
        view_z=z*math.cos(pitch)-y*math.sin(pitch)+distance
        view_y=y*math.cos(pitch)+z*math.sin(pitch)
        pp=focal/np.maximum(.2,view_z)
        coords=np.column_stack([width*.5+x*pp,height*.51-view_y*pp,view_z])
        if (np.max(coords[:,0])<0 or np.min(coords[:,0])>width or
                np.max(coords[:,1])<0 or np.min(coords[:,1])>height):
            continue
        chunks.append((float(np.median(view_z)),tex,coords,uv,tri))
    # Back to front for cutouts; use a depth buffer for opaque surfaces.
    for _,tex,coords,uv,tri in sorted(chunks,key=lambda c:-c[0]):
        if tex not in images:
            images[tex]=np.array(Image.open(WORK/(tex+".png")))
        image=images[tex]
        if min(image.shape[:2])>1:
            raster(output,depth,image,coords,uv,tri)
    return output


def bake(task):
    name,rows=task
    digest=hashlib.sha1(name.encode()).hexdigest()[:14]
    if name.endswith("#summit"):
        pixels=project(rows,center=(6,277.,0),distance=19.,pitch=.17)
    elif name.endswith("#surface"):
        pixels=project([r for r in rows if not r[3].endswith("_b")],distance=17.,pitch=.17)
    else:
        pixels=project(rows)
    coverage=float(np.mean(pixels[:,:,3]))/255
    if coverage<.09:
        return name,None,round(coverage,3)
    Image.fromarray(pixels).save(DEST/(digest+".webp"),quality=85,method=4)
    return name,digest,round(coverage,3)


def render(workers):
    sets=read(WORK/"sets.json")
    # Two stacked locations with an explicit cut or a 275-unit camera lift.
    for key,suffix in [("v1a4_37/37_unique_01","#surface"),("v1a4_6/6_unique_02","#summit")]:
        if key in sets:
            sets[key+suffix]=sets[key]
    with ProcessPoolExecutor(workers) as pool:
        results=list(pool.map(bake,sets.items()))
    index={name:[filename,coverage] for name,filename,coverage in results if filename}
    write(DEST/"index.json", index)
    print(len(index),"scenic backplates",sum((DEST/(v[0]+".webp")).stat().st_size for v in index.values()),"bytes",flush=True)


def export_staging():
    """Keep movement, actor visibility and scene visibility on their own clocks."""
    from pathlib import Path
    env=open_ab("rolestimeline")
    objs={o.path_id:o for o in env.objects}
    timelines={}
    for path,root in sorted(env.container.items()):
        name=Path(path).stem
        if not re.search(r"_3\d{5}(?:\d{2})?_",name):
            continue
        tracks=[]
        for ref in root.deref().read_typetree()["m_Tracks"]:
            data=objs[ref["m_PathID"]].read_typetree()
            if data.get("m_Muted"):
                continue
            for clip in data["m_Clips"]:
                pid=clip["m_Asset"]["m_PathID"]
                if not pid:
                    continue
                item=objs[pid].read_typetree()
                tag=item["type"]
                if tag not in (0,13,20):
                    continue
                params=[s or "" for s in item["ParamList"]]
                if len(params)<2:
                    continue
                t,d=round(clip["m_Start"],3),round(clip["m_Duration"],3)
                tracks.append([tag,t,d,*params[:5]])
        if tracks:
            timelines[name]=sorted(tracks,key=lambda c:c[1])
    write(DEST/"staging.json",timelines)
    print(len(timelines),"blocking tracks")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--workers',type=int,default=5)
    cli.add_argument('--render',action='store_true')
    cli.add_argument('--prepare',action='store_true')
    cli.add_argument('--staging-only',action='store_true')
    args = cli.parse_args()
    WORK.mkdir(parents=True,exist_ok=True)
    DEST.mkdir(parents=True,exist_ok=True)
    export_staging()
    if args.staging_only:
        return
    if not args.render:
        if not args.prepare:
            scan(args.workers)
        prepare(args.workers)
    render(args.workers)


if __name__=="__main__":
    main()
