import * as T from './vendor/three.mjs';
import {V,Forge,dispose,color,METAL,LIT,TAU} from './forge.mjs';
import {captain,dragon,seedFruit,poseCaptain} from './champions.mjs';
import {monster,poseMonster} from './enemies.mjs';
import {FRUITS,ground,ASPECTS,KINDS} from './engine.mjs';
import {makeShore,lights,BIOMES} from './shores.mjs';
import {effects} from './effects.mjs';

const lerp=(a,b,t)=>a+(b-a)*t;
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
function angle(from,to,k) {return from+Math.atan2(Math.sin(to-from),Math.cos(to-from))*k;}
function contactTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=96;
  const ctx=canvas.getContext('2d'), g=ctx.createRadialGradient(48,48,1,48,48,48);
  g.addColorStop(0,'#000c');g.addColorStop(.52,'#0007');g.addColorStop(1,'#0000');
  ctx.fillStyle=g;ctx.fillRect(0,0,96,96);
  return new T.CanvasTexture(canvas);
}
function shade(scene,texture,radius) {
  const g=new T.PlaneGeometry(radius*2,radius*2);
  g.rotateX(-Math.PI/2);
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}));
  scene.add(mesh);mesh.renderOrder=1;return mesh;
}
export function diorama(screen) {
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,1,.1,60);
  const light=lights(scene,BIOMES[0],screen.shadows);
  scene.background=color(0x102932);scene.fog=new T.Fog(0x172635,7.9,14.2);
  light.hemi.intensity=1.311;
  light.rim.intensity=3.2;
  light.sun.intensity=2.463;
  light.sun.position.set(-4,7,3.42);
  if(light.sun.shadow){
    Object.assign(light.sun.shadow.camera,{left:-4,right:4,top:4,bottom:-4});
    light.sun.shadow.camera.updateProjectionMatrix();
  }
  const forge=new Forge(false);
  forge.rod([0,-.67,0],[0,-.31,0],3.7,3.7,0x1c2c35,.18,48);
  forge.rod([0,-.398,0],[0,-.081,0],1.951,1.941,0x2a3640,.36,48);
  forge.rod([0,-.127,0],[0,0,0],1.732,1.732,0x253343,.21,48);
  for(let k=0;k<48;k++){
    const a=k*TAU/48;
    forge.box([1.45*Math.sin(a),.003,1.45*Math.cos(a)],[.025,.018,k%6?.07:.34],0xd5ae64,[0,a,0],METAL);
    if(k%3===0)forge.stone([1.81*Math.sin(a),-.041,1.81*Math.cos(a)],[.037,.037,.049],0x69fbd5,[0,a,0],LIT);
  }
  for(const r of [.94,1.297,1.607,1.738])forge.band([0,0,0],r,.012,0xad884e,[Math.PI/2,0,0],METAL,52);
  for(const s of [-1,1]) {
    for(let j=0;j<4;j++){
      const x=s*(2.13+j*.86),z=-2.946-j*.54;
      forge.rod([x,-1,z],[x,5,z],.29,.29,0x18212a,.25,10);
      for(let u=0;u<5;u++)forge.band([x,u*.837,z],.3,.043,0x8c6341);
    }
  }
  for(let j=0;j<24;j++){
    const a=j*TAU/24;
    forge.box([2.556*Math.sin(a),1.06+2.556*Math.cos(a),-4.37],[.616,.263,.46],0x303b44,[0,0,-a],METAL);
    forge.stone([2.223*Math.sin(a),1.061+2.223*Math.cos(a),-4.024],[.047,.08,.045],0xd19d54,[0,0,-a],-.43);
  }
  scene.add(forge.build());
  const tex=contactTexture(),shadow=shade(scene,tex,1.04);shadow.position.y=.02;
  const halo=new T.PointLight(0x49efe1,27,7);
  halo.position.set(0,2.6,-2.57);scene.add(halo);
  let mesh, mode, yaw=-.41, pitch=.161, targetHeight=1.2;
  function set(index,who=0,form='hero'){
    if(mesh)dispose(mesh);
    mode=form;
    mesh=form==='fruit'?seedFruit(index):form==='dragon'?dragon(index):captain(index,who);
    mesh.scale.setScalar(mode==='dragon'?.69:1);
    targetHeight=mode==='fruit'?1.29:mode==='dragon'?1.11:1.34;
    scene.add(mesh);
    halo.color.set(FRUITS[index].color);
    light.follow.color.set(FRUITS[index].accent);
    light.follow.intensity=1.817;
    light.follow.position.set(1.454,2.71,2.17);
    yaw=mode==='dragon'?.79:-.41;
  }
  function render(t,w,h){
    if(!mesh||!w||!h)return;
    screen.resize(w,h);
    const time=screen.reduced?0:t;
    const aspect=cam.aspect=w/h;
    cam.updateProjectionMatrix();
    const dist=(mode==='dragon'?7.644:6.096)*Math.max(1,.9/aspect);
    cam.position.set(0,targetHeight+Math.sin(pitch)*dist,Math.cos(pitch)*dist);
    cam.lookAt(0,targetHeight,0);
    mesh.rotation.y=yaw+(mode==='fruit'?time*.736:Math.sin(time*.498)*.249);
    if(mode==='fruit')mesh.position.y=1.339+Math.sin(time*1.991)*.09;
    else poseCaptain(mesh,{combo:1,stride:0,dash:0,cast:false},time,0,0);
    screen.draw(scene,cam);
  }
  return {set,render,rotate:(x,y)=>{yaw+=x*.014;pitch=clamp(pitch+y*.005,-.04,.84);},
    close:()=>{tex.dispose();screen.clear(scene);}};
}

