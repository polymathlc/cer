// A small original score. No autoplay, remote tracks, microphone or audio files.
// Notes are scheduled on the audio clock, independent of combat frame rate.
export function soundscape() {
  let ctx, master, wet, hiss, timer, beat=0, at=0, enabled=false, battle=false, hush=false;
  const scales=[0,7,12,15,17,19,22,24];
  const pitch=n=>73.416*2**(n/12);
  function build() {
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    ctx=new Audio();
    master=ctx.createGain();master.gain.value=.001;
    const limit=ctx.createDynamicsCompressor();
    limit.threshold.value=-17;limit.ratio.value=6;
    master.connect(limit).connect(ctx.destination);
    wet=ctx.createConvolver();
    const impulse=ctx.createBuffer(2,Math.floor(ctx.sampleRate*1.9),ctx.sampleRate);
    for(let c=0;c<2;c++){
      const data=impulse.getChannelData(c);
      for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(1-i/data.length)**3.2;
    }
    wet.buffer=impulse;
    const decay=ctx.createGain();decay.gain.value=.19;
    wet.connect(decay).connect(master);
    hiss=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
    const mono=hiss.getChannelData(0);
    for(let i=0;i<mono.length;i++)mono[i]=2*Math.random()-1;
  }
  function envelope(node,t,length,vol,up) {
    const amp=ctx.createGain(), end=t+length;
    amp.gain.setValueAtTime(.0001,t);
    amp.gain.exponentialRampToValueAtTime(vol,t+up);
    amp.gain.exponentialRampToValueAtTime(.0001,end);
    node.connect(amp);amp.connect(master);amp.connect(wet);
  }
  function tone(t,frequency,vol,length,type='sine',up=.012,to=0){
    const osc=ctx.createOscillator();osc.type=type;
    osc.frequency.setValueAtTime(frequency,t);
    if(to)osc.frequency.exponentialRampToValueAtTime(to,t+length*.87);
    envelope(osc,t,length,vol,up);
    osc.start(t);osc.stop(t+length+.02);
  }
  function wash(t,f,to,vol,len=.25) {
    const n=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
    filter.type='bandpass';filter.Q.value=.91;
    filter.frequency.setValueAtTime(f,t);filter.frequency.exponentialRampToValueAtTime(to,t+len);
    n.buffer=hiss;n.connect(filter);envelope(filter,t,len,vol,len*.19);
    n.start(t);n.stop(t+len+.03);
  }
  function bell(t,n,v=.07){
    const f=pitch(n+24);
    tone(t,f,v,1.12);tone(t,f*2.005,v*.56,.7);tone(t,f*3.017,v*.24,.25);
  }
  function score(){
    if(!enabled||hush||ctx.state!=='running')return;
    const now=ctx.currentTime;
    if(at<now-.1)at=now+.05;
    while(at<now+.25) {
      const n=beat%16, chord=[0,-4,-2,-5,0,-4,3,-2][(beat>>4)%8];
      const step=battle?.205:.338;
      if(n===0){
        for(const k of [0,7,12]){
          const f=pitch(k+chord);
          tone(at,f,.047,step*19,'triangle',step*3);
          tone(at,f*1.006,.044,step*18,'sine',step*2.1);
        }
        if(!battle)wash(at,480,80,.13,.89);
      }
      if(n%4===0||battle&&[3,6,11,14].includes(n)){
        const base=pitch(chord+(n%8===4?7:0));
        tone(at,base,.094,battle?.64:1.84,'triangle',.033);
        if(battle){tone(at,115,n%4?.073:.126,.29,'sine',.003,32);wash(at,460,65,.082,.16);}
      }
      const v=[0,4,7,10,14].indexOf(n);
      if(v>=0)bell(at,chord+[0,7,15,12,7][v],battle?.022:.038);
      at+=step;beat++;
    }
  }
  function level() {
    if(!ctx)return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(enabled&&!hush?.56:.0001,ctx.currentTime,.046);
    if(enabled&&!hush){ctx.resume().catch(()=>{});score();}
    clearInterval(timer);
    if(enabled&&!hush)timer=setInterval(score,115);
  }
  function enable(value) {
    if(value&&!ctx)try{build();}catch{return false;}
    enabled=!!(value&&ctx);
    level();return enabled;
  }
  function play(action,k=0) {
    if(!enabled||hush||ctx.state!=='running')return;
    const t=ctx.currentTime+.004;
    if(action==='press'){tone(t,415,.076,.063,'triangle',.004,209);wash(t,1750,700,.032,.071);}
    if(action==='open')bell(t,7);
    if(action==='swing'){wash(t,300,3200,.15,.214);tone(t,202,.092,.14,'triangle',.004,43);}
    if(action==='impact'){wash(t,1750,276,.102,.084);tone(t,132,.127,.16,'sine',.004,42);}
    if(action==='dodge')wash(t,1400,180,.25,.391);
    if(action==='wound'){wash(t,476,78,.33);tone(t,98,.18,.47,'triangle',.006,42);}
    if(action==='cast'){
      const note=scales[k%scales.length];
      wash(t,284,4660,.201,k===3?.66:.34);
      tone(t,pitch(note+7),.12,.31,'triangle',.012,pitch(note+26));
      bell(t+.076,note+5,.091);
      if(k===3){tone(t,124,.22,.72,'sine',.009,30);bell(t+.141,note+12);}
    }
    if(action==='well'||action==='pick'){bell(t,14);bell(t+.086,19);}
    if(action==='boss'){tone(t,82,.21,1.65,'triangle',.111,55);wash(t,250,69,.46,.74);}
    if(action==='reward'||action==='win'){
      [0,7,12,15,19,24].forEach((n,i)=>bell(t+i*.089,n,.09));
      tone(t,73,.155,1.42,'triangle',.023);
    }
    if(action==='lost')[7,3,0,-5].forEach((n,i)=>tone(t+i*.12,pitch(n+12),.1,.96,'triangle'));
  }
  function events(list) {
    let struck=false;
    for(const e of list) {
      if(e.type==='hit'){if(!e.dot&&!struck)play('impact');struck=true;}
      else if(e.type==='cache')play('reward');
      else if(e.type==='reinforcements'&&e.boss)play('boss');
      else if(['wound','cast','dodge','swing','well','pick'].includes(e.type))play(e.type,e.index);
    }
  }
  function close(){
    enabled=false;clearInterval(timer);
    if(ctx){ctx.close().catch(()=>{});ctx=null;}
  }
  return {enable,play,events,close,combat:active=>{battle=active;},quiet:active=>{hush=active;level();}};
}
