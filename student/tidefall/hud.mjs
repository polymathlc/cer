import {HZ,LIMIT,coast,FRUITS,GATES,SHORES,GUARDIANS,ASPECTS,SIGILS} from './engine.mjs';
import {art,button,tool,keys,icon,dragon} from './interface.mjs';
function orb(kind,name) {
  return `<div class="tf-orb tf-${kind}"><div><i></i><b></b><small>${name}</small></div></div>`;
}
function technique(i,j,label,key,bit,locked=false){
  return `<button type="button" data-input="${bit}" title="${label} (${key})" aria-label="${label}"${locked?' disabled':''}>
    ${art(i,j)}<i class="tf-veil"></i><b>${locked?icon('lock'):''}</b><kbd>${key}</kbd></button>`;
}
export function board(spec,settings) {
  const i=spec.fruit;
  return `<div class="tf-board"><div data-stage></div><canvas data-plane aria-label="Tidefall battlefield"></canvas>
    <div class="tf-edge"></div>
    <div class="tf-goal">
      <span>${spec.raid?'Class raid':'Shore '+spec.round} &nbsp; · &nbsp; <time>1:55</time></span>
      <h3>${SHORES[spec.region]}</h3><span data-wave></span>
      <div class="tf-perks">${spec.relics.map(i=>`<i title="${SIGILS[i][0]}"></i>`).join('')}</div>
    </div>
    <div class="tf-boss" hidden><strong></strong><div><i></i></div><span></span></div>
    <div class="tf-pins">
      ${dragon(i)?tool('morph','bolt','Change form (T)'):''}
      ${tool('sound',settings.sound?'sound':'mute',settings.sound?'Mute sound':'Turn on sound')}
      ${tool('pause','pause','Pause battle (Esc)')}</div>
    <div class="tf-map"><canvas width="250" height="250" aria-hidden="true"></canvas></div>
    <div class="tf-banner" aria-live="polite"></div>
    <div class="tf-stick" aria-hidden="true"><i></i></div>
    <div class="tf-dock">${orb('life','Life')}<div class="tf-slots">
      <div class="tf-status"></div>
      ${technique(26,0,'Blade strike','J',1)}
      ${FRUITS[i].skills.map((s,k)=>technique(i,k,s.name,keys[k],2<<k,spec.mastery<GATES[k])).join('')}
      ${technique(26,1,'Dodge','Space',32)}
    </div>${orb('mana','Focus')}</div>
    <div class="tf-curtain" hidden></div>
  </div>`;
}

function chart(canvas,map) {
  const ctx=canvas.getContext('2d');
  const plate=document.createElement('canvas');
  plate.width=plate.height=250;
  const p=plate.getContext('2d'), scale=107/map.radius;
  for(const c of [p,ctx])c.setTransform(scale,0,0,scale,125,125);
  p.beginPath();
  for(let a=0;a<6.29;a+=.05){
    const r=coast(map,a);
    p.lineTo(r*Math.cos(a),r*Math.sin(a));
  }
  p.closePath();p.strokeStyle='#87a49f';p.lineWidth=.19;p.fillStyle='#375158';p.fill();p.stroke();
  function dot(c,q,r,tint){
    c.fillStyle=tint;c.beginPath();c.arc(q.x,q.z,r,0,Math.PI*2);c.fill();
  }
  for(const r of map.rocks)dot(p,r,r.radius,'#12232c');
  p.lineWidth=.13;p.strokeStyle='#ffefc424';
  for(let n=-10;n<=10;n+=5){
    p.beginPath();p.moveTo(-18,n);p.lineTo(18,n);p.moveTo(n,-18);p.lineTo(n,18);p.stroke();
  }
  return (foes,hero)=>{
    ctx.save();ctx.resetTransform();ctx.clearRect(0,0,250,250);ctx.drawImage(plate,0,0);ctx.restore();
    for(const well of map.wells)if(!well.used){
      ctx.fillStyle='#85ffc3';ctx.fillRect(well.x-.81,well.z-.24,1.62,.48);ctx.fillRect(well.x-.24,well.z-.81,.48,1.62);
    }
    if(map.cache&&!map.cache.used){
      ctx.save();ctx.translate(map.cache.x,map.cache.z);ctx.rotate(Math.PI/4);
      ctx.fillStyle='#ffdb60';ctx.fillRect(-.84,-.84,1.68,1.68);
      ctx.fillStyle='#674118';ctx.fillRect(-.44,-.44,.88,.88);ctx.restore();
    }
    for(const f of foes)dot(ctx,f,f.boss?1.04:.61,f.boss?'#ffd973':'#ff674b');
    ctx.save();ctx.translate(hero.x,hero.z);ctx.rotate(Math.atan2(hero.face.z,hero.face.x));
    ctx.strokeStyle='#001a39';ctx.lineWidth=.32;ctx.beginPath();
    ctx.moveTo(1.67,0);ctx.lineTo(-1.03,.941);ctx.lineTo(-.54,0);ctx.lineTo(-1.03,-.941);ctx.closePath();
    ctx.fillStyle='#fbffff';ctx.stroke();ctx.fill();ctx.restore();
  };
}

