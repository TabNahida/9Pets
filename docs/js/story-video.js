import { audioHub } from "./audio-hub.js";
import { resUrl } from "./reslib.js";
import { localText } from "./media-library.js";

// The WebM is the clock, so loading, pausing and changing clips cannot leave a
// free-running timer playing dialogue over a different shot.
export function moviePlayer(tr, subtitleLanguage) {
  const $=id=>document.getElementById(id);
  const movie=$("movie");
  let cuts=[], index=0, ticket=0, raf=0, sounds=[], captions=[], offset=0, last=0, running=false;
  let active=false,complete,notice="";
  let mix,waiting=false;
  function unlock(){
    try{
      mix??=new AudioContext();
      if(mix.state==="suspended")mix.resume().catch(()=>{});
    }catch{/* The movie and subtitles can still play without Web Audio. */}
  }
  function message(text=""){
    $("movieMessage").hidden=!text;
    $("movieMessage").textContent=text;
  }
  function silence(c){
    if(!c.source)return;
    c.source.stop();
    c.source.disconnect();
    c.gain.disconnect();
    c.source=null;
  }
  const pauseSounds=()=>sounds.forEach(silence);
  const current=()=>cuts[index];
  const timeLabel=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
  function clear(){
    ticket++;
    cancelAnimationFrame(raf);
    running=false;
    waiting=false;
    $("moviePause").disabled=false;
    movie.onended=movie.onwaiting=movie.onplaying=movie.onerror=movie.onpause=null;
    movie.pause();
    movie.removeAttribute("src");
    movie.load();
    pauseSounds();
    for(const c of sounds)c.request?.abort();
    sounds=[];captions=[];
    $("movieCaption").textContent="";
    $("movieStatus").textContent="";
    $("moviePacks").hidden=true;
    $("movieChinese").hidden=true;
    notice="";message();
  }
  function failed(){
    clear();
    $("moviePause").textContent=tr("重试","Retry");
    $("moviePacks").hidden=false;
    $("movieStatus").textContent=tr("影片未能载入。可重试或返回对白。","Clip unavailable. Retry or return to the dialogue.");
  }
  function addSound(path,at,volume,voice=false){
    if(!path||!volume)return;
    sounds.push({path,volume,at,voice});
  }
  async function buffer(c){
    c.request=new AbortController();
    const timeout=setTimeout(()=>c.request.abort(),10000);
    try {
      const original=c.path.replace("/reslib/audio/","/reslib/sync/");
      let response=await fetch(original,{signal:c.request.signal});
      if(!response.ok && original!==c.path)response=await fetch(c.path,{signal:c.request.signal});
      if(!response.ok)throw Error(response.status);
      c.buffer=await mix.decodeAudioData(await response.arrayBuffer());
    }catch{c.unavailable=true}
    finally{clearTimeout(timeout)}
  }
  function soundAt(c,delta){
    if(delta>=c.buffer.duration){
      silence(c);
      c.buffer=null;
      c.done=true;
      return;
    }
    if(c.source&&Math.abs(mix.currentTime-c.start-delta)<.18)return;
    silence(c);
    c.source=mix.createBufferSource();
    c.source.buffer=c.buffer;
    c.gain=mix.createGain();
    c.gain.gain.value=c.volume;
    c.source.connect(c.gain).connect(mix.destination);
    c.start=mix.currentTime-delta;
    c.source.start(0,delta);
  }
  async function waitForSound(c){
    const token=ticket;
    waiting=true;
    $("moviePause").disabled=true;
    running=false;
    pauseSounds();
    movie.pause();
    message(tr("正在缓冲配音…","Buffering audio…"));
    await c.ready;
    if(token!==ticket||!active)return;
    waiting=false;
    $("moviePause").disabled=false;
    message();
    if(document.hidden)togglePause(true);
    else movie.play().catch(()=>togglePause(true));
  }
  function prepare(cut){
    const lang=audioHub.lang, channel={zh:0,en:2,ja:4,ko:6}[lang]??0;
    for(let n=0;n<cut.cues.length;n++){
      const [step,times]=cut.cues[n], frame=cut.frames[step];
      if(!frame)continue;
      const at=times[lang]??times.zh;
      const next=cut.cues[n+1]?.[1]||cut.length;
      if(frame.text){
        const clip=audioHub.getClip({...frame,script:true});
        captions.push({frame,at,end:next[lang]??next.zh,missing:frame.audio&&!clip});
        addSound(clip?.url,at+(frame.delay?.[channel]||0),audioHub.settings.voice,true);
      }
      for(const [id,op,delay,gain] of frame.fx||[]){
        if(op!==1)continue;
        for(const group of audioHub.eventFiles(id,"sfx")){
          addSound(resUrl("audio/"+group[0]),at+(typeof delay==="number"?delay:delay[channel]||0),audioHub.settings.effects*gain);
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
    let audioStatus="";
    for(const c of sounds){
      const delta=time-c.at;
      // Only request media a few seconds ahead. Long scenes can have dozens of
      // tracks, which otherwise compete with the opening frames for bandwidth.
      if(delta< -4||c.done)continue;
      c.ready??=buffer(c);
      if(delta<0)continue;
      if(c.unavailable){
        if(delta<3)audioStatus=c.voice?tr("配音载入失败","Voice unavailable"):tr("音效载入失败","Effect unavailable");
        continue;
      }
      if(!c.buffer){waitForSound(c);return}
      if(mix.state==="running")soundAt(c,delta);
      else audioStatus=tr("声音暂停，请点继续","Sound paused. Press Resume.");
    }
    const item=captions.find(c=>c.at<=time&&time<c.end);
    const missing=audioHub.lang==="en"?tr("这句暂无英文配音","No recording in English"):tr("当前语言暂无这句配音","No voice in this language");
    const statusText=audioStatus||(item?.missing?missing:notice);
    if($("movieMessage").textContent!==statusText)message(statusText);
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
    notice=audioHub.settings.voice?"":tr("配音已静音","Voice muted");
    $("moviePause").disabled=false;
    $("movieNext").textContent=index===cuts.length-1?tr("继续剧情","Continue"):tr("下一幕","Next");
    $("movieBack").textContent=index?tr("上一幕","Previous"):tr("重播","Replay");
    $("movieStatus").textContent=tr("正在载入影片…","Loading clip…");
    prepare(cut);
    const offerChinese=audioHub.lang!=="zh" && audioHub.settings.voice &&
      captions.some(c=>c.missing && audioHub.getClip(c.frame,"zh","zh"));
    $("movieChinese").hidden=!offerChinese;
    $("movieChinese").textContent=tr("部分配音缺失 · 切换中文重播","Missing lines · Replay in Chinese");
    movie.loop=!!cut.loop;
    movie.volume=audioHub.settings.effects;
    movie.onended=next;
    movie.onwaiting=()=>{
      running=false;cancelAnimationFrame(raf);pauseSounds();
      message(tr("正在缓冲影片…","Buffering video…"));
    };
    movie.onpause=()=>{if(!waiting)togglePause(true)};
    movie.onplaying=()=>{
      if(token!==ticket||!active)return;
      togglePause(false);
      running=true;
      cancelAnimationFrame(raf);
      update();
    };
    movie.onerror=failed;
    movie.src=resUrl("story-video/"+(cut.files[audioHub.lang]||cut.files.common||cut.files.zh||cut.files.en));
    movie.play().catch(e=>{
      if(token!==ticket)return;
      if(e.name==="NotAllowedError"){
        togglePause(true);
        $("moviePause").textContent=tr("播放","Play");
        $("movieStatus").textContent=tr("点击播放以开启声音","Press Play to enable sound");
      }
      else failed();
    });
  }
  function next(){
    if(index+1===cuts.length)complete();
    else play(index+1);
  }
  $("movieBack").onclick=()=>play(Math.max(0,index-1));
  $("movieChinese").onclick=()=>{
    audioHub.setVoiceLanguage("zh");
    play(index);
  };
  $("movieNext").onclick=next;
  $("moviePause").onclick=()=>{
    if(!movie.getAttribute("src"))play(index);
    else if(movie.paused){unlock();movie.play().catch(()=>togglePause(true))}
    else {togglePause(true);movie.pause()}
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&active)movie.pause()});
  window.addEventListener("pagehide",()=>{if(active)movie.pause()});
  return {
    get active(){return active},
    unlock,
    replay(){if(active){unlock();play(index)}},
    show(sequence,onComplete){
      complete=onComplete;
      cuts=sequence.filter(c=>c.files[audioHub.lang]||c.files.common||c.files.zh||c.files.en);
      if(!cuts.length)return;
      unlock();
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
