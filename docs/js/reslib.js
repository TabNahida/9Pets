// Release packs are ordinary ZIP_STORED archives. Read only the directory and
// slice the requested entry. The full game library never needs to fit in RAM.
const release = "https://github.com/TabNahida/9Pets/releases/tag/assets-media-v2";
const packs = new Map(), files = new Map(), urls = new Map();
const types = {json:"application/json", webp:"image/webp", png:"image/png",
  woff2:"font/woff2",ttf:"font/ttf",txt:"text/plain",
  ogg:"audio/ogg", wav:"audio/wav", jpg:"image/jpeg", mp4:"video/mp4", webm:"video/webm",moc3:"application/octet-stream"};
const zh = () => !document.documentElement.lang.startsWith("en");
const db = () => new Promise((resolve,reject)=>{
  const q = indexedDB.open("9pets-release-packs",1);
  q.onupgradeneeded = () => q.result.createObjectStore("zips");
  q.onerror = () => reject(q.error);
  q.onsuccess = () => resolve(q.result);
});
async function storage(op, ...args) {
  const conn = await db();
  try {
    return await new Promise((resolve,reject) => {
      const tx = conn.transaction("zips", op === "getAll" ? "readonly" : "readwrite");
      const req = tx.objectStore("zips")[op](...args);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { conn.close(); }
}
async function indexZip(file) {
  const tail = new DataView(await file.slice(-22).arrayBuffer());
  if (tail.getUint32(0,true) !== 0x06054b50) throw Error(file.name);
  const start = tail.getUint32(16,true);
  if (start > file.size || file.size-start > 32*1024*1024) throw Error(file.name);
  const view = new DataView(await file.slice(start,-22).arrayBuffer());
  const utf8 = new TextDecoder(), entries = [];
  for(let i=0; i<view.byteLength;) {
    if (view.getUint32(i,true)!==0x02014b50 || view.getUint16(i+10,true)!==0) throw Error(file.name);
    const size=view.getUint32(i+24,true), n=view.getUint16(i+28,true), ext=view.getUint16(i+30,true);
    const name=utf8.decode(new Uint8Array(view.buffer,i+46,n));
    const type=types[name.split(".").pop()];
    // Generated packs have identical filenames and no extra fields in both headers.
    const from=view.getUint32(i+42,true)+30+n;
    if (!name.startsWith("reslib/") || !type || name.includes("..") || ext || from+size>start) throw Error(name);
    entries.push([name.slice(7),{file,from,size,type}]);
    i+=46+n+ext+view.getUint16(i+32,true);
  }
  if(!entries.length) throw Error(file.name);
  return entries;
}
if (typeof indexedDB !== "undefined") {
  try {
    for(const file of await storage("getAll")) {
      try {
        for(const [key,v] of await indexZip(file)) files.set(key,v);
        packs.set(file.name,file.size);
      } catch { /* one invalid file should not hide other packs */ }
    }
  } catch { /* storage may be disabled, use hosted resources */ }
}
export function resUrl(path) {
  const entry = files.get(path);
  if(!entry) return new URL("../reslib/"+path.split("/").map(encodeURIComponent).join("/"),import.meta.url).href;
  if(!urls.has(path)) urls.set(path, URL.createObjectURL(entry.file.slice(entry.from,entry.from+entry.size,entry.type)));
  return urls.get(path);
}
if (typeof FontFace !== "undefined" && typeof document !== "undefined") {
  for(const [family,name] of [["Theano Didot","TheanoDidot-Regular.ttf"],["9Pets Han Serif","9PetsHanSerif.woff2"],["9Pets Han Sans","9PetsHanSans.woff2"]]){
    const key="site/fonts/"+name;
    if(files.has(key)) new FontFace(family,"url("+resUrl(key)+")").load().then(face=>document.fonts.add(face)).catch(()=>{});
  }
}
export function hasLocalResource(path) { return files.has(path); }
// Only these three cards were absent from the original static gallery.
export function skillIconUrl(iconFile) {
  if (!iconFile) return "";
  const key=iconFile.replace(/\.[^.]+$/, "");
  if (["30060121","30610121","30770131"].includes(key)) {
    const file="icons/"+key+".webp";
    return resUrl(file);
  }
  return "assets/skills/"+key+".webp";
}
export function openMediaPacks() {
  const d=document.createElement("dialog");
  d.style.cssText="background:#201e1c;color:#eee0c8;border:1px solid #ad9569;padding:24px;max-width:min(480px,92vw);line-height:1.7";
  const add=(tag,label)=>{
    const el=document.createElement(tag);
    el.textContent=label;
    d.append(el);
    return el;
  };
  add("h2",zh()?"高清下载与离线包":"High quality and offline packs");
  add("p",zh()?"在线播放无需下载。离线使用时请同时选择 core 声音索引与所需分包。":"Streaming requires no download. For offline use, include core with the packs below.");
  const groups = add("div","");
  groups.style.cssText="margin:14px 0;max-height:34vh;overflow-y:auto";
  fetch(new URL("../registry/v1/media/packs.json",import.meta.url)).then(r=>r.json()).then(index=>{
    for (const [key,cn,en] of [
      ["core","声音索引","Audio index"], ["battle","技能语音和音效","Battle audio"],
      ["effects","技能特效","Skill effects"], ["scenery","专属布景与走位","Scenes and blocking"], ["icons","补充技能卡图","Skill card art"], ["video","镜头和终结技影片","Cameras and cinematics"],
      ["cast","角色语音","Character voices"], ["bonus","额外角色录音","Additional recordings"], ["story","剧情和背景","Scripts and backgrounds"],
      ["lines","剧情配音","Dialogue"], ["story-video","序章过场","Prologue scenes"],
      ["profile","头像与剧情立绘","Portraits and story models"], ["site","字体","Fonts"]
    ]){
      const items=Object.entries(index).filter(([n])=>n.startsWith("9pets-"+key+"-") && n.length===key.length+13);
      if(!items.length)continue;
      const group=document.createElement("details");
      const title=document.createElement("summary");
      title.textContent=(zh()?cn:en)+" · "+items.reduce((sum,[,v])=>sum+v.size/1e6,0).toFixed(1)+" MB";
      title.style.cursor="pointer";
      group.append(title);
      for(const [file,info] of items){
        const link=document.createElement("a");
        link.href=release.replace("/tag/","/download/")+"/"+file;
        link.target="_blank";link.rel="noopener";
        link.textContent=(packs.get(file)===info.size?"✓ ":"")+file;
        link.style.cssText="display:block;margin:5px 0 5px 14px;color:#f6d69e";
        group.append(link);
      }
      groups.append(group);
    }
  }).catch(()=>{groups.hidden=true;});
  add("p",zh()?"下载所需的 ZIP，原样选择即可。素材保存在当前浏览器，载入完成后刷新页面生效。":"Download and select the ZIP files without extracting them. Stored in this browser. Reload to apply.");
  const a=add("a",zh()?"下载资源包 ↗":"Download packs ↗");
  a.href=release;a.target="_blank";a.rel="noopener";
  const note=add("p",[...packs.keys()].join(" · "));
  const input=add("input","");
  input.type="file";input.multiple=true;input.accept=".zip";input.hidden=true;
  const button=(title,fn)=>{
    const b=add("button",title);
    b.className="btn"; b.style.margin="5px"; b.onclick=fn;
    return b;
  };
  const pick=button(zh()?"选择 ZIP":"Select ZIP",()=>input.click());
  const refresh=button(zh()?"刷新":"Reload",()=>location.reload());
  refresh.hidden=true;
  if(packs.size) button(zh()?"移除离线包":"Remove packs",async()=>{
    if(confirm(zh()?"移除浏览器中保存的演出包？下载文件会保留。":"Clear saved packs in this browser?")){
      await storage("clear");location.reload();
    }
  });
  button(zh()?"关闭":"Close",()=>d.close());
  input.onchange=async()=>{
    pick.disabled=true;
    try {
      for(const file of input.files){
        note.textContent=file.name+" …";
        await indexZip(file);
        await storage("put",file,file.name);
        packs.set(file.name,file.size);
        refresh.hidden=false;
      }
      note.textContent=zh()?"已保存，请刷新页面。":"Saved. Reload to apply.";
    }catch(e){note.textContent=(zh()?"请检查资源包格式与浏览器可用空间。":"Check pack format and available storage. ")+e.message;}
    finally {pick.disabled=false;}
  };
  d.onclose=()=>d.remove();
  document.body.append(d);d.showModal();
}
