// Procedural ribbons, expanding waves, lightning, elemental signatures,
// strike volumes and ground warnings. Two dynamic meshes batch all geometry.
import * as T from './vendor/three.mjs';
import {TAU,color,V} from './forge.mjs';
import {FRUITS,ground,random} from './engine.mjs';
const C=new Map();
const rgb=c=>{if(!C.has(c))C.set(c,color(c));return C.get(c);};
const fire=0xff612c, danger=0xff452c, amber=0xffbf52, frost=0x8ceeff, white=0xfff5d4;
const v=(x,y,z)=>[x,y,z];
const mix=(a,b,p)=>a+(b-a)*p;
const up=(p,y)=>[p[0],p[1]+y,p[2]];
const rad=(p,a,r,y=0)=>[p[0]+Math.cos(a)*r,p[1]+y,p[2]+Math.sin(a)*r];
const ahead=(p,d,n,side=0,y=0)=>[p[0]+d.x*n+d.z*side,p[1]+y,p[2]+d.z*n-d.x*side];
const cap=n=>Math.max(0,Math.min(1,n));
class Strokes {
  constructor(scene,additive) {
    const size=additive?90000:24000;
    this.p=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage);
    this.c=new T.BufferAttribute(new Float32Array(size*4),4).setUsage(T.DynamicDrawUsage);
    this.geometry=new T.BufferGeometry();
    this.geometry.setAttribute('position',this.p);this.geometry.setAttribute('color',this.c);
    const m=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,vertexColors:true,fog:false,
      blending:additive?T.AdditiveBlending:T.NormalBlending});
    m.forceSinglePass=true;
    this.mesh=new T.Mesh(this.geometry,m);
    this.mesh.frustumCulled=false;this.mesh.renderOrder=additive?6:3;
    this.n=0;this.scale=additive?1.68:1;scene.add(this.mesh);
  }
  tri(a,b,c,hue,alpha,fade=alpha) {
    if(this.n+3>this.p.count)return;
    const tint=rgb(hue),r=tint.r*this.scale,g=tint.g*this.scale,bl=tint.b*this.scale;
    for(const q of [a,b,c]){
      const k=this.n++;
      this.p.setXYZ(k,q[0],q[1],q[2]);
      this.c.setXYZW(k,r,g,bl,q===a?alpha:fade);
    }
  }
  quad(a,b,c,d,hue,alpha,fade=alpha){
    this.tri(a,b,c,hue,alpha,fade);
    this.tri(c,d,a,hue,fade,alpha);
  }
  line(p,q,w,hue,alpha,w2=w) {
    const x=q[0]-p[0],z=q[2]-p[2],m=Math.sqrt(x*x+z*z)||1;
    const nx=m===1&&!x&&!z?1:-z/m,nz=x/m;
    this.quad(v(p[0]+nx*w,p[1],p[2]+nz*w),v(q[0]+nx*w2,q[1],q[2]+nz*w2),
      v(q[0]-nx*w2,q[1],q[2]-nz*w2),v(p[0]-nx*w,p[1],p[2]-nz*w),hue,alpha);
  }
  ring(p,r,w,hue,alpha,from=0,to=TAU,spin=0,count=36) {
    let a=rad(p,from,r),b=rad(p,from,r-w);
    for(let j=1;j<=count;j++){
      const t=mix(from,to,j/count),h=spin*Math.sin(t*3+from);
      const d=rad(p,t,r,h),c=rad(p,t,r-w,h);
      this.quad(a,b,c,d,hue,alpha);
      a=d;b=c;
    }
  }
  spike(a,b,w,hue,alpha) {
    const p=up(a,(b[1]-a[1])*.186);
    for(let k=0;k<4;k++){
      const u=rad(p,TAU*k/4,w),v=rad(p,TAU*(k+1)/4,w);
      this.tri(u,v,b,hue,alpha,.22*alpha);
      this.tri(u,v,a,hue,alpha,.57*alpha);
    }
  }
  finish(){
    this.geometry.setDrawRange(0,this.n);
    for(const a of [this.p,this.c]){
      a.clearUpdateRanges();if(this.n)a.addUpdateRange(0,this.n*a.itemSize);
      a.needsUpdate=true;
    }
    this.mesh.visible=!!this.n;
    this.n=0;
  }
}
function haze(scene,lamps,biome){
  if(!lamps.length)return {sprites:[]};
  const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
  const ctx=canvas.getContext('2d'),g=ctx.createRadialGradient(48,48,0,48,48,48);
  for(const [t,a] of [[0,1],[.14,.59],[.31,.245],[.61,.069],[1,0]])g.addColorStop(t,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,96,96);
  const texture=new T.CanvasTexture(canvas);
  const sprites=lamps.map(p=>{
    const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,color:p.fire?biome.spark:biome.light,
      opacity:.75,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
    sprite.position.set(p.x,p.y,p.z);
    sprite.scale.setScalar(2.94);scene.add(sprite);
    return sprite;
  });
  return {texture,sprites};
}

