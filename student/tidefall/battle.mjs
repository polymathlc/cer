import {record,step,create,HZ,FRUITS} from './engine.mjs';
import {hud,board} from './hud.mjs';
import {controls} from './controls.mjs';
import {shoreCard,dragon,panel,button} from './interface.mjs';

export async function battle({root,encounter,settings,screen,audio,onClear,onLost,save}) {
  const {spec,id}=encounter;
  const sim=create(spec);
  root.innerHTML=board(spec,settings);
  const field=root.querySelector('.tf-board'), hold=root.querySelector('.tf-curtain');
  const header=hud(field,sim);
  let world, input, closed=false, state='ready', raf, prior=0, elapsed=0, log='',previous=-1;
  let endAt=0;
  function close(){
    closed=true;cancelAnimationFrame(raf);input?.close();world?.close();audio.combat(false);
  }
  function freeze(html) {
    hold.hidden=false;hold.innerHTML=html;
    field.classList.add('tf-frozen');
    hold.querySelector('.tf-gold')?.focus({preventScroll:true});
    input?.active(false);audio.combat(false);
  }
  function pause() {
    if(state!=='play'||sim.end||closed)return;
    state='pause';cancelAnimationFrame(raf);freeze(shoreCard(spec,true));
  }
  function resume() {
    if(!['pause','ready'].includes(state)||closed||document.hidden)return;
    state='play';hold.hidden=true;hold.replaceChildren();field.classList.remove('tf-frozen');
    input.active(true);prior=0;audio.combat(true);root.focus({preventScroll:true});
    raf=requestAnimationFrame(draw);
  }
  function morph() {
    if(!dragon(spec.fruit)||state!=='play'||sim.end)return;
    settings.dragon=!settings.dragon;world.morph(settings.dragon);save();
    header.notice(settings.dragon?FRUITS[spec.fruit].form:'Captain form');audio.play('cast',1);
  }
  function tick() {
    const {move,aim,keys}=input.sample();
    const sample=move*4096+aim*64+keys;
    if(previous!==sample){
      log+=record(sim.tick,move,aim,keys);previous=sample;
    }
    step(sim,move,aim,keys);
    world.showEvents(sim.events);header.events(sim.events);audio.events(sim.events);
  }
  function render(dt) {
    world.render(dt,field.clientWidth,field.clientHeight);
    header.render(true);
  }
  function draw(now){
    if(closed||state!=='play')return;
    const ms=prior?Math.max(0,now-prior):0;
    prior=now;
    const dt=Math.min(ms/1000,.18);
    if(!sim.end){
      elapsed+=dt;
      while(elapsed>=1/HZ&&!sim.end){tick();elapsed-=1/HZ;}
    }
    try{
      world.measure?.(ms);
      world.render(dt,field.clientWidth,field.clientHeight);
      header.render();
    }catch{onLost();return;}
    if(sim.end) {
      const won=sim.end==='won';
      if(!endAt){
        endAt=now+(settings.reduced?90:won?940:670);input.active(false);
        audio.combat(false);audio.play(won?'win':'lost');
        header.notice(won?'Shore secured':'The tide rises',120);
      }
      if(now>=endAt) {
        state=sim.end;
        if(won){onClear({id,log});return;}
        freeze(panel(sim.end==='storm'?'The storm arrived':'Fallen in battle',`${sim.kills} foes defeated`,
          `<p>${sim.end==='storm'?'Close the distance and hold your first technique for extra damage.':'Dodge through warning zones and look for green healing wells.'} Retry this shore without losing a hunt or class attack.</p>
          <div class="tf-pair">${button('home','To harbour','tf-black')}${button('start','Try again','tf-gold')}</div>`));
        return;
      }
    }
    raf=requestAnimationFrame(draw);
  }
  function leave(){
    if(state==='play'){pause();return;}
    if(!['pause','ready'].includes(state))return;
    state='leave';
    freeze(panel('Leave this shore?','Unsaved battle',`<p>Combat will restart on this same shore. Your Beli, relics and class attacks are safe.</p>
      <div class="tf-pair">${button('home','Leave now','tf-black')}${button('stay','Stay','tf-gold')}</div>`));
  }
  function stay(){state='pause';freeze(shoreCard(spec,true));}
  function back(){
    if(state==='play')pause();
    else if(state==='pause')resume();
    else if(state==='leave')stay();
    else if(state==='ready')leave();
    else return false;
    return true;
  }
  async function mount(){
    const plane=field.querySelector('[data-plane]');
    world=await screen.play(field.querySelector('[data-stage]'),plane,sim);
    if(!world||!field.isConnected||closed){world?.close();return;}
    input=controls(root,sim,world,settings,pause,morph);
    world.showEvents(sim.events);
    render(.04);
    freeze(shoreCard(spec));
  }
  try{await mount();}catch(error){close();throw error;}
  return {close,pause,resume,morph,back,leave,stay,resize(){
    if(!closed&&world&&state!=='play')render(0);
  },async restore(){
    if(closed||sim.end)return;
    pause();world?.close();input?.close();
    const old=field.querySelector('[data-plane]');
    old.replaceWith(old.cloneNode());
    await mount();
  }};
}