export function battlefield(screen,atlas,sim,overlay,full=false) {
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32.8,1,.35,92);
  const shore=makeShore(scene,sim.map,atlas,screen), fx=effects(scene,sim,shore,screen.reduced);
  const actors=new Map(),tex=contactTexture(),pos=V();
  const ctx=overlay.getContext('2d'),ray=new T.Raycaster(),plane=new T.Plane(V(0,1,0),0);
  const point=V(),focus=V(sim.hero.x,0,sim.hero.z);
  let width=0,height=0,shake=0,hurt=0,time=0,zoom=1,fullForm=full;
  let moveTo=null;
  function attach(f,hero=false) {
    const {fruit,hero:who}=sim.spec;
    const m=hero?(fullForm && (fruit===22||fruit===25)?dragon(fruit):captain(fruit,who)):monster(f);
    if(hero)m.scale.setScalar(m.userData.dragon?.768:1.047);
    m.rotation.y=Math.atan2(f.face.x,f.face.z);
    scene.add(m);
    const entry={f,mesh:m,walk:0,yaw:m.rotation.y,dead:0,scale:m.scale.x,
      shadow:shade(scene,tex,hero?.92:f.boss?1.461:.764),hero,flash:0};
    actors.set(f,entry);
    return entry;
  }
  function remove(actor) {
    actors.delete(actor.f);
    dispose(actor.mesh);dispose(actor.shadow);
  }
  attach(sim.hero,true);
  for(const f of sim.foes)attach(f);

  function showEvents(events) {
    for(const e of events) {
      fx.emit(e);
      if(!screen.reduced) {
        if(e.type==='wound') {shake=Math.max(shake,.103);hurt=.47;}
        if(e.type==='cast'&&e.index===3 || e.type==='fury')shake=Math.max(shake,.123);
        if(e.type==='hit'&&e.crit)shake=Math.max(shake,.045);
      }
    }
  }
  function place(entry,dt) {
    const {mesh,f,hero,shadow}=entry;
    if(f.hp<=0)entry.dead+=dt;
    if(!hero&&entry.dead>.51){remove(entry);return;}
    const y=ground(sim.map,f.x,f.z);
    const go=screen.reduced?1:1-Math.exp(-dt*17);
    entry.walk=lerp(entry.walk,f.move?1:0,go);
    entry.yaw=angle(entry.yaw,Math.atan2(f.face.x,f.face.z),1-Math.exp(-dt*(hero?29:17)));
    mesh.rotation.y=entry.yaw;
    const appear=f.appear?1-f.appear/22:1;
    if(!hero)mesh.scale.setScalar(entry.scale*clamp(appear*1.43,.05,1)*(1-clamp((entry.dead-.17)*3,.001,.993)));
    mesh.position.set(f.x,y-.031+Math.sin(appear*Math.PI)*.158,f.z);
    if(entry.dead){mesh.rotation.x=-Math.min(1,entry.dead*3.4)*1.28;mesh.position.y-=entry.dead*.46;}
    shadow.position.set(f.x,y+.048,f.z);
    shadow.material.opacity=clamp(1-entry.dead*2.51);
    if(hero) {
      const duration=f.cast?8+(f.cast-1)*2:f.combo?11:15;
      poseCaptain(mesh,f,time,entry.walk,f.attack?1-f.attack/duration:0,f.hurt/6);
    }else poseMonster(mesh,f,time,entry.walk,f.hurt/5);
    entry.flash=lerp(entry.flash,f.flash>0?.29:0,go);
    mesh.material.emissive.set(hero?0xff4530:0xff9156).multiplyScalar(entry.flash);
  }
  function resize(w,h) {
    if(!(w>0&&h>0))return;
    screen.resize(w,h);
    if(width===w&&height===h)return;
    width=w;height=h;
    const r=Math.min(devicePixelRatio||1,1.7);
    overlay.width=Math.round(width*r);overlay.height=Math.round(height*r);
    ctx.setTransform(r,0,0,r,0,0);
    camera.aspect=width/height;camera.updateProjectionMatrix();
  }
  function project(x,y,z) {
    pos.set(x,y,z).project(camera);
    return {x:(pos.x+1)*width*.5,y:(1-pos.y)*height*.5};
  }
  function aim(x,y) {
    ray.setFromCamera({x:x/width*2-1,y:1-y/height*2},camera);
    plane.constant=0;
    ray.ray.intersectPlane(plane,point);
    plane.constant=-ground(sim.map,point.x,point.z);
    ray.ray.intersectPlane(plane,point);
    return {x:point.x,z:point.z};
  }
  function iconText(label,x,y,font,fill){
    ctx.font=font;ctx.lineWidth=3.54;ctx.strokeStyle='#071015dd';
    ctx.strokeText(label,x,y);ctx.fillStyle=fill;ctx.fillText(label,x,y);
  }
  function bars() {
    ctx.clearRect(0,0,width,height);
    ctx.textAlign='center';ctx.lineJoin='round';ctx.globalAlpha=1;
    for(const f of sim.foes) {
      const z=ground(sim.map,f.x,f.z);
      const {x,y}=project(f.x,z+(f.boss?3.27:f.kind===0?1.43:f.kind===3?1.67:2.143),f.z);
      if(x<11||x>width-11||y<34||y>height-39){
        const a=Math.atan2(y-height*.5,x-width*.5);
        const sx=width*.5+Math.cos(a)*Math.min((width*.46)/Math.abs(Math.cos(a)),(height*.33)/Math.abs(Math.sin(a)));
        const sy=height*.49+Math.sin(a)*Math.min((width*.46)/Math.abs(Math.cos(a)),(height*.33)/Math.abs(Math.sin(a)));
        ctx.save();ctx.translate(sx,sy);ctx.rotate(a);
        ctx.fillStyle=f.boss?'#ffba4e':'#fa7350';ctx.strokeStyle='#150d15';ctx.lineWidth=2;
        ctx.beginPath();ctx.moveTo(8,0);ctx.lineTo(-6,5);ctx.lineTo(-2,0);ctx.lineTo(-6,-5);ctx.closePath();ctx.stroke();ctx.fill();ctx.restore();
        continue;
      }
      const w=f.boss?72:width<580?37:48;
      ctx.fillStyle='#100e13eb';ctx.fillRect(x-w*.5-1,y-1,w+2,6);
      ctx.fillStyle=f.aspect?'#ffa055':'#ff5846';ctx.fillRect(x-w*.5,y,w*f.hp/f.max,3.67);
      ctx.fillStyle='#ffe8baaf';ctx.fillRect(x-w*.5,y,w*f.hp/f.max,.91);
      if(!f.boss&&f.aspect)iconText(ASPECTS[f.aspect]+' '+KINDS[f.kind],x,y-4,
        '600 '+(width<540?11:13)+'px TideSmall, sans-serif','#ffe297');
    }
    if(moveTo){
      const p=project(moveTo.x,ground(sim.map,moveTo.x,moveTo.z)+.09,moveTo.z);
      ctx.strokeStyle='#b9ffe2';ctx.lineWidth=1.6;ctx.beginPath();ctx.ellipse(p.x,p.y,10,6,0,0,TAU);ctx.stroke();
    }
    for(const n of fx.numbers) {
      const p=project(n.x,n.y+(screen.reduced?.34:1.347*(1-(1-n.t)**3)),n.z);
      ctx.globalAlpha=clamp((.83-n.t)*4);
      iconText(n.label,p.x,p.y,'700 '+(n.crit?22:16)+'px TideSmall, sans-serif',n.css);
    }
    ctx.globalAlpha=1;
  }
  function render(dt,w,h) {
    resize(w,h);if(!width||!height)return;
    time+=dt;
    const hero=sim.hero, smooth=1-Math.exp(-dt*9.67);
    focus.x=lerp(focus.x,hero.x*.896,smooth);
    focus.z=lerp(focus.z,hero.z*.89,smooth);
    const y=ground(sim.map,hero.x,hero.z);
    focus.y=lerp(focus.y,y+.432,smooth);
    const distance=24.9*zoom*clamp(1.16/camera.aspect,.938,1.643);
    shake*=Math.exp(-dt*15);hurt*=Math.exp(-dt*6.7);
    camera.position.set(focus.x+shake*Math.sin(time*187),focus.y+distance*.756,
      focus.z+distance*.654+shake*Math.cos(time*204));
    camera.lookAt(focus.x,focus.y,focus.z);
    camera.updateMatrixWorld();
    scene.fog.near=distance+2.073;scene.fog.far=distance+16.344;
    for(const f of sim.foes)if(!actors.has(f))attach(f);
    for(const actor of actors.values())place(actor,dt);
    shore.animate(time,hero);
    fx.update(dt,time,hero);
    screen.draw(scene,camera,hurt);bars();
  }
  return {render,aim,project,showEvents,scene,
    marker:pos=>{moveTo=pos;},
    zoom:n=>{zoom=clamp(zoom+n,.85,1.31);},
    morph(value){
      if(fullForm===value)return;
      fullForm=value;remove(actors.get(sim.hero));attach(sim.hero,true);
      fx.emit({type:'blink',x:sim.hero.x,z:sim.hero.z});
    },
    close(){fx.close();tex.dispose();screen.clear(scene);ctx.clearRect(0,0,width,height);}
  };
}
