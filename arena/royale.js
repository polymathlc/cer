'use strict';
function mountRoyale({v,now,send,resync,tell}){
  const {project,drawGrandstand,drawFloor,drawRails,rocket,electricity,sparks,streak}=ArenaView;
  const el=document.querySelector('#arena'),intro=document.querySelector('#intro'),status=document.querySelector('#status');
  const buttons=Array.from(document.querySelectorAll('.skill')),keys=new Set(),sprites=new Map();
  const ctrl=new AbortController(),on=(node,type,fn)=>node.addEventListener(type,fn,{signal:ctrl.signal});
  const me=v.me,alive=document.querySelector('#alive');
  let stopped=false,frame=v.frame,received=performance.now(),raf,timer,seq=frame.units.find(p=>p.id===me)?.seq||0;
  let hold=false,tap=false,joystick,stick={x:0,y:0},pointer={x:500,y:300},failures=0;
  // Retain quick combos while a move is in flight. One pending press per
  // slot keeps this bounded and prevents repeats from delaying other skills.
  const skills=[];
  function activate(i){
    if(!me||now()<v.launch||buttons[i]?.disabled||skills.includes(i))return;
    skills.push(i);
  }
  const canvas=()=>{
    const c=document.createElement('canvas');el.appendChild(c);c.width=2000;c.height=1200;
    const ctx=c.getContext('2d');ctx.scale(2,2);ctx.lineCap='round';ctx.lineJoin='round';return ctx;
  };
  const floor=canvas();drawGrandstand(floor,-3,1003,-3);drawFloor(floor);drawRails(floor,-3,1003,603);
  const under=canvas();
  const layer=document.createElement('div');layer.className='units';el.appendChild(layer);
  const top=canvas();
  const size=v.players.length>24?53:v.players.length>12?68:86;
  for(const p of v.players){
    const node=document.createElement('div');layer.appendChild(node);node.className='unit';
    node.innerHTML=ArenaRobots.bot({...p,team:p.id===me?0:1},{mini:true,manual:true,crowded:v.players.length>12&&p.id!==me});
    const u=frame.units.find(x=>x.id===p.id);
    sprites.set(p.id,{node,x:u.x,y:u.y,name:p.name});
  }
  function aim(e){
    const b=el.getBoundingClientRect(),x=(e.clientX-b.left)*1000/b.width,y=(e.clientY-b.top)*600/b.height+size*.32;
    const ratio=(y-109)/457;
    const depth=ratio*.986/(.785+ratio*(.986-.785));
    const k=1/((1-depth)/.785+depth/.986);
    pointer={x:500+(x-500)/k,y:600*depth};
  }
  function release(){keys.clear();stick={x:0,y:0};joystick=null;hold=tap=false;skills.length=0;}
  on(window,'blur',release);
  on(document,'visibilitychange',release);
  on(window,'keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||document.querySelector('dialog[open]'))return;
    const k=e.key.toLowerCase();
    if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)){e.preventDefault();keys.add(k);}
    if(!e.repeat && /^[1-4]$/.test(k)){e.preventDefault();activate(+k-1);}
  });
  on(window,'keyup',e=>keys.delete(e.key.toLowerCase()));
  for(const [i,b] of buttons.entries())on(b,'click',()=>activate(i));
  on(el,'pointerdown',e=>{
    if(!me||e.button!==0)return;
    el.setPointerCapture(e.pointerId);
    if(e.pointerType==='touch'&&e.clientX<el.getBoundingClientRect().left+el.clientWidth*.39)joystick={id:e.pointerId,x:e.clientX,y:e.clientY};
    else{aim(e);hold=tap=true;}
  });
  on(el,'pointermove',e=>{
    if(e.pointerId===joystick?.id)stick={x:(e.clientX-joystick.x)/35,y:(e.clientY-joystick.y)/35};
    else aim(e);
  });
  for(const type of ['pointercancel','pointerup','lostpointercapture'])on(el,type,e=>{
    if(e.pointerId===joystick?.id){joystick=null;stick={x:0,y:0};}
    else if(type!=='lostpointercapture')hold=false;
  });
  function motion(){
    const down=(a,b)=>Number(keys.has(a)||keys.has(b));
    return {dx:stick.x+down('d','arrowright')-down('a','arrowleft'),dy:stick.y+down('s','arrowdown')-down('w','arrowup')};
  }
  async function network(){
    if(stopped)return;
    if(now()<v.launch){timer=setTimeout(network,40);return;}
    const started=performance.now();
    const command=me?{...motion(),...pointer,seq:++seq,fire:hold,tap,slot:skills.shift()}:undefined;
    tap=false;
    try{
      const packet=await send(command);
      if(stopped)return;
      if(!packet.frame||packet.round!==v.round){resync();return;}
      failures=0;frame=packet.frame;received=performance.now();
      if(frame.done){resync();return;}
    }catch(e){
      if(stopped)return;
      skills.length=0;
      if(++failures===2)tell('Reconnecting to the battle…');
      resync();
    }
    timer=setTimeout(network,failures?400:Math.max(5,(me?85:150)-(performance.now()-started)));
  }
  function circle(ctx,x,y,r,colour,w=2,fill='',sy=1){
    ctx.beginPath();ctx.ellipse(x,y,r,r*sy,0,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    ctx.strokeStyle=colour;ctx.lineWidth=w;ctx.stroke();
  }
  function render(at){
    if(stopped)return;
    const elapsed=Math.min(160,at-received),t=frame.time+elapsed,wait=v.launch-now();
    if(wait>0)intro.innerHTML='<h2>'+Math.ceil(wait/1000)+'</h2>';else intro.hidden=true;
    under.clearRect(0,0,1000,600);top.clearRect(0,0,1000,600);
    const living=frame.units.filter(p=>p.hp>0);alive.textContent=living.length+' left';
    const mine=frame.units.find(p=>p.id===me);
    status.textContent=(mine?.hp?'Hull '+mine.hp+' / '+mine.max:'Spectating')+' · '+Math.ceil(frame.left/1000)+'s';
    if(frame.radius<590){
      under.save();under.beginPath();
      for(const [x,y] of [[0,0],[1000,0],[1000,600],[0,600]]){const a=project(x,y);under.lineTo(a.x,a.y);}
      under.closePath();under.clip();under.beginPath();under.rect(0,0,1000,600);
      for(let i=0;i<=96;i++){
        const a=project(500+frame.radius*Math.cos(i*Math.PI/48),300+frame.radius*Math.sin(i*Math.PI/48));
        if(i)under.lineTo(a.x,a.y);else under.moveTo(a.x,a.y);
      }
      under.closePath();under.fillStyle='#ff49573f';under.fill('evenodd');under.strokeStyle='#ff8576';under.lineWidth=3;under.stroke();under.restore();
    }
    for(const u of frame.units){
      const s=sprites.get(u.id),own=u.id===me;s.node.hidden=!u.hp;
      if(!u.hp)continue;
      const {dx,dy}=motion(),lead=own&&t>u.stun?Math.min(19,elapsed*.17)/Math.max(1,Math.hypot(dx,dy)):0;
      s.x+=(u.x+dx*lead-s.x)*.34;s.y+=(u.y+dy*lead-s.y)*.34;
      const p=project(s.x,s.y),w=size*p.k*(own?1.1:1),y=p.y-w*.39;
      s.node.style.cssText='left:'+p.x/10+'%;top:'+p.y/6+'%;width:'+w/10+'%;transform:translate(-50%,-85%) scaleX('+u.face+');z-index:'+Math.round(p.y);
      const col=own?'#53ffdb':'#ff9771';
      circle(under,p.x,p.y,w*.43,col,own?3:1,'#030f25aa',.33);
      if(own)circle(under,p.x,p.y,w*(.48+.04*Math.sin(t*.008)),col,1,'',.34);
      if(u.guard>t||u.absorb>t){
        const c=u.guard>t?'#59faff':'#ffd981';
        circle(top,p.x,y,w*.6,c,3,c+'2d');
        circle(top,p.x,y,w*.63,c+'9a',1.3);
        circle(top,p.x,y+Math.sin(t*.008)*w*.28,w*.51,c,1.5,'',.24);
      }
      if(u.burn>t||u.boost>t)sparks(top,p,(t%300)/300,24,u.burn>t?'#ff8332':'#5feeff',9);
      const topY=p.y-w*.92;
      top.fillStyle='#061222';top.fillRect(p.x-26,topY,52,6);
      top.fillStyle=col;top.fillRect(p.x-25,topY+1,50*u.hp/u.max,4);
      top.font='bold 13px system-ui';top.textAlign='center';top.lineWidth=3;top.strokeStyle='#071327';
      const title=u.stun>t?'STUN':u.guard>t?'SHIELD':u.target>t?'FOCUS':own?'YOU':s.name;
      top.strokeText(title,p.x,topY-4);top.fillText(title,p.x,topY-4);
    }
    for(const f of frame.fx){
      const age=(t-f.t)/520;
      if(age<0||age>1)continue;
      const a=project(f.x,f.y),b=project(f.u,f.v);a.y-=size*.32;b.y-=size*.32;
      top.save();top.globalAlpha=1-age;
      if(f.k==='rocket'){
        if(age<.58)rocket(top,a,b,age/.58);else sparks(top,b,(age-.58)/.42,105,'#ff8b43',24);
      }else if(['arc','spark','pulse'].includes(f.k)&&f.x!==f.u)electricity(top,a,b,t);
      else if(f.k==='ko')sparks(top,a,age,89,'#ff995a',24);
      else if(f.x===f.u&&f.y===f.v)circle(top,a.x,a.y,age*(f.k==='pulse'||f.k==='barrier'?180:75),'#7df8f7',4);
      else if(age<.52){
        top.globalAlpha=1-age/.52;
        streak(top,a,b,({rail:'#ffd166',laser:'#ff6093',scatter:'#b598ff',drone:'#94ff88'})[f.k]||'#43dfff',f.k==='shot'?1.2:2.5+f.l*.8);
        sparks(top,b,age*1.8,20,'#ffc152',6);
      }
      top.restore();
    }
    if(mine?.hp){
      const aimPoint=project(pointer.x,pointer.y);
      circle(top,aimPoint.x,aimPoint.y-size*.32,11,'#ffffff',1.5);
      buttons.forEach((button,i)=>{
        const ms=mine.ready[i]-t;
        button.disabled=ms>0||wait>0||mine.stun>t;
        button.querySelector('small').textContent=ms>0?(ms/1000).toFixed(1)+'s':mine.levels[i]?'Lv '+mine.levels[i]:'Ready';
      });
    }else for(const b of buttons)b.disabled=true;
    raf=requestAnimationFrame(render);
  }
  network();raf=requestAnimationFrame(render);
  return ()=>{stopped=true;ctrl.abort();clearTimeout(timer);cancelAnimationFrame(raf);};
}