function label(node,s) {if(node.textContent!==s)node.textContent=s;}
export function hud(root,sim) {
  const q=k=>root.querySelector(k), {hero:h,spec}=sim;
  const boss=q('.tf-boss'),bar=boss.querySelector('i'),name=boss.querySelector('strong'),hp=boss.querySelector('span');
  const drawMap=chart(q('.tf-map canvas'),sim.map);
  const time=q('time'),wave=q('[data-wave]'),banner=q('.tf-banner'),status=q('.tf-status');
  const items=[...root.querySelectorAll('[data-input]')].map(node=>({node,veil:node.querySelector('.tf-veil'),timer:node.querySelector('b')}));
  function globe(sel){
    const v=q(sel+' i'),b=q(sel+' b');
    return (value,max)=>{v.style.height=value*100/max+'%';label(b,String(Math.ceil(value)));};
  }
  const life=globe('.tf-life'), focus=globe('.tf-mana');
  let shown=0,last=-1,wait=0;
  function notice(text,duration=41){
    banner.textContent=text;banner.classList.add('tf-shown');wait=sim.tick+duration;
  }
  function events(list){
    for(const e of list){
      if(e.type==='fury')notice('Guardian enraged');
      if(e.type==='well')notice('Healing well');
      if(e.type==='cache')notice('Focus & skills restored');
    }
  }
  function render(force=false) {
    const {foes,tick}=sim;
    if(last===tick&&!force)return;
    last=tick;
    const remaining=Math.ceil((LIMIT-tick)/HZ);
    label(time,Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'));
    time.classList.toggle('tf-urgent',remaining<=15);
    const commander=foes.find(f=>f.boss);
    boss.hidden=!commander;
    if(commander){
      bar.style.width=commander.hp/commander.max*100+'%';
      label(name,(commander.aspect?ASPECTS[commander.aspect]+' ':'')+GUARDIANS[spec.boss]);
      label(hp,commander.hp+' / '+commander.max);
      boss.classList.toggle('tf-rage',commander.phase===2);
    }
    label(wave,`Wave ${sim.phase} / ${sim.count}  ·  ${sim.kills} defeated`);
    if(shown!==sim.phase){
      shown=sim.phase;
      notice(commander?'Defeat the guardian':'Wave '+shown+' of '+sim.count);
    }
    if(tick>wait)banner.classList.remove('tf-shown');
    life(h.hp,h.max);focus(Math.floor(h.focus),100);
    root.classList.toggle('tf-danger',h.hp<=h.max*.26);
    label(status,[h.ward?'Armour '+h.ward:'',h.slow?'Slowed':'',h.invincible>10?'Evading':''].filter(Boolean).join('  ·  '));
    const skills=FRUITS[spec.fruit].skills;
    items.forEach(({node,veil,timer},j)=>{
      if(node.disabled)return;
      const skill=skills[j-1],cd=skill?h.cd[j-1]:j===0?h.attack:h.dodge;
      const total=skill?Math.round(skill.cd*h.haste):j===0?15:sim.has(3)?30:41;
      node.classList.toggle('tf-dry',!!skill&&h.focus<skill.cost);
      veil.style.height=Math.min(100,cd*100/total)+'%';
      label(timer,j&&cd>0?(cd>30?String(Math.ceil(cd/HZ)):(cd/HZ).toFixed(1)):'');
    });
    drawMap(foes,h);
  }
  return {render,events,notice};
}
