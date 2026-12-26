// The public site holds short fallback clips. High quality MP3 reels stay on
// Releases, with byte-range seeking and clip-relative controls in the player.
const base="https://github.com/TabNahida/9Pets/releases/download/assets-sound-v1/";
let library,loading;
export function soundIndex(){
  return loading??=fetch(new URL("../reslib/sound.json.gz",import.meta.url))
    .then(async r=>{
      if(!r.ok)return;
      const bytes=new Uint8Array(await r.arrayBuffer());
      library=bytes[0]===31?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json():
        JSON.parse(new TextDecoder().decode(bytes));
    }).catch(()=>{loading=null});
}
export const hasTrack=key=>!!library?.index[key];
const warm=new Map(),pool=[];
const warmedAt=new WeakMap();
let primed=false;
export function primeTracks(silent){
  if(primed)return;
  primed=true;
  // Mobile browsers can require a gesture for each media element. Reserve
  // reusable voices for dialogue, overlapping ambience and short effects.
  for(const el of [...warm.values(),...Array.from({length:8-warm.size},()=>new Audio())]){
    const key=[...warm].find(([,cached])=>cached===el)?.[0];
    el.src=silent;
    el.play().catch(()=>{});
    if(key)media(key,el);
    else pool.push(el);
  }
}
function recycle(el){
  el.onended=el.onpause=el.onerror=el.ontimeupdate=null;
  el.pause();
  el.removeAttribute("src");
  el.load();
  if(pool.length<8)pool.push(el);
}
function media(key,el=pool.pop()||new Audio()){
  const [id,ms,length]=library.index[key], start=ms/1000, end=(ms+length)/1000;
  el.preload="metadata";
  // A native media fragment also limits playback when background tabs throttle timers.
  el.src=base+library.reels[id]+"#t="+start+","+end;
  el.currentTime=start;
  return el;
}
export function prepare(key){
  if(!hasTrack(key)||warm.has(key))return;
  if(warm.size>=5){
    const [k,el]=warm.entries().next().value;
    warm.delete(k);
    recycle(el);
  }
  const el=media(key);
  warmedAt.set(el,performance.now());
  warm.set(key,el);
}
export class SoundClip extends EventTarget{
  constructor(key,fallback,battle=false){
    super();
    const [,ms,length]=library.index[key];
    this.offset=ms/1000;
    this.duration=length/1000;
    this.fallback=fallback;
    // At 2× an entire spell can finish before a cold Release request resolves.
    // Battle cues have a short same-origin copy, already warmed by the queue.
    // A range request can already have stalled throughout the previous shot.
    // Count that time toward the fallback deadline, not against the impact.
    const pending=warm.get(key);
    const waited=battle && pending?.readyState===0 ? performance.now()-warmedAt.get(pending) : 0;
    this.startTimeout=battle?Math.max(0,180-waited):3300;
    this.hq=true;
    this.loop=false;
    this.ended=false;
    this.el=pending||media(key);
    warm.delete(key);
    this.el.ontimeupdate=()=>{this.check();this.ontimeupdate?.()};
    this.el.onended=()=>this.finish();
    this.el.onpause=()=>{if(!this.stopped&&this.currentTime>=this.duration-.045)this.finish()};
    this.el.onerror=()=>{if(this.started&&!this.stopped)this.onerror?.()};
    this.abort=new AbortController();
    for(const event of ["playing","waiting","seeking","seeked","pause","play"])
      this.el.addEventListener(event,()=>this.dispatchEvent(new Event(event)),{signal:this.abort.signal});
  }
  get volume(){return this.el.volume}
  set volume(v){this.el.volume=Math.min(1,Math.max(0,v))}
  get currentSrc(){return this.el.currentSrc}
  get error(){return this.el.error}
  get paused(){return this.el.paused}
  get playbackRate(){return this.el.playbackRate}
  set playbackRate(v){this.el.playbackRate=v}
  get currentTime(){return Math.max(0,Math.min(this.duration,this.el.currentTime-this.offset))}
  set currentTime(t){this.el.currentTime=this.offset+Math.max(0,Math.min(this.duration,t))}
  check(){
    if(!this.stopped && this.started && this.currentTime>=this.duration-.009)this.finish();
  }
  finish(){
    if(this.stopped||this.ended)return;
    this.pause();
    if(this.loop){
      this.currentTime=0;
      this.play().catch(()=>this.onerror?.());
      return;
    }
    this.ended=true;
    this.onended?.();
  }
  pause(){
    this.stopped=true;
    clearInterval(this.interval);
    this.el.pause();
  }
  dispose(){
    if(this.abort.signal.aborted)return;
    this.abort.abort();
    this.pause();
    recycle(this.el);
  }
  async play(){
    this.stopped=false;
    const el=this.el;
    const rate=el.playbackRate;
    let timer;
    try{
      const playback=el.play();
      if(this.started||!this.fallback)await playback;
      else await Promise.race([playback,new Promise((_,fail)=>{timer=setTimeout(fail,this.startTimeout)})]);
    }catch(err){
      if(this.stopped || !this.fallback || !this.hq)throw err;
      el.pause();
      this.hq=false;
      this.offset=0;
      el.src=this.fallback;
      el.playbackRate=rate;
      await el.play();
      this.duration=el.duration;
    }finally{clearTimeout(timer)}
    if(this.stopped)return;
    el.playbackRate=rate;
    this.started=true;
    clearInterval(this.interval);
    this.interval=setInterval(()=>this.check(),25);
  }
  // Cross-origin audio cannot feed a Web Audio analyser. Sample the same
  // recording's local waveform for mouth animation, without playing it twice.
  meter(context){
    if(!context||!this.fallback)return null;
    let buffer;
    fetch(this.fallback).then(r=>r.arrayBuffer()).then(b=>context.decodeAudioData(b))
      .then(b=>{buffer=b}).catch(()=>{});
    return {fftSize:512,getFloatTimeDomainData:out=>{
      out.fill(0);
      if(buffer&&this.currentTime<buffer.duration)
        buffer.copyFromChannel(out,0,Math.floor(this.currentTime*buffer.sampleRate));
    }};
  }
}
