import {portrait,dragon} from './interface.mjs';

// Keep one GPU context per open game. The harbour, study pages and controls
// do not require a WebGL context. A loss can resume on the identical sim.
export function display(settings,notice,lost) {
  let screen, atlas, models, closed=false, fallback=false;
  let loader;
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  function onLost(e) {
    if(!screen||closed)return;
    e.preventDefault();fallback=true;
    lost();
  }
  canvas.addEventListener('webglcontextlost',onLost);
  async function prepare(){
    if(closed||settings.quality==='map'||fallback)return false;
    try{
      const [graphics,stage]=await (loader??=Promise.all([import('./screen.mjs'),import('./stage.mjs')]));
      if(closed)return false;
      if(!screen){
        if(!canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance'}))throw Error('WebGL 2 unavailable');
        screen=graphics.createScreen(canvas,settings.quality,settings.reduced);
      }
      models=stage;
      return {graphics,stage};
    }catch{
      fallback=true;
      if(!closed)notice('3D is unavailable on this device. Tactical mode is on.');
      return false;
    }
  }
  async function show(view,i,who,mode) {
    const ready=await prepare();
    if(!view.isConnected||closed)return;
    const still=()=>{
      const n=mode==='fruit'?i:mode==='dragon'&&dragon(i)?(i===22?44:45):26+who;
      view.innerHTML=`<div class="tf-still">${portrait(n)} Tactical mode</div>`;
      view.parentNode.querySelector('small').hidden=true;
    };
    if(!ready){still();return;}
    let stage,raf,prior=0,grab,t=0,done=false;
    const binds=new AbortController();
    function close(){
      if(done)return;
      done=true;binds.abort();cancelAnimationFrame(raf);stage?.close();canvas.remove();
    }
    function draw(now) {
      if(done||closed||!view.isConnected)return;
      const elapsed=prior?Math.min(100,now-prior):0;
      prior=now;t+=elapsed/1000;
      try {
        stage.render(t,view.clientWidth,view.clientHeight);
        if(elapsed)screen.measure(elapsed);
        if(!settings.reduced)raf=requestAnimationFrame(draw);
      }catch{close();fallback=true;still();}
    }
    try{
      view.replaceChildren(canvas);
      stage=models.diorama(screen);stage.set(i,who,mode);
      const on=(el,name,fn)=>el.addEventListener(name,fn,{signal:binds.signal});
      on(view,'pointerdown',e=>{grab=e;view.setPointerCapture(e.pointerId);});
      on(view,'pointermove',e=>{
        if(grab?.pointerId!==e.pointerId)return;
        stage.rotate(e.clientX-grab.clientX,e.clientY-grab.clientY);grab=e;
        if(settings.reduced)draw(performance.now());
      });
      on(view,'lostpointercapture',()=>{grab=null;});
      if(settings.reduced)on(window,'resize',()=>draw(performance.now()));
      draw(performance.now());
      return {close};
    }catch{
      close();fallback=true;still();
    }
  }
  async function play(view,overlay,sim){
    const ready=await prepare();
    if(!view.isConnected||closed)return;
    if(ready){
      try{
        if(!atlas) {
          const tex=await ready.graphics.loadAtlas();
          if(closed||!view.isConnected){tex.dispose();return;}
          atlas=tex;
        }
        view.replaceChildren(canvas);
        const field=models.battlefield(screen,atlas,sim,overlay,settings.dragon);
        return {...field,measure:ms=>screen.measure(ms),close(){field.close();canvas.remove();}};
      }catch{
        fallback=true;canvas.remove();
        notice('The 3D shore could not load. Switched to tactical mode.');
      }
    }
    const {tactical}=await import('./tactical.mjs');
    if(!view.isConnected||closed)return;
    return tactical(overlay,sim,settings.reduced,settings.dragon);
  }
  return {show,play,close(){
    closed=true;canvas.removeEventListener('webglcontextlost',onLost);
    atlas?.dispose();screen?.close();canvas.remove();
  }};
}