export function effects(scene,sim,shore,reduced) {
  const glow=new Strokes(scene,true), paint=new Strokes(scene,false);
  const transient=[],dust=[],numbers=[];
  const {color:main,accent:trim}=FRUITS[sim.spec.fruit],i=sim.spec.fruit;
  const at=(p,y=.086)=>[p.x,ground(sim.map,p.x,p.z)+y,p.z];
  const lamps=haze(scene,shore.lamps,shore.biome);
  const rng=random(sim.spec.seed^179);
  function scatter(p,hue,n,force=1) {
    if(reduced)return;
    for(let j=0;j<n&&dust.length<376;j++){
      const a=rng()*TAU,s=(.69+rng()*3.72)*force;
      dust.push({p,hue,vx:Math.cos(a)*s,vz:Math.sin(a)*s,vy:(1.72+rng()*4.73)*force,
        r:.015+rng()*.039,life:.213+rng()*.492,t:0});
    }
  }
  function emit(event) {
    const {type}=event,p=at(event),f=type==='wound';
    const kind=event.kind;
    if(['hit','wound','heal'].includes(type)){
      const h=f?0xff8365:type==='heal'?0x82ffa8:event.crit?0xffd25e:0xfff2d5;
      if(numbers.length<34 && (!event.dot||!reduced))numbers.push({x:p[0]+(rng()-.5)*.62,y:p[1]+1.86,z:p[2],
        label:(f?event.value?'−':'Guard':type==='heal'?'+':'')+(f&&!event.value?'':event.value),
        css:'#'+h.toString(16),crit:f||event.crit,t:0});
      if(!event.dot)scatter(up(p,.9),f?fire:trim,5);
      return;
    }
    const ttl={cache:.76,fall:.71,spawn:.56,blink:.38,arc:.23,beam:.179,wave:.332,swing:.257,cast:.47,
      impact:.44,lightning:.28,pulse:.43,dodge:.23,blast:.29,strike:.354,well:.68,meteor:.67,rift:.49,fury:.76}[type];
    if(!ttl)return;
    if(type==='cache')scatter(up(p,.65),amber,31,1.15);
    if(type==='fall'||type==='impact'||type==='cast'||type==='fury')
      scatter(up(p,.52),type==='fall'?amber:main,type==='fall'?18:14,event.boss?1.45:1);
    if(transient.length<132)transient.push({...event,kind,p,t:0,ttl,seed:rng()*100});
  }
  function groundPoint(p,a,r,y=.086) {
    const q=rad(p,a,r);
    q[1]=ground(sim.map,q[0],q[2])+y;return q;
  }
  function area(p,r,fraction,from=0,arc=TAU,hue=danger) {
    const n=Math.ceil(arc*6);
    let last=groundPoint(p,from,r);
    for(let j=1;j<=n;j++){
      const curr=groundPoint(p,from+arc*j/n,r);
      paint.tri(p,last,curr,hue,.13+.174*fraction);
      glow.line(last,curr,.035,hue,.95);
      if(j/n<fraction)glow.line(up(last,.012),up(curr,.012),.059,amber,.9);
      if(j===1&&arc<TAU)glow.line(p,last,.026,hue,.85);
      last=curr;
    }
    if(arc<TAU)glow.line(p,last,.026,hue,.85);
  }
  function lane(p,d,reach,width,fraction,cross) {
    const start=cross?-reach:0;
    const q=(along,w)=>{
      const v=ahead(p,d,along,w);
      v[1]=ground(sim.map,v[0],v[2])+.099; return v;
    };
    for(let i=0;i<12;i++){
      const k=mix(start,reach,i/12),n=mix(start,reach,(i+1)/12);
      const a=q(k,width),b=q(k,-width),c=q(n,-width),e=q(n,width);
      paint.quad(a,b,c,e,danger,.2+.135*fraction);
      glow.line(a,e,.037,danger,1);glow.line(b,c,.037,danger,1);
    }
    const t=mix(start,reach,fraction);
    glow.line(q(t,width),q(t,-width),.049,amber,1);
    glow.line(q(reach,width),q(reach,-width),.032,danger,.86);
  }
  function warnings() {
    for(const f of sim.foes) {
      const p=at(f,.12), atk=f.attacking;
      if(f.appear)glow.ring(p,.64, .045,fire,.74);
      if(f.stagger||f.root||f.slow) {
        glow.ring(p,f.radius+.09,.05,f.stagger?frost:main,.66);
        for(let j=0;j<5;j++){
          const a=rad(p,j*TAU/5,f.radius);
          glow.spike(a,up(a,.42),.09,f.stagger?frost:main,.72);
        }
      }
      if(f.dot) {
        for(let j=0;j<4;j++){
          const base=rad(p,j*1.59,f.radius*.69);
          glow.spike(base,up(base,.48+.324*Math.sin(sim.tick*.184+j)),.094,f.ailment==='venom'?0xa7f55c:fire,.7);
        }
      }
      if(f.boss)glow.ring(p,f.radius+.28,.039,f.phase===2?fire:amber,.596);
      if(!atk)continue;
      const {d,reach,width,shape}=atk,amount=1-atk.t/atk.duration;
      if(shape==='rain')continue;
      if(shape==='cone'||shape==='shot') {
        const a=Math.atan2(d.z,d.x),s=shape==='shot'?(f.boss?.79:.238):1.201;
        area(p,shape==='shot'?Math.min(4.3,reach):reach,amount,a-s,s*2);
      }else if(shape==='circle')area(p,reach,amount,0,TAU,atk.kind==='heal'?0x5fffd1:danger);
      else {
        lane(p,d,reach,width,amount,shape==='cross');
        if(shape==='cross')lane(p,{x:-d.z,z:d.x},reach,width,amount,true);
      }
    }
    for(const z of sim.zones) if(z.hostile) area(at(z),z.radius,1-z.timer/z.duration);
  }
  function lightning(p,q,n,fade,seed) {
    let last=p;
    for(let k=1;k<=n;k++){
      const a=k/n,s=Math.sin(a*Math.PI);
      const next=v(mix(p[0],q[0],a)+.189*s*Math.sin(41.39*k+seed),mix(p[1],q[1],a)+.25*s*Math.cos(19.19*k+seed),
        mix(p[2],q[2],a)+.24*s*Math.sin(55.97*k+seed));
      glow.line(last,next,.061,main,fade);glow.line(up(last,.022),up(next,.022),.024,white,fade);last=next;
    }
  }
  function orb(p,r,hue,a) {
    glow.spike(up(p,-r),up(p,r),r,hue,a);
    glow.spike(up(p,-r*.61),up(p,r*.61),r*.61,white,a);
  }

  // Every element leaves a different mark, including full-size crescents,
  // petals, coiling roots, forked lightning, feathers and fragments of ice.
  function signature(p,r,t,a,seed) {
    const n=reduced?4:9,u=Math.sin(Math.PI*t);
    for(let j=0;j<n;j++){
      const angle=TAU*j/n+seed, q=rad(p,angle,r*.77);
      const d=rad(p,angle+.42,r,1.12*u);
      switch(i) {
        case 0: case 15: // lightning
          if(j%3===0)lightning(up(q,1.85+u),rad(p,angle,r*t),7,a*.78,seed+j);break;
        case 1: case 7: // bubbles or seeds
          orb(up(q,u*(.58+.61*Math.sin(angle*3))),i===1?.158:.091,main,a);break;
        case 2: case 6: case 19: case 22: {
          let last=q;
          for(let k=1;k<=6;k++){
            const v=k/6;
            const next=rad(p,angle+v*(i===19?1.7:.49),r*(.74+.23*Math.sin(v*3.868)),
              u*(i===22?2.66:1.55)*v);
            glow.line(last,next,.15*(1-v)+.021,k>4?trim:main,a,.131*(1-v));
            if(i===2||i===6)glow.spike(last,rad(last,angle-.8,.26,.22),.066,trim,a);
            last=next;
          }break;
        }
        case 3: case 12: case 20: case 21:
          glow.spike(q,d,.133*u,main,a);
          glow.spike(q,up(q,1.94*u),.097*u,trim,a*.98);
          if(i===20)glow.tri(p,d,rad(p,angle+.25,r*.89,1.64*u),main,.1,a);
          break;
        case 4: case 10: case 16: {
          const c=i===16?[0xff738c,0xffcd42,0x71f28c,0x51dffb,0xbb64e0][j%5]:main;
          glow.spike(q,rad(q,angle,.41,1.7*u),.179*u,c,a);
          if(i===10)glow.line(rad(p,angle,.11),q,.018,white,a*.67);break;
        }
        case 8: case 14: case 18:{
          const tip=rad(p,angle+.14,r,1.34*u);
          for(const S of [-1,1])glow.tri(rad(p,angle,r*.26),rad(p,angle+S*.34,r*.69,.61*u),tip,
            S<0?main:trim,.1,a*.72);break;
        }
        case 11: case 13: case 23:
          glow.line(up(q,2.44*u),rad(q,angle,1.4,.36),.043,trim,a,.012);
          if(i===23 && j===0)paint.ring(p,r,.52,0x190923,a*.56);break;
        case 5: case 9: case 17: case 24: case 25:
          if(j%3===0)glow.ring(up(p,u*j*.22),r*(1-j*.05),i===24?.099:.048,j===0?main:trim,a,
            angle+t*3.2,angle+3.9+t*3.2,i===25?.48:.18,24);break;
      }
    }
  }
  function drawEvent(e) {
    const {type,p,d,seed}=e,t=cap(e.t/e.ttl),a=1-t,u=1-a*a;
    if(type==='swing'||type==='cast'&&e.kind==='arc') {
      const theta=Math.atan2(d.z,d.x), sign=e.combo===2?-1:1,range=e.radius||e.reach;
      const end=theta+sign*(-1.17+u*2.7);
      for(let j=0;j<13;j++){
        const k=j/13,angle=end-sign*2.016*k;
        const m=rad(p,angle,range*.945,.94+.39*Math.cos(angle)),n=rad(p,angle-sign*.16,range*.945,.94+.39*Math.cos(angle-sign*.16));
        glow.line(m,n,.054*(1-k),white,a*(1-k));
        glow.quad(m,n,rad(p,angle-sign*.16,range*.64,.77),rad(p,angle,range*.64,.77),main,a*(1-k),.01);
      }
    } else if(type==='arc')lightning(up(p,1.34),at(e.to,1.076),11,a,seed);
    else if(type==='lightning'){
      lightning(up(p,5.3),p,12,a,seed);
      glow.ring(p,2.13*u,.105*a,main,a);
    }else if(type==='beam'||type==='wave'){
      const q=up(p,1.109),w=type==='beam'?.125:.34;
      if(type==='beam'){
        glow.line(q,ahead(q,d,e.reach),w,main,a);glow.line(q,ahead(q,d,e.reach),.038,trim,a);
      }else{
        const end=ahead(q,d,e.reach*u),theta=Math.atan2(d.z,d.x);
        glow.ring(end,1.98,.169,main,a,theta-1.02,theta+1.02,.27,17);
      }
    }else if(type==='pulse'||type==='impact'){
      glow.ring(p,e.radius*(.45+.55*u),.066+.146*a,main,a*.95);
      if(type==='impact'||e.kind!=='orbit'&&e.kind!=='vortex')signature(p,e.radius,t,a*.91,seed);
    }else if(type==='cast'){
      glow.ring(p,1.123+u*.496,.062,trim,a);
      if(e.index>=2||['rush','blink','guard'].includes(e.kind))signature(p,e.index===3?3.68:1.676,t,a,seed);
      if(e.kind==='rush'||e.kind==='blink') {
        for(const sign of [-1,1])glow.line(ahead(p,d,0,sign*.41,.149),ahead(p,d,e.reach,sign*.717,.149),.132,main,a,.02);
      }
    }else if(type==='meteor'||type==='rift'){
      const fall=cap(e.t*30/e.delay);
      if(fall>=1)return;
      const q=rad(p,seed,2*(1-fall),6.6*(1-fall));
      orb(q,.332,main,.92);
      glow.line(q,rad(q,seed,1.12,1.96),.14,main,.7,.01);
      glow.ring(p,e.radius||.684,.029,trim,a);
    }else if(type==='strike'){
      const theta=Math.atan2(d.z,d.x);
      if(e.shape==='cone')glow.ring(up(p,.48),e.reach*u,.155,danger,a,theta-1.201,theta+1.201);
      if(e.shape==='circle')glow.ring(p,e.reach*u,.143,e.kind==='heal'?0x72fac5:danger,a);
      if(e.shape==='lane'||e.shape==='cross') {
        for(const dir of e.shape==='cross'?[d,{x:-d.z,z:d.x}]:[d]){
          const l=up(p,.349);
          glow.line(ahead(l,dir,e.shape==='cross'?-e.reach:0),ahead(l,dir,e.reach),.189,danger,a);
        }
      }
    }else if(type==='blast'||type==='fury') {
      glow.ring(p,(e.radius||2.3)*u,.16,fire,a);
      glow.spike(p,up(p,2.763*a),.56,fire,a);
    }else if(type==='dodge'||type==='blink'){
      glow.ring(p,1.41*u,.099*a,trim,a);
      if(d) glow.line(p,ahead(p,d,3.8*u),.15*a,trim,a);
    }else if(type==='fall'||type==='well'||type==='cache') {
      glow.ring(p,1.23*u,.059,amber,a);
      glow.spike(p,up(p,2.33*u),.17,amber,a);
    }
  }
  function update(dt,time,hero) {
    for(let j=0;j<lamps.sprites.length;j++) {
      const light=lamps.sprites[j];
      light.material.opacity=.72+(reduced?0:.104*Math.sin(j*13+time*8.75));
    }
    warnings();
    const center=at(hero,.103);
    glow.ring(center,.775,.025,0x7cffe2,.672);
    glow.ring(center,.806,.062,white,.745,Math.atan2(hero.face.z,hero.face.x)-.192,Math.atan2(hero.face.z,hero.face.x)+.192,0,6);
    if(hero.ward>0) {
      for(let j=0;j<3;j++)glow.ring(up(center,.393+j*.486),.835,.027,main,.528,
        time*1.37+j*1.86,time*1.37+j*1.86+3.754,.24,18);
    }
    for(const z of sim.zones) {
      if(z.hostile||z.age<0)continue;
      const {kind,reach}=z.skill, pos=at(z);
      if(kind==='field'||kind==='vortex'||kind==='storm'||kind==='renew'){
        for(let j=0;j<3;j++){
          const spin=time*1.36+j*2.093;
          glow.ring(pos,reach*(.72+j*.094),.055,j%2?trim:main,.72,spin,spin+4.343,.13,24);
        }
        if(kind==='vortex'){
          paint.ring(pos,reach,reach,0x120c24,.429);
          for(let j=0;j<7;j++)glow.ring(up(pos,j*.189),reach*(.176+.104*j),.058,main,.73,
            -time*4+j,-time*4+j+2.34,.31,17);
        }
      }else if(kind==='orbit'){
        for(let j=0;j<5;j++){
          const angle=time*4.11+j*TAU/5;
          const q=rad(pos,angle,reach,.94);
          glow.spike(up(q,-.221),up(q,.322),.089,trim,.934);
          glow.ring(up(pos,.95),reach,.052,main,.93,angle-.924,angle,.126,12);
        }
      }
    }
    for(const s of sim.shots){
      const h=s.hostile?danger:main, p=at(s,1.078);
      orb(p,s.hostile?.223:.149,h,1);
      glow.line(p,ahead(p,s.d,s.hostile?-.724:-1.289),.079,h,.876,.007);
    }
    const box=sim.map.cache;
    if(box&&!box.used){
      const p=at(box,.074);
      glow.ring(p,.961,.038,amber,.81);
      const gem=up(p,1.34+(reduced?0:.14*Math.sin(time*3)));
      glow.spike(gem,up(gem,.31),.15,amber,.89);
      glow.spike(gem,up(gem,-.23),.15,white,.78);
    }
    for(const b of sim.pick){
      const p=at(b,.47+.131*Math.sin(time*3.1+b.id));
      const hue=b.health?0x65ff83:0x43dfff;
      orb(p,.147,hue,.83);
      glow.ring(up(p,-.245),.256,.027,hue,.81);
    }
    for(let j=transient.length-1;j>=0;j--) {
      const e=transient[j];e.t+=dt;
      if(e.t>=e.ttl)transient.splice(j,1);
      else drawEvent(e);
    }
    for(let j=dust.length-1;j>=0;j--){
      const item=dust[j];item.t+=dt;
      if(item.t>item.life){dust.splice(j,1);continue;}
      const {p,vx,vy,vz,t,r,life,hue}=item;
      const q=[p[0]+vx*t,p[1]+vy*t-6.1*t*t,p[2]+vz*t];
      glow.line(q,[q[0]-vx*.019,q[1]-.102,q[2]-vz*.019],r,hue,1-t/life,.002);
    }
    for(let j=numbers.length-1;j>=0;j--)if((numbers[j].t+=dt)>.83)numbers.splice(j,1);
    glow.finish();paint.finish();
  }
  return {emit,update,numbers,close:()=>lamps.texture?.dispose()};
}
