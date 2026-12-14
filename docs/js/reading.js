import {getLang} from "./i18n.js";
import {resUrl,hasLocalResource} from "./reslib.js";

let supplement={};
export const readingReady=fetch(resUrl("story/english.json"))
  .then(r=>r.ok?r.json():{}).then(data=>{supplement=data}).catch(()=>{});
export const translation=id=>supplement.characters?.[id]||{};
export function title(text,lang=getLang()){
  if(!text||lang!=="en")return text;
  const role=text.match(/^(?:【[^】]*】)?(.+?)角色故事(\d*)$/);
  if(role)return (supplement.terms?.[role[1]]||role[1])+" · Character Story "+role[2];
  return supplement.terms?.[text] || text;
}
export async function readStep(id,compressed,signal){
  const path="story/steps/"+id+".json";
  const packed=compressed&&!hasLocalResource(path);
  const r=await fetch(resUrl(path+(packed?".gz":"")),{signal});
  if(!r.ok)throw Error(r.status);
  if(!packed)return r.json();
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes[0]!==31)return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}
