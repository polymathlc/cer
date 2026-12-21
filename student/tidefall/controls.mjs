import {INPUT,heading,ground} from './engine.mjs';
import {navigation} from './navigation.mjs';
const actions={KeyJ:1,KeyQ:2,Digit1:2,KeyE:4,Digit2:4,KeyR:8,Digit3:8,KeyF:16,Digit4:16,Space:32};
const motion={KeyA:[-1,0],KeyD:[1,0],KeyW:[0,-1],KeyS:[0,1],
  ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
const modifiers=['ShiftLeft','ShiftRight'];
const length=(v,p)=>Math.hypot(p.x-v.x,p.z-v.z);

// One input vocabulary for keys, tap-to-move, target lock and multitouch.
// Buffer very short taps through one attack recovery. Pauses clear all input.
export function controls(root,sim,stage,settings,pause,morph){
  const controller=new AbortController(),{signal}=controller, down=new Set(), touches=new Map();
  const floor=root.querySelector('[data-plane]'), stick=root.querySelector('.tf-stick');
  const knob=stick.querySelector('i'), hero=sim.hero;
  const when=(node,event,fn,opts={})=>node.addEventListener(event,fn,{signal,...opts});
  const nav=navigation(sim.map);
  let active=false, destination=null, target=null, mouse=null, drag=null, joystick=null, axis=0;
  let buffered=0,until=0;
  function clearPoint(){target=null;destination=null;stage.marker(null);}
  function buffer(bit) {
    buffered=bit;until=sim.tick+6;
    if(bit===INPUT.dodge)clearPoint();
  }
  function stopStick() {
    axis=0;joystick=null;knob.style.transform='';
  }
  function flush(){
    down.clear();touches.clear();drag=null;mouse=null;buffered=0;
    stopStick();clearPoint();
    root.querySelectorAll('.tf-casting').forEach(el=>el.classList.remove('tf-casting'));
  }
  when(root,'keydown',e=>{
    if(!active||e.altKey||e.metaKey||e.ctrlKey)return;
    const k=e.code;
    if(!actions[k]&&!motion[k]&&!modifiers.includes(k)&&!['KeyP','KeyT'].includes(k))return;
    e.preventDefault();
    if(e.repeat)return;
    if(k==='KeyP'){pause();return;}
    if(k==='KeyT'){morph();return;}
    down.add(k);
    if(motion[k])clearPoint();
    if(actions[k])buffer(actions[k]);
  });
  when(root,'keyup',e=>{down.delete(e.code);});
  const at=e=>{
    const r=floor.getBoundingClientRect();
    return {x:e.clientX-r.left,y:e.clientY-r.top};
  };
  function point(e) {
    const client=at(e);
    let best=e.pointerType==='touch'?42:32, hit=null;
    for(const f of sim.foes) {
      const p=stage.project(f.x,ground(sim.map,f.x,f.z)+(f.boss?1.24:.79),f.z);
      const d=Math.hypot(p.x-client.x,p.y-client.y)/(f.boss?1.33:1);
      if(d<best){best=d;hit=f;}
    }
    target=hit;destination=hit?null:nav.destination(stage.aim(client.x,client.y));
    stage.marker(destination);
  }
  function turn(e){
    const r=stick.getBoundingClientRect(), x=e.clientX-r.left-r.width*.5, z=e.clientY-r.top-r.height*.5;
    const d=Math.hypot(x,z), k=Math.min(1,.35*r.width/Math.max(.01,d));
    knob.style.transform=`translate(${x*k}px,${z*k}px)`;
    axis=d<r.width*.079?0:heading(x,z);
    if(axis)clearPoint();
  }
  when(root,'pointerdown',e=>{
    if(!active||e.button!==0&&e.button!==2)return;
    const hit=e.target.closest('[data-input]');
    if(hit&&!hit.disabled){
      e.preventDefault();hit.setPointerCapture(e.pointerId);
      const bit=Number(hit.dataset.input);
      touches.set(e.pointerId,{bit,hit});hit.classList.add('tf-casting');buffer(bit);
    }else if(stick.contains(e.target)&&joystick===null){
      e.preventDefault();stick.setPointerCapture(e.pointerId);joystick=e.pointerId;turn(e);
    }else if(e.target===floor) {
      e.preventDefault();floor.setPointerCapture(e.pointerId);
      mouse=at(e);
      if(e.button===2||e.shiftKey) {
        touches.set(e.pointerId,{bit:INPUT.primary,manual:true});buffer(INPUT.primary);
      } else { drag=e.pointerId;point(e); }
    }
  });
  when(root,'pointermove',e=>{
    if(!active)return;
    if(e.pointerId===joystick){turn(e);return;}
    if(e.target===floor)mouse=at(e);
    if(drag===e.pointerId&&!target)point(e);
  });
  function up(e) {
    if(e.pointerId===drag)drag=null;
    if(e.pointerId===joystick)stopStick();
    touches.get(e.pointerId)?.hit?.classList.remove('tf-casting');
    touches.delete(e.pointerId);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])when(root,type,up);
  when(floor,'contextmenu',e=>e.preventDefault());
  when(floor,'wheel',e=>{
    if(!active||e.ctrlKey)return;
    e.preventDefault();stage.zoom(Math.sign(e.deltaY)*.048);
  },{passive:false});
  function sample(){
    let x=0,z=0,keys=0,aim=0,manual=false;
    for(const k of down){
      if(actions[k])keys|=actions[k];
      if(motion[k]){x+=motion[k][0];z+=motion[k][1];}
      if(modifiers.includes(k))manual=true;
    }
    for(const action of touches.values()){keys|=action.bit;manual||=action.manual;}
    let move=axis||heading(x,z);
    if(target?.hp<=0)clearPoint();
    if(move)clearPoint();
    else if(target||destination) {
      const pos=target||destination, dist=length(hero,pos);
      const angle=heading(pos.x-hero.x,pos.z-hero.z);
      if(dist>(target?2.01:.21))move=nav.steer(hero,pos,sim.tick);
      else if(!target)clearPoint();
      if(target){
        aim=angle;
        if(dist<2.82+target.radius)keys|=INPUT.primary;
      }
    }
    if(mouse&&manual) {
      const p=stage.aim(mouse.x,mouse.y);
      aim=heading(p.x-hero.x,p.z-hero.z);
    }
    if(settings.auto&&sim.foes.some(f=>length(hero,f)<2.7+f.radius))keys|=INPUT.primary;
    if(buffered&&sim.tick<=until)keys|=buffered;
    if(!hero.lock&&!hero.dash||buffered===INPUT.dodge)buffered=0;
    return {move,aim,keys};
  }
  return {sample,active(value){active=value;flush();},close(){flush();controller.abort();}};
}
