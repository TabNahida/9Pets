import { audioHub } from "./audio-hub.js";
import { resUrl } from "./reslib.js";
import { localText } from "./media-library.js";

// The WebM is the clock, so loading, pausing and changing clips cannot leave a
// free-running timer playing dialogue over a different shot.
export function moviePlayer(tr, subtitleLanguage) {
  const $=id=>document.getElementById(id);
  const movie=$("movie");
  let cuts=[], index=0, ticket=0, raf=0, sounds=[], captions=[], offset=0, last=0, running=false;
  let active=false;
  const pauseSounds=()=>sounds.forEach(c=>c.element.pause());
  const current=()=>cuts[index];
  const timeLabel=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
  function clear(){
    ticket++;
    cancelAnimationFrame(raf);
    running=false;
    movie.onended=movie.onwaiting=movie.onplaying=movie.onerror=movie.onpause=null;
    movie.pause();
    movie.removeAttribute("src");
    movie.load();
    for(const {element} of sounds){
      element.pause();
      element.removeAttribute("src");
      element.load();
    }
    sounds=[];captions=[];
    $("movieCaption").textContent="";
    $("movieStatus").textContent="";
    $("moviePacks").hidden=true;
  }
  function failed(){
    clear();
    $("moviePause").disabled=true;
    $("moviePacks").hidden=false;
    $("movieStatus").textContent=tr("影片未载入，可打开演出资源包。","Clip unavailable. Open a performance pack.");
  }
  function addSound(path,at,volume){
    if(!path||!volume)return;
    const element=new Audio(path);
    element.volume=Math.min(1,volume);
    element.preload="auto";
    sounds.push({element,at,started:false});
  }
  function prepare(cut){
    const lang=audioHub.lang, channel={zh:0,en:2,ja:4,ko:6}[lang]??0;
    for(let n=0;n<cut.cues.length;n++){
      const [step,times]=cut.cues[n], frame=cut.frames[step];
      if(!frame)continue;
      const at=times[lang]??times.zh;
      const next=cut.cues[n+1]?.[1]||cut.length;
      if(frame.text){
        captions.push({frame,at,end:next[lang]??next.zh});
        const clip=audioHub.getClip(frame);
        addSound(clip?.url,at+(frame.delay?.[channel]||0),audioHub.settings.voice);
      }
      for(const [id,op,delay,gain] of frame.fx||[]){
        if(op!==1)continue;
        for(const group of audioHub.eventFiles(id,"sfx")){
          addSound(resUrl("audio/"+group[0]),at+(delay[channel]||0),audioHub.settings.effects*gain);
        }
      }
    }
  }
  function togglePause(paused){
    $("moviePause").textContent=paused?tr("继续","Resume"):tr("暂停","Pause");
    if(paused){
      running=false;cancelAnimationFrame(raf);pauseSounds();
    }
  }
  function update(){
    if(!running||movie.paused||!active)return;
    const cut=current(), now=movie.currentTime;
    // Native loops reset currentTime. The dialogue clock continues across wraps.
    if(cut.loop&&now<last-.2&&Number.isFinite(movie.duration))offset+=movie.duration;
    last=now;
    const time=now+offset;
    const duration=cut.loop?(cut.length[audioHub.lang]??cut.length.zh):movie.duration;
    if(cut.loop&&time>=duration){next();return}
    for(const c of sounds){
      const delta=time-c.at;
      if(delta<0||c.element.ended||c.element.error)continue;
      if(!c.started){
        c.started=true;
        if(delta>.1)c.element.currentTime=delta;
        c.element.play().catch(()=>{});
      }else if(c.element.readyState>=2&&Math.abs(c.element.currentTime-delta)>.22){
        c.element.currentTime=delta;
      }
    }
    const item=captions.find(c=>c.at<=time&&time<c.end);
    const text=item?localText(item.frame.text,subtitleLanguage()).replace(/<\/?[a-z][^>]*>/gi,""):"";
    if($("movieCaption").textContent!==text)$("movieCaption").textContent=text;
    const status=(index+1)+" / "+cuts.length+"   ·   "+timeLabel(time)+" / "+timeLabel(duration||0);
    if($("movieStatus").textContent!==status)$("movieStatus").textContent=status;
    raf=requestAnimationFrame(update);
  }
  function play(n){
    clear();
    const token=ticket;
    index=n;offset=0;last=0;
    const cut=current();
    $("moviePause").disabled=false;
    $("movieNext").textContent=index===cuts.length-1?tr("返回对白","Dialogue"):tr("下一幕","Next");
    $("movieBack").textContent=index?tr("上一幕","Previous"):tr("重播","Replay");
    $("movieStatus").textContent=tr("正在载入影片…","Loading clip…");
    prepare(cut);
    movie.loop=!!cut.loop;
    movie.volume=audioHub.settings.effects;
    movie.onended=next;
    movie.onwaiting=()=>{running=false;cancelAnimationFrame(raf);pauseSounds()};
    movie.onpause=()=>togglePause(true);
    movie.onplaying=()=>{
      if(token!==ticket||!active)return;
      togglePause(false);
      running=true;
      for(const c of sounds)if(c.started&&!c.element.ended&&c.element.paused)c.element.play().catch(()=>{});
      cancelAnimationFrame(raf);
      update();
    };
    movie.onerror=failed;
    movie.src=resUrl("story-video/"+cut.file);
    movie.play().catch(e=>{
      if(token!==ticket)return;
      if(e.name==="NotAllowedError")togglePause(true);
      else failed();
    });
  }
  function next(){
    if(index+1===cuts.length)$("watch").click();
    else play(index+1);
  }
  $("movieBack").onclick=()=>play(Math.max(0,index-1));
  $("movieNext").onclick=next;
  $("moviePause").onclick=()=>{
    if(movie.paused)movie.play().catch(()=>togglePause(true));
    else {togglePause(true);movie.pause()}
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&active)movie.pause()});
  window.addEventListener("pagehide",()=>{if(active)movie.pause()});
  return {
    get active(){return active},
    show(reels,library){
      cuts=reels.flatMap(r=>(library[r.id]||[]).map(c=>({...c,frames:r.frames,
        file:c.files[audioHub.lang]||c.files.common||c.files.zh||c.files.en}))).filter(c=>c.file);
      if(!cuts.length)return;
      active=true;
      $("cinema").hidden=false;
      $("playback").hidden=true;
      play(0);
    },
    close(){
      if(!active)return;
      active=false;
      clear();cuts=[];
      $("cinema").hidden=true;
      $("playback").hidden=false;
    }
  };
}
