import {getLang} from "./i18n.js";
import {resUrl,hasLocalResource} from "./reslib.js";

let supplement={};
export const readingReady=fetch(resUrl("story/english.json"))
  .then(r=>r.ok?r.json():{}).then(data=>{supplement=data}).catch(()=>{});
export const translation=id=>supplement.characters?.[id]||{};
export function englishSource(line){
  if(line?.english==="global")return "Global EN · game data";
  if(line?.english==="transcript")return "Global EN · Story Compendium";
  if(!line?.text?.en&&line?.text?.zh)return "English text unavailable · Chinese original";
  return "";
}
export function englishSourceURL(){
  const source=supplement.global?.source;
  return /^https:\/\/github\.com\/VioletWilde\/Reverse1999-Story-Compendium\/tree\/[0-9a-f]{40}$/.test(source)?source:"";
}
export function title(text,lang=getLang()){
  if(!text||lang!=="en")return text;
  if(supplement.terms?.[text])return supplement.terms[text];
  const role=text.match(/^(?:【[^】]*】)?(.+?)角色故事(\d*)$/);
  if(role)return (supplement.terms?.[role[1]]||role[1])+" · Character Story "+role[2];
  return text;
}
async function fetchStep(path,packed,signal){
  const r=await fetch(resUrl(path+(packed?".gz":"")),{signal});
  if(!r.ok)throw Error(r.status);
  if(!packed)return r.json();
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes[0]!==31)return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}
export async function readStep(id,compressed,signal){
  const path="story/steps/"+id+".json";
  await readingReady;
  const local=hasLocalResource(path);
  // An older imported offline pack must not shadow a more recent online text.
  const packed=Boolean(supplement.global)||(compressed&&!local);
  let reel;
  try {reel=await fetchStep(path,packed,signal)}
  catch(error){
    if(signal?.aborted||!local||!packed)throw error;
    reel=await fetchStep(path,false,signal);
  }
  // Legacy releases flag machine translations, including cached 05 scripts.
  for(const frame of Object.values(reel.frames||{})){
    if(frame.translated){
      delete frame.text?.en;
      delete frame.names?.en;
      delete frame.translated;
    }
  }
  return reel;
}
