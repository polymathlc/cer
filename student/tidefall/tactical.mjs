// Same encounters on managed browsers with WebGL disabled. The map and
// target projections use world coordinates, just like the 3D renderer.
import {FRUITS,coast} from './engine.mjs';
const tau=Math.PI*2;
export async function tactical(canvas,sim,reduced,full) {
  const c=canvas.getContext('2d');
  const atlas=new Image();
  atlas.src=new URL('./art/roster.webp',import.meta.url).href;
  try{await atlas.decode();}catch{}
  const sparks=[],s=sim.spec,col=FRUITS[s.fruit].color;
  const [sea,sand,rim]=[
    ['#061920','#274756','#69918c'],['#031411','#244736','#7e9a4c'],
    ['#1c0d10','#46262c','#bc5f30'],['#05142e','#375377','#6ba0aa']
  ][s.region];
  let w=0,h=0,scale=1,zoom=1,pin=null,originX=0,originY=0;
  function project(x,y,z){return {x:originX+x*scale,y:originY+(z-y*.76)*scale};}
  function aim(x,y){return {x:(x-originX)/scale,z:(y-originY)/scale};}
  function circle(x,z,r,fill,line,width=.06){
    c.beginPath();c.arc(x,z,r,0,tau);
    if(fill){c.fillStyle=fill;c.fill();}
    if(line){c.strokeStyle=line;c.lineWidth=width;c.stroke();}
  }
  function cross(x,z,r,fill){
    c.fillStyle=fill;c.fillRect(x-r,z-r*.25,2*r,.5*r);c.fillRect(x-r*.25,z-r,.5*r,2*r);
  }
  function warning(f){
    const a=f.attacking;
    if(!a||a.shape==='rain')return;
    const {reach:r,width:b}=a;
    c.save();c.translate(f.x,f.z);c.rotate(Math.atan2(a.d.z,a.d.x));
    c.globalAlpha=.45+.46*(1-a.t/a.duration);
    c.beginPath();c.moveTo(0,0);
    if(a.shape==='circle')c.arc(0,0,r,0,tau);
    if(a.shape==='lane')c.rect(0,-b,r,b*2);
    if(a.shape==='cross'){c.rect(-r,-b,r*2,2*b);c.rect(-b,-r,2*b,r*2);}
    if(a.shape==='cone'||a.shape==='shot')c.arc(0,0,r,-1.2,1.2);
    c.closePath();c.fillStyle=a.kind==='heal'?'#5fffc288':'#ff4a3299';c.fill();
    c.lineWidth=.068;c.strokeStyle='#ff9970';c.stroke();c.restore();
  }
  function figure(f,hero) {
    const i=hero?full&&(s.fruit===22||s.fruit===25)?s.fruit===22?44:45:26+s.hero:30+f.kind;
    const r=hero?1.09:f.boss?1.56:1;
    const tint=hero?col:f.boss?'#ffbe4b':'#ff6c49';
    c.save();c.translate(f.x,f.z);
    if(f.appear)c.globalAlpha=1-f.appear/24;
    circle(0,0,r*.67,'#030c16cb',tint,.045);
    if(f.flash)circle(0,0,r*.81,'#ffffff77');
    const jump=reduced?0:.061*Math.sin(f.stride*2)+(f.attack?.108:0);
    if(atlas.naturalWidth>0)c.drawImage(atlas,i%8*160,Math.floor(i/8)*160,160,160,-r,-r*1.54-jump,r*2,r*2);
    else circle(0,0,r*.6,tint);
    if(!hero) {
      c.fillStyle='#030913';c.fillRect(-r*.8,-1.61*r,r*1.6,.154);
      c.fillStyle=tint;c.fillRect(-r*.8,-1.61*r,r*1.6*f.hp/f.max,.125);
    }else{
      circle(0,0,.951,null,f.invincible?'#fff':col,.062);
      circle(f.face.x,f.face.z,.133,'#fff');
    }
    c.restore();
  }
  function showEvents(events){
    for(const e of events) {
      if(['heal','hit','wound','dodge','swing','cast','blast','pulse','impact','strike','lightning'].includes(e.type))
        sparks.push({...e,age:0});
    }
  }
  function render(dt,width,height){
    if(width<1||height<1)return;
    const ratio=Math.min(1.6,devicePixelRatio||1);
    if(width!==w||height!==h){
      w=width;h=height;canvas.width=w*ratio;canvas.height=h*ratio;
    }
    scale=Math.min(w/17,h/15)/zoom;
    originX=w*.5-sim.hero.x*scale*.85;originY=h*.465-sim.hero.z*scale*.84;
    c.setTransform(ratio,0,0,ratio,0,0);c.fillStyle=sea;c.fillRect(0,0,w,h);
    c.translate(originX,originY);c.scale(scale,scale);
    c.beginPath();
    for(let a=0;a<tau;a+=.03){
      const d=coast(sim.map,a);c.lineTo(d*Math.cos(a),d*Math.sin(a));
    }
    c.closePath();c.lineWidth=.62;c.strokeStyle=rim+'40';c.stroke();
    c.fillStyle=sand;c.fill();c.lineWidth=.12;c.strokeStyle=rim;c.stroke();
    c.save();c.clip();
    for(let j=-19;j<20;j+=1.45){
      c.strokeStyle='#ffefcc15';c.lineWidth=.022;c.beginPath();
      c.moveTo(-20,j);c.lineTo(20,j);c.moveTo(j,-20);c.lineTo(j,20);c.stroke();
    }
    c.restore();
    for(const n of [2.8,3.1,5,5.12])circle(0,0,n,null,'#ffefd326',.023);
    for(const r of sim.map.rocks){
      circle(r.x,r.z,r.radius,'#05151c',rim,.074);
      for(let j=-1;j<=1;j++)circle(r.x+j*.32,r.z-.22+Math.sin(j*r.yaw)*.24,r.radius*.46,sand,rim,.056);
    }
    for(const a of sim.map.wells)if(!a.used){
      circle(a.x,a.z,a.radius,'#0a302e','#7dffca');cross(a.x,a.z,.45,'#7dffca');
    }
    const box=sim.map.cache;
    if(box&&!box.used){
      circle(box.x,box.z,.97,'#7a4b27','#ffe788');
      c.fillStyle='#ffc53f';c.fillRect(box.x-.61,box.z-.4,1.22,.8);
      c.fillStyle='#542d20';c.fillRect(box.x-.13,box.z-.15,.26,.3);
    }
    for(const item of sim.pick)circle(item.x,item.z,.18,item.health?'#91ff8d':'#5abaff','#fff');
    for(const z of sim.zones){
      if(z.hostile)circle(z.x,z.z,z.radius,'#ff462578','#ffb175',.081);
      else if(['meteor','field','vortex','storm'].includes(z.skill.kind))
        circle(z.x,z.z,z.skill.reach,col+'24',col);
    }
    for(const f of sim.foes)warning(f);
    if(pin)circle(pin.x,pin.z,.36,null,'#ffedba');
    for(const f of sim.foes)figure(f,false);
    figure(sim.hero,true);
    for(const p of sim.shots)circle(p.x,p.z,p.hostile?.21:.16,p.hostile?'#f6290b':col,'#fff');
    for(let j=sparks.length-1;j>=0;j--){
      const e=sparks[j];e.age+=dt;
      if(e.age>.58){sparks.splice(j,1);continue;}
      c.globalAlpha=Math.min(1,2.2-e.age*3.7);
      const tint=e.type==='wound'||e.type==='strike'||e.type==='blast'?'#ff613a':e.type==='heal'?'#9cff99':e.type==='hit'?'#fff3b3':col;
      if(e.value){
        c.fillStyle=tint;c.strokeStyle='#0a0a10';c.lineWidth=.092;c.font='bold .65px TideSmall, sans-serif';c.textAlign='center';
        const y=e.z-1.9-(reduced?0:e.age*2);
        c.strokeText(e.value,e.x,y);c.fillText(e.value,e.x,y);
      }else{
        const r=(e.radius||2.1)*(reduced?1:Math.min(1,.22+e.age*2.61));
        circle(e.x,e.z,r,null,tint,.093);
      }
      c.globalAlpha=1;
    }
  }
  return {render,project,aim,showEvents,marker:p=>{pin=p;},morph:v=>{full=v;},
    zoom:d=>{zoom=Math.min(1.8,Math.max(.85,zoom+d));},close(){sparks.length=0;}};
}
