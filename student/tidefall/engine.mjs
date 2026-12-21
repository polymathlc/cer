// Poly Fruits • Tidefall. The browser and the Cloud Function run these exact
// fixed steps. Never use wall time, Math.random, the DOM or a render callback here.
export const BUILD = 'tidefall-1';
export const HZ = 30, LIMIT = 3450; // worst-case input log is 17,250 ASCII bytes
export const GATES = [0, 30, 90, 180];
export const SAILORS = ['Kaito', 'Mira', 'Ren', 'Zia'];
export const GUARDIANS = ['Reef Raider', 'Admiral Brass', 'Frost Fang', 'Jade Ronin',
  'Ember Queen', 'Storm Warden', 'Abyss Knight', 'Crownbreaker'];
export const SHORES = ['Drowned Abbey', 'Briar Hollow', 'Ashen Caldera', 'Glassfjord'];
export const SIGILS = [
  ['Sunsteel', 'Attacks and techniques deal 18% more damage.'],
  ['Moon well', 'Gain 32 maximum health for the next shores.'],
  ['Hourglass', 'Techniques recharge 16% faster.'],
  ['Sea wind', 'Move 12% faster and shorten dodge recovery.'],
  ['Pearl heart', 'Restore 5 health when a foe falls.'],
  ['Conduit', 'Recover 4 extra focus each second.'],
  ['Starfall', 'Add 14% critical chance. Critical hits deal double damage.'],
  ['Stone oath', 'Start each shore with 35 points of armour.']
];

// In wallet order. Each technique has its own behavior, cost, recharge,
// power, reach, number of strikes, and secondary effect. These data drive
// both simulation and tooltips. Indices 22 and 25 have different dragon rigs.
function skill(name, kind, cost, seconds, power, reach, count = 1, effect = '') {
  return { name, kind, cost, cd:Math.round(seconds * HZ), power, reach, count, effect };
}
function fruit(id, name, color, accent, form, weapon, ...skills) {
  return { id, name, color, accent, form, weapon, skills };
}
const s = skill;
export const FRUITS = [
  fruit('spark','Spark','#ffbc24','#b1eaff','Storm runner','sabre',
    s('Volt Jab','chain',0,.48,15,7,2), s('Arc Step','rush',20,3.2,38,5,1,'shock'),
    s('Coil Shield','guard',24,7,36,4,3,'shock'), s('Thunder Crown','storm',60,12,26,5,7,'shock')),
  fruit('foam','Foam','#26c7ff','#c8fffe','Pearl diver','staff',
    s('Bubble Pop','bolt',0,.46,18,10,1,'chill'), s('Jet Stream','beam',18,3,15,9,4,'push'),
    s('Pearl Veil','guard',22,7,30,4,1,'mend'), s('Tidal Palace','nova',56,11,33,7,3,'freeze')),
  fruit('briar','Briar','#81d949','#eaff98','Thorn knight','spear',
    s('Thorn Flick','fan',0,.57,10,8,3,'venom'), s('Root Snare','field',18,4,11,3.6,5,'root'),
    s('Bramble Guard','guard',27,7,40,3.2,5,'venom'), s('Wildwood Rush','rush',48,10,92,8,2,'root')),
  fruit('cinder','Cinder','#ff6236','#ffcd46','Ash dancer','twin',
    s('Fire Snap','bolt',0,.45,18,9,1,'burn'), s('Ember Volley','fan',18,3,17,10,7,'burn'),
    s('Ash Cloak','orbit',23,7,14,2.4,4,'burn'), s('Inferno Ring','nova',52,12,44,6,3,'burn')),
  fruit('quartz','Quartz','#e68cff','#83ecff','Geode sentinel','hammer',
    s('Gem Shard','lance',0,.6,25,10), s('Crystal Lance','lance',20,3,50,12,2,'root'),
    s('Geode Shell','guard',26,8,55,3,2,'push'), s('Diamond Rift','rift',54,12,57,9,5,'shock')),
  fruit('gale','Gale','#71f3dc','#e9fffa','Wind falcon','twin',
    s('Wind Cut','arc',0,.37,17,4.4,1,'push'), s('Kite Dash','rush',16,2,34,6,1,'push'),
    s('Slipstream','blink',22,5,40,5.4,1,'root'), s('Sky Cyclone','vortex',50,10,17,5.5,9,'pull')),
  fruit('reef','Reef','#ff6786','#94ffed','Coral shaman','spear',
    s('Coral Pike','lance',0,.51,22,8,1,'bleed'), s('Surge Kick','rush',18,3,46,5,1,'push'),
    s('Shell Wall','guard',26,8,55,3.7,2,'chill'), s('Lagoon Crush','meteor',52,11,63,4,3,'freeze')),
  fruit('mango','Mango','#ffab28','#a7f269','Sun gardener','staff',
    s('Seed Shot','bolt',0,.36,15,10), s('Juice Burst','nova',18,3,36,4.5,1,'sap'),
    s('Sun Ripen','renew',24,9,22,4,4,'mend'), s('Golden Harvest','storm',55,13,28,5,6,'sap')),
  fruit('moth','Moth','#bf92ff','#ffb0ed','Lunar moth','staff',
    s('Dust Flap','fan',0,.54,10,7,4,'chill'), s('Silk Bind','chain',19,3.6,34,8,5,'root'),
    s('Cocoon Dance','blink',21,6,35,5,1,'mend'), s('Moon Swarm','swarm',48,11,18,11,10,'venom')),
  fruit('echo','Echo','#819aff','#6bfff6','Pulse pilot','hammer',
    s('Ping Strike','wave',0,.53,13,7,2), s('Twin Pulse','nova',21,3,24,4.8,2,'push'),
    s('Sound Barrier','guard',25,7,40,4.5,2,'shock'), s('Sonic Boom','wave',50,11,37,12,4,'shock')),
  fruit('frost','Frost','#87eaff','#ecffff','Glacier wolf','sabre',
    s('Ice Dart','bolt',0,.37,16,11,1,'chill'), s('Glacier Glide','rush',21,3.5,37,6,1,'freeze'),
    s('Snow Shelter','guard',25,7,38,4,2,'freeze'), s('Polar Night','field',58,12,22,6,7,'freeze')),
  fruit('dune','Dune','#ffc577','#ff8050','Dune scorpion','spear',
    s('Sand Jab','arc',0,.38,19,4.3,1,'bleed'), s('Dust Devil','vortex',21,4,9,3.7,6,'pull'),
    s('Mirage Twist','blink',19,5,38,5,1,'venom'), s('Buried City','rift',51,11,55,10,6,'root')),
  fruit('forge','Forge','#ff6946','#ffdb80','Anvil giant','hammer',
    s('Iron Tap','arc',0,.58,32,3.9,1,'shock'), s('Anvil Drop','meteor',20,3,58,3,1,'shock'),
    s('Molten Armour','guard',26,7,52,3.1,3,'burn'), s('Titan Hammer','meteor',55,12,145,5,1,'push')),
  fruit('comet','Comet','#40e6ff','#f7ffff','Comet lancer','spear',
    s('Star Fleck','fan',0,.45,12,10,3), s('Meteor Dive','rush',18,3,49,7,1,'burn'),
    s('Orbit Guard','orbit',25,7,17,2.7,4,'shock'), s('Cosmic Crash','meteor',53,10,72,3.8,4,'burn')),
  fruit('lotus','Lotus','#ff75b8','#ffecad','Lotus spirit','twin',
    s('Petal Cut','lance',0,.46,20,8.5,1,'sap'), s('Blossom Spin','nova',17,3,19,4.3,3,'bleed'),
    s('Spring Water','renew',25,8,30,4,3,'mend'), s('Sacred Bloom','field',51,11,23,5,6,'sap')),
  fruit('tempest','Tempest','#8482ff','#fde978','Storm herald','sabre',
    s('Rain Needle','lance',0,.36,16,10,1,'chill'), s('Squall Lunge','rush',17,3,45,6.5,1,'shock'),
    s('Storm Eye','orbit',25,7,16,3.2,5,'pull'), s('Sky Splitter','chain',49,10,108,12,10,'shock')),
  fruit('prism','Prism','#57ffc0','#ffe1ff','Crystal crane','spear',
    s('Light Beam','beam',0,.52,13,10,2), s('Spectrum Rush','rush',21,3,42,7,1,'sap'),
    s('Mirror Dance','blink',23,6,48,6,2,'shock'), s('Rainbow Flare','fan',47,10,53,14,13,'burn')),
  fruit('vortex','Vortex','#b67cff','#ff74bf','Gravity mage','staff',
    s('Spiral Slice','arc',0,.4,21,4.5,1,'pull'), s('Gravity Well','vortex',20,4,10,4,6,'pull'),
    s('Void Step','blink',20,5,48,6.4,1,'root'), s('Event Horizon','vortex',56,12,20,6,9,'pull')),
  fruit('aurora','Aurora','#4df7c8','#e6ff77','Polar spirit','sabre',
    s('Glow Arrow','lance',0,.39,19,11,1,'sap'), s('Ribbon Wave','wave',18,3,20,9,3,'freeze'),
    s('Northern Light','renew',23,7,26,4.2,3,'mend'), s('Dawn Chorus','swarm',51,11,22,12,10,'shock')),
  fruit('kraken','Kraken','#477bff','#62fff5','Deep kraken','spear',
    s('Ink Jet','fan',0,.52,13,9,4,'venom'), s('Tentacle Slam','rift',21,3.5,36,8,4,'root'),
    s('Deep Dive','blink',20,5,52,6.5,1,'freeze'), s('Trench Terror','vortex',52,11,22,6,8,'venom')),
  fruit('phoenix','Phoenix','#ff8834','#ffe889','Solar phoenix','twin',
    s('Feather Dart','fan',0,.44,12,10,3,'burn'), s('Blazing Wings','rush',17,3,54,6.8,1,'burn'),
    s('Rebirth','renew',26,9,38,4,3,'mend'), s('Solar Flight','rush',48,10,118,10,3,'burn')),
  fruit('nova','Nova','#ffda57','#ff8966','Star breaker','hammer',
    s('Plasma Bolt','bolt',0,.45,23,11,1,'shock'), s('Starfall','meteor',22,3.8,38,3.4,3,'burn'),
    s('Solar Halo','orbit',22,6,18,3,5,'burn'), s('Galaxy Burst','nova',55,11,45,7,4,'push')),
  fruit('nidhogg','Nidhogg','#b4f654','#fff386','Worldroot wyrm','sabre',
    s('Fang Strike','arc',0,.4,26,4.9,1,'venom'), s('Wing Tempest','wave',20,3,26,10,3,'push'),
    s('Scale Guard','guard',23,7,58,4.5,3,'venom'), s('Worldroot Roar','nova',53,11,48,7.6,4,'root')),
  fruit('imu','Imu','#c76cff','#f3baff','Eclipse oracle','staff',
    s('Ink Needle','lance',0,.38,21,12,1,'venom'), s('Black Tide','wave',21,3,25,9.5,3,'pull'),
    s('Shadow Mantle','orbit',24,7,20,3.2,6,'sap'), s('Total Eclipse','field',54,11,29,6.5,7,'freeze')),
  fruit('gear5','Gear 5 Rubber','#ff85b6','#fffbd0','Spring boxer','fists',
    s('Coil Punch','wave',0,.42,14,7,2,'push'), s('Bounce Barrage','swarm',21,3,15,9,6,'shock'),
    s('Spring Guard','guard',22,6,46,5,3,'push'), s('Sky Rebound','meteor',51,10,70,4.4,4,'shock')),
  fruit('dragon','Dragon','#35e7c2','#ffcf61','Jade dragon','spear',
    s('Jade Fang','arc',0,.4,24,4.7,1,'bleed'), s('Dragon Breath','beam',19,3,16,10,5,'burn'),
    s('Scale Wall','guard',24,7,53,4,3,'shock'), s('Heavenly Torrent','storm',54,11,29,6,7,'shock'))
];

export const MOVES = {
  arc:'Sweep a wide arc', bolt:'Fire a bursting shot', chain:'Leap between foes',
  fan:'Spread projectiles', lance:'Pierce a line', beam:'Channel a ray',
  rush:'Dash through foes', wave:'Send out a shockwave', field:'Enchant the ground',
  guard:'Shield yourself and repel attackers', orbit:'Gain armour and orbiting blades',
  blink:'Vanish and strike at both ends', renew:'Heal and pulse around you',
  nova:'Blast outward', meteor:'Strike from above', rift:'Fracture the ground',
  storm:'Call down a storm', swarm:'Send seekers', vortex:'Drag enemies together'
};
export const EFFECTS = {burn:'Burn', venom:'Poison', chill:'Slow', bleed:'Bleed',
  freeze:'Freeze', root:'Entangle', shock:'Stun', push:'Knock back',
  sap:'Steal life', mend:'Heal', pull:'Pull in'};
export const KINDS = ['Razor crab','Lantern wraith','Irontide guard','Tusk hound','Reef chanter','Spine archer'];
export const ASPECTS = ['','Swift','Gilded','Volatile','Frostbound','Leeching'];
const TAU = Math.PI * 2;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const snap = n => Math.round(n * 10000) / 10000;
const sq = n => n*n;
const dist2 = (a,b) => sq(a.x-b.x)+sq(a.z-b.z);
const len = (x,z) => Math.sqrt(x*x+z*z);
const unit = (x,z) => {
  const r = len(x,z);
  return r > .0001 ? {x:snap(x/r),z:snap(z/r)} : {x:0,z:-1};
};
const dir = (a,b) => unit(b.x-a.x,b.z-a.z);
const offset = (p,d,n) => ({x:snap(p.x+d.x*n),z:snap(p.z+d.z*n)});
const rot = (d,a) => ({x:snap(d.x*Math.cos(a)-d.z*Math.sin(a)),z:snap(d.x*Math.sin(a)+d.z*Math.cos(a))});
const direction = i => i ? directions[i-1] : null;
const directions = Array.from({length:32}, (_,i) => rot({x:1,z:0},i*TAU/32));
export const heading = (x,z) => x*x+z*z < .0001 ? 0 : 1+((Math.round(Math.atan2(z,x)*32/TAU)+32)%32);
export function random(seed) {
  let x = seed | 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let y = Math.imul(x ^ x>>>15, 1 | x);
    y = y + Math.imul(y ^ y>>>7, 61 | y) ^ y;
    return ((y ^ y>>>14)>>>0) / 4294967296;
  };
}

// Smoothly interleaved islands leave a connected, unobstructed central
// clearing. Both renderer and collision solver sample the same coast.
export function coast(map, angle) {
  return snap(map.radius + 1.45*Math.sin(map.lobes*angle+map.a) +
    .85*Math.sin(7*angle+map.b)+.52*Math.cos(11*angle+map.c));
}
export function ground(map,x,z) {
  const rim = clamp((len(x,z)-coast(map,Math.atan2(z,x))+.15)/2.5,0,1);
  return .23*Math.sin(.39*x+map.a)*Math.cos(.38*z+map.b)
    + .14*Math.cos(.5*z+.12*x+map.c)+.07*Math.cos(.86*x-.33*z)
    - rim*rim*2.8;
}
export function makeMap(spec) {
  const rng = random(spec.seed);
  const map = {region:spec.region, radius:spec.raid ? 10.8 : 13.7+rng()*2.5,
    lobes:3+Math.floor(rng()*3), a:rng()*TAU,b:rng()*TAU,c:rng()*TAU, rocks:[], wells:[]};
  const n = spec.raid ? 4 : 6+Math.floor(rng()*5);
  for (let i=0;i<n;i++) {
    const angle = map.b+(i+.4*rng())*TAU/n;
    const radius = .58+rng()*.76;
    const d = 5.2+rng()*(coast(map,angle)-7.6);
    const rock = {x:snap(Math.cos(angle)*d),z:snap(Math.sin(angle)*d),
      radius:snap(radius),type:Math.floor(rng()*5), yaw:angle};
    if (map.rocks.every(r=>dist2(r,rock)>sq(3+r.radius+radius))) map.rocks.push(rock);
  }
  for(const k of [-1,1]) map.wells.push({x:k*(3.2+rng()*.6),z:rng()*3-1.5,radius:.75});
  // A detour toward the rim can refill focus. Keep the three pickup
  // locations clear of collision footprints and outside the spawn point.
  if(!spec.raid){
    const base=rng()*TAU;
    for(let j=0;j<36&&!map.cache;j++){
      const a=base+TAU*j/36;
      const r=5.7+rng()*Math.max(.1,coast(map,a)-8.5);
      const p={x:snap(r*Math.cos(a)),z:snap(r*Math.sin(a)),radius:.81};
      if([...map.rocks,...map.wells].every(k=>dist2(k,p)>sq(k.radius+1.93)))map.cache=p;
    }
  }
  return map;
}
function contain(map,p,margin) {
  const d = len(p.x,p.z), boundary = coast(map,Math.atan2(p.z,p.x))-margin;
  if (d>boundary) { p.x*=boundary/d; p.z*=boundary/d; }
  for(const r of map.rocks) {
    const dx = p.x-r.x, dz = p.z-r.z, m = margin+r.radius;
    if(dx*dx+dz*dz>=m*m) continue;
    const v=unit(dx,dz);
    p.x=r.x+v.x*m; p.z=r.z+v.z*m;
  }
  p.x=snap(p.x); p.z=snap(p.z);
  return p;
}
export function relics(seed,owned=[]) {
  const rng = random(seed ^ 0x72f84);
  const pool = SIGILS.map((_,i)=>i).filter(i=>!owned.includes(i));
  const choice = [];
  while(pool.length && choice.length<3) choice.push(pool.splice(Math.floor(rng()*pool.length),1)[0]);
  return choice;
}

export const INPUT = { primary:1, first:2, second:4, third:8, fourth:16, dodge:32 };
const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
// Five characters per input change. No JSON arrays of unbounded duration.
// All state is re-derived on the server from the seed and these inputs.
export function record(t,move,aim,keys) {
  return ABC[t>>6]+ABC[t&63]+ABC[move]+ABC[aim]+ABC[keys];
}
export function replay(spec,log) {
  if (typeof log!=='string'||!log.length||log.length%5||log.length>LIMIT*5||
      /[^0-9A-Za-z_-]/.test(log)) return false;
  const sim = create(spec);
  let previous = -1, m=0,a=0,k=0;
  for(let i=0;i<log.length;i+=5) {
    const tick = ABC.indexOf(log[i])*64+ABC.indexOf(log[i+1]);
    if(tick<=previous||tick>=LIMIT) return false;
    while(sim.tick<tick && !sim.end) step(sim,m,a,k);
    if(sim.end) return false;
    previous=tick;
    m=ABC.indexOf(log[i+2]); a=ABC.indexOf(log[i+3]); k=ABC.indexOf(log[i+4]);
    if (m>32||a>32) return false;
  }
  while(!sim.end) step(sim,m,a,k);
  return sim.end==='won' && {ticks:sim.tick, kills:sim.kills, hp:sim.hero.hp};
}

export function create(spec) {
  const map=makeMap(spec), rng=random(spec.seed ^ 0x3cca1);
  const has=i=>spec.relics.includes(i);
  const hp=135+(has(1)?32:0);
  const hero={ x:0,z:2.2, radius:.43,hp,max:hp,focus:70,ward:has(7)?35:0,
    face:{x:0,z:-1}, stride:0, move:false, dodge:0, cd:[0,0,0,0], attack:0, combo:0,
    action:null, cast:0, invincible:0, dash:0, dashDir:null, haste:has(2)?.84:1,
    speed:has(3)?6.55:5.85, slow:0, hurt:0, flash:0, lock:0 };
  const sim={spec,map,hero,rng,has,tick:0,end:'',nextId:1,events:[],shots:[],zones:[],
    foes:[], pick:[], kills:0,phase:0, count:spec.raid ? 1 : spec.round>=3 ? 3 : 2,
    wait:0, total:0, elapsed:0};
  spawn(sim);
  return sim;
}
function event(sim,type,p,extra={}) {
  sim.events.push({type,x:p.x,z:p.z,...extra});
}
function spawn(sim) {
  const {spec, rng, map} = sim;
  sim.phase++;
  const commander=sim.phase===sim.count;
  const n=spec.raid ? 1 : commander ? 1+Math.floor((spec.round+1)/2) : 3+Math.floor(rng()*2)+Math.floor(spec.round/2);
  const base = rng()*TAU;
  const scaling=1+Math.min(5,spec.set-1)*.08+(spec.round-1)*.14;
  for(let j=0;j<n;j++) {
    const boss=commander&&j===0;
    const kind=boss?6+spec.boss:Math.floor(rng()*6);
    const d=rot({x:0,z:-1},base+j*TAU/n+rng()*.5);
    const pos=offset(sim.hero,d,boss?7.3:6.5+rng()*3.2);
    contain(map,pos,1.3);
    if(dist2(pos,sim.hero)<16) Object.assign(pos,contain(map,offset(sim.hero,dir(sim.hero,{x:0,z:0}),6),1.3));
    const aspect=boss ? (spec.round>=4 ? 1+Math.floor(rng()*5) : 0) :
      rng() < .19+spec.round*.05 ? 1+Math.floor(rng()*5) : 0;
    const hp=Math.round((boss?(spec.raid?210:345)+spec.boss*4:[56,58,94,72,56,58][kind])*
      scaling*(aspect===2?1.35:1)*(.93+rng()*.14));
    const foe={...pos,id:sim.nextId++,kind,boss,aspect,hp,max:hp,radius:boss?.88:kind===2?.61:.46,
      face:dir(pos,sim.hero), stride:0,move:false, speed:(boss?2.3:[3.55,2.25,2.05,3.25,2.18,2.35][kind])*
        (aspect===1?1.34:1)*(.9+rng()*.2),variation:rng(), attacking:null, action:null,
      cd:22+Math.floor(rng()*32), turn:0, stagger:0, slow:0, root:0, dot:0, burn:0, flash:0,
      phase:1,appear:22, shove:0, attack:0, dash:0, hurt:0};
    sim.foes.push(foe);
    event(sim,'spawn',foe,{boss});
  }
  sim.total+=n;
  event(sim,'reinforcements',sim.hero,{boss:commander});
}

function closest(sim,p,range,skip) {
  let best=null, d=range*range;
  for(const f of sim.foes) {
    if(f.hp<=0 || skip?.has(f.id)) continue;
    const r=dist2(p,f);
    if(r<d) {best=f; d=r;}
  }
  return best;
}
function heal(sim,n) {
  const p=sim.hero, before=p.hp;
  p.hp=Math.min(p.max,p.hp+n);
  if (p.hp>before) event(sim,'heal',p,{value:p.hp-before});
}
function hurt(sim,f,power,effect,source=sim.hero,dot=false) {
  if(f.hp<=0) return;
  const p=sim.hero;
  const crit=!dot && sim.rng() < (sim.has(6)?.22:.08);
  const amount=Math.max(1,Math.round(power*(sim.has(0)?1.18:1)*(crit?2:1)));
  f.hp=Math.max(0,f.hp-amount);
  f.flash=dot?1:4;
  if(!dot){
    f.hurt=5;
    p.focus=Math.min(100,p.focus+2);
    if(effect==='burn'||effect==='venom'||effect==='bleed') {
      f.dot=effect==='venom'?96:60; f.burn=effect==='burn'?4:3; f.ailment=effect;
    }
    if(effect==='chill') f.slow=75;
    if(effect==='freeze'||effect==='shock') {
      f.stagger=Math.max(f.stagger,f.boss?2:effect==='freeze'?37:19);
      if (!f.boss) { f.attacking=null; f.cd=Math.max(10,f.cd); }
    }
    if(effect==='root') f.root=f.boss?18:50;
    if(effect==='sap') heal(sim,2);
    if(effect==='push'||effect==='pull'){
      const d=dir(source,f), delta=(effect==='pull'?-.65:1.05)*(f.boss?.32:1);
      Object.assign(f,contain(sim.map,offset(f,d,delta),f.radius));
    }
  }
  event(sim,'hit',f,{value:amount,crit,dot,id:f.id,effect});
  if(f.hp>0) return;
  sim.kills++;
  event(sim,'fall',f,{boss:f.boss,id:f.id,kind:f.kind});
  if(f.aspect===3) warn(sim,f,'burst',2.45,26,11);
  if(sim.has(4)) heal(sim,5);
  sim.pick.push({id:sim.nextId++,x:f.x,z:f.z,health:sim.kills%3===0,age:0});
}
function wound(sim,power,f) {
  const p=sim.hero;
  if(p.invincible>0||p.hp<=0) return;
  const blocked=Math.min(p.ward,power), damage=power-blocked;
  p.ward-=blocked;
  p.hp=Math.max(0,p.hp-damage);
  p.invincible=9; p.hurt=6; p.flash=5;
  if(f?.aspect===4) p.slow=45;
  if(f?.aspect===5) f.hp=Math.min(f.max,f.hp+Math.floor(damage/2));
  event(sim,'wound',p,{value:damage,blocked});
}
function radial(sim,p,r,damage,effect) {
  for (const f of sim.foes) if(dist2(p,f)<=sq(r+f.radius)) hurt(sim,f,damage,effect,p);
}
function line(sim,p,d,range,width,damage,effect) {
  for(const f of sim.foes) {
    const x=f.x-p.x, z=f.z-p.z, along=x*d.x+z*d.z;
    if(along>=-f.radius && along<range+f.radius && Math.abs(d.z*x-d.x*z)<width+f.radius)
      hurt(sim,f,damage,effect,p);
  }
}
function projectile(sim,p,d,skill,hostile=null) {
  const speed=hostile?7.1:skill.kind==='swarm'?13:18;
  sim.shots.push({...offset(p,d,.35), id:sim.nextId++, d, speed, skill,
    left:skill.reach, hostile, struck:new Set()});
}
function zone(sim,p,skill,delay=0,d=null) {
  const count=skill.count;
  const interval=({orbit:14,storm:8,swarm:3,renew:14,field:15,vortex:10,beam:3,nova:7,wave:5})[skill.kind] || 9;
  sim.zones.push({x:p.x,z:p.z,id:sim.nextId++, skill, count, d, age:-delay, interval, next:0});
}

function useSkill(sim,index,d,focus) {
  const {spec,hero:p}=sim;
  const skill=FRUITS[spec.fruit].skills[index];
  const {kind,cost,cd,power,reach,count,effect} = skill;
  if(p.cd[index]||p.focus<cost||spec.mastery<GATES[index]) return false;
  const target=contain(sim.map,offset(p,d,Math.min(focus?Math.sqrt(dist2(p,focus)):5.2,8)),.6);
  p.face=d;
  p.focus=Math.min(100,p.focus-cost+(index===0?5:0));
  p.cd[index]=Math.round(cd*p.haste);
  p.attack=8+index*2;
  p.lock=index===3?10:index===0?5:7;
  p.combo=0;
  p.cast=index+1;
  p.action=kind;
  event(sim,'cast',p,{index,kind,d,reach,target});
  switch(kind) {
    case 'bolt': case 'fan': case 'lance':
      for(let i=0;i<count;i++) projectile(sim,p,rot(d,(i-(count-1)/2)*(count>8?.145:count===2?.08:.18)),skill);
      break;
    case 'arc':
      for(const f of sim.foes) if(dist2(p,f)<sq(reach+f.radius)) {
        const to=dir(p,f);
        if(to.x*d.x+to.z*d.z>-.15) hurt(sim,f,power,effect);
      }
      break;
    case 'chain': {
      const seen=new Set();
      let start=p;
      for(let i=0;i<count;i++){
        const f=closest(sim,start,i?5.2:reach,seen);
        if(!f) break;
        event(sim,'arc',start,{to:{x:f.x,z:f.z}});
        hurt(sim,f,power,effect,start);
        start=f;seen.add(f.id);
      }
      break;
    }
    case 'rush': {
      const end=contain(sim.map,offset(p,d,reach),p.radius);
      line(sim,p,d,Math.sqrt(dist2(p,end)),count>1?2.4:1.55,power,effect);
      p.dash=8;p.dashDir=d;p.dashSpeed=reach/8;p.invincible=15;
      if(count>1) zone(sim,end,{...skill,kind:'nova',power:power*.28,reach:3.5,count:count-1},8);
      break;
    }
    case 'blink':
      radial(sim,p,2.9,power,effect);
      Object.assign(p,contain(sim.map,offset(p,d,reach),p.radius));
      radial(sim,p,3.2,power*count,effect);
      p.invincible=35;p.ward+=10;
      if(effect==='mend') heal(sim,12);
      event(sim,'blink',p);
      break;
    case 'guard':
      p.ward=Math.min(100,p.ward+Math.round(power*.7));p.invincible=12;
      if(effect==='mend') heal(sim,20);
      radial(sim,p,reach,power*.7,effect);
      if(count>1) zone(sim,p,{...skill,kind:'orbit',power:power*.23,count:count+2,reach:reach*.83},5);
      break;
    case 'renew': case 'orbit':
      p.ward=Math.min(100,p.ward+(kind==='orbit'?27:12));
      if(kind==='renew') heal(sim,power);
      zone(sim,p,skill);break;
    case 'beam': case 'wave': case 'nova': case 'swarm':
      zone(sim,p,skill,0,d); break;
    case 'rift':
      for(let k=1;k<=count;k++) {
        const t=offset(p,d,k*reach/count);
        zone(sim,t,{...skill,kind:'meteor',count:1,reach:1.7},3*k);
        event(sim,'rift',t,{delay:k*3});
      }
      break;
    case 'meteor':
      for(let k=0;k<count;k++){
        const t=k?offset(target,directions[sim.rng()*32|0],sim.rng()*reach*.7):target;
        zone(sim,t,{...skill,count:1},12+k*5);
        event(sim,'meteor',t,{delay:12+k*5,radius:reach});
      }
      break;
    default:
      zone(sim,target,skill,3,d);
  }
  return true;
}

function animateZones(sim) {
  const p=sim.hero;
  for(const z of sim.zones) {
    if(z.hostile) {
      if(--z.timer<=0){
        if(dist2(z,p)<sq(z.radius+p.radius)) wound(sim,z.power,z.source);
        event(sim,'blast',z,{radius:z.radius,enemy:true});
        z.count=0;
      }
      continue;
    }
    const {kind,reach,power,effect}=z.skill;
    if(['renew','orbit','swarm'].includes(kind)) {z.x=p.x;z.z=p.z;}
    if(z.age++<z.next) continue;
    z.next+=z.interval;
    z.count--;
    if(kind==='swarm') {
      const f=closest(sim,z,reach);
      projectile(sim,z,f?dir(z,f):z.d,z.skill);
    } else if(kind==='beam'||kind==='wave') {
      line(sim,z,z.d,reach,kind==='beam'?.8:1.85,power,effect);
      event(sim,kind,z,{d:z.d,reach});
    } else if(kind==='storm'){
      const f=closest(sim,z,reach+1.5);
      const at=f?{x:f.x,z:f.z}:offset(z,directions[sim.rng()*32|0],reach*sim.rng());
      event(sim,'lightning',at,{radius:2.4});
      radial(sim,at,2.4,power,effect);
    } else {
      if(kind==='vortex') for(const f of sim.foes) if(dist2(z,f)<sq(reach+1.25)) {
        Object.assign(f,contain(sim.map,offset(f,dir(f,z),Math.min(.7,Math.sqrt(dist2(f,z)))),f.radius));
      }
      radial(sim,z,reach,power,effect);
      event(sim,kind==='meteor'?'impact':'pulse',z,{radius:reach,kind});
      if(kind==='renew') heal(sim,4);
    }
  }
  sim.zones=sim.zones.filter(z=>z.count>0);
}
function animateShots(sim) {
  for(const shot of sim.shots){
    const {skill,hostile}=shot;
    if(skill.kind==='swarm'){
      const f=closest(sim,shot,12);
      if(f) shot.d=dir(shot,f);
    }
    const travel=shot.speed/HZ;
    shot.left-=travel;
    Object.assign(shot,offset(shot,shot.d,travel));
    if(hostile){
      if(dist2(shot,sim.hero)<.52) {
        wound(sim,skill.power,hostile);shot.left=0;
      }
    } else for (const f of sim.foes) {
      if(f.hp<=0||shot.struck.has(f.id)||dist2(shot,f)>sq(.39+f.radius)) continue;
      shot.struck.add(f.id);
      hurt(sim,f,skill.power,skill.effect);
      if(skill.kind==='bolt') for(const other of sim.foes) {
        if(other!==f && dist2(other,f)<2.7) hurt(sim,other,skill.power*.46,skill.effect);
      }
      if(skill.kind!=='lance'){shot.left=0;break;}
    }
  }
  sim.shots=sim.shots.filter(b=>b.left>0);
}
function advance(p,map,d,speed) {
  const oldX=p.x,oldZ=p.z;
  Object.assign(p,contain(map,offset(p,d,speed),p.radius));
  const delta=len(p.x-oldX,p.z-oldZ);
  p.move=delta>.001;
  p.stride+=delta;
}
function player(sim,move,aim,keys) {
  const p=sim.hero;
  for(const field of ['attack','invincible','hurt','flash','lock','dodge','slow']) if(p[field]) p[field]--;
  p.focus=Math.min(100,p.focus+(sim.has(5)?10:6)/HZ);
  for(let i=0;i<4;i++) if(p.cd[i]) p.cd[i]--;
  if(p.dash){
    advance(p,sim.map,p.dashDir,p.dashSpeed);
    p.dash--; return;
  }
  const walk=direction(move), nearest=closest(sim,p,24);
  let d=direction(aim)||(nearest?dir(p,nearest):walk||p.face);
  if((keys&INPUT.dodge)&&!p.dodge){
    p.dash=8; p.dashDir=walk||d; p.dashSpeed=.48;
    p.dodge=sim.has(3)?30:41; p.invincible=14; p.attack=0;p.lock=0;
    p.face=p.dashDir; event(sim,'dodge',p,{d:p.dashDir}); return;
  }
  p.move=false;
  if(walk) {
    advance(p,sim.map,walk,p.speed/HZ*(p.slow?.59:1)*(p.lock?.72:1));
    if(!p.attack) p.face=walk;
  }
  if(p.lock) return;
  for(let j=3;j>=0;j--) if((keys & (2<<j)) && useSkill(sim,j,d,nearest)) return;
  if((keys&INPUT.primary) && !p.attack){
    p.combo=(p.combo+1)%3;p.cast=0;p.action='swing';
    p.attack=p.combo?11:15; p.lock=4; p.face=d;
    const r=p.combo?2.85:3.4;
    for (const f of sim.foes) if(dist2(p,f)<sq(r+f.radius)){
      const u=dir(p,f);
      if(!p.combo||d.x*u.x+d.z*u.z>-.08) {
        hurt(sim,f,p.combo?17:30,p.combo?'':'push');
        p.focus=Math.min(100,p.focus+4);
      }
    }
    event(sim,'swing',p,{d,radius:r,combo:p.combo});
  }
}

// Warnings are part of gameplay state. Hiding particles, reducing motion,
// or running on a slower display never shortens the dodge window.
function warn(sim,p,type,radius,duration,power) {
  sim.zones.push({id:sim.nextId++, x:p.x,z:p.z,hostile:true, type,radius, timer:duration,
    duration,power,source:p,count:1});
}
const PATTERNS = [
  ['cleave','barrage','slam'], ['cannon','charge','volley'], ['charge','fang','hail'],
  ['cross','charge','cleave'], ['barrage','flame','slam'], ['hail','cross','volley'],
  ['charge','drain','slam'], ['cross','cannon','quake']
];
function telegraph(sim,f,d,kind) {
  const boss=f.boss;
  const t=kind==='charge'?29:kind==='quake'?42:kind==='slam'?32:boss?27:21;
  const reach=({charge:7.6,cleave:4.1,fang:4.2,cannon:12,slam:4.4,cross:9,drain:4.7,
    quake:5.3,flame:6,volley:10,barrage:10,hail:10,heal:5})[kind] || 2.15;
  const shape=kind==='charge'||kind==='cannon'?'lane':kind==='cross'?'cross':
    ['slam','quake','heal','drain'].includes(kind)?'circle':
      kind==='barrage'||kind==='hail'?'rain':kind==='volley'?'shot':'cone';
  const target={x:sim.hero.x,z:sim.hero.z};
  f.attacking={kind,shape,d,reach:boss?reach:kind==='charge'?5.8:reach,
    width:boss?1.18:.8, t, duration:t, target,
    power:boss?(f.phase===1?17:21):f.kind===2||f.kind===3?12:8};
  f.face=d; f.move=false;
  if(shape==='rain'){
    const spots=kind==='hail'?6:4;
    for(let i=0;i<spots;i++){
      const at=i?offset(target,directions[sim.rng()*32|0],1.5+sim.rng()*3):target;
      warn(sim,at,kind,kind==='hail'?1.32:1.7,t+4*i,14);
    }
  }
  event(sim,'windup',f,{kind,boss});
}
function strike(sim,f) {
  const p=sim.hero;
  const {kind,shape,d,reach,width,power}=f.attacking;
  const x=p.x-f.x,z=p.z-f.z,r=len(x,z),long=x*d.x+z*d.z,side=x*d.z-z*d.x;
  let hit=false;
  if(kind==='heal') {
    for(const ally of sim.foes) if(ally!==f && ally.hp>0 && dist2(ally,f)<sq(reach))
      ally.hp=Math.min(ally.max,ally.hp+10);
  } else if(kind==='volley'){
    const n=f.boss?7:f.kind===5?3:1;
    for(let i=0;i<n;i++)
      projectile(sim,f,rot(d,(i-(n-1)/2)*.24),{reach:14,power,kind:'enemy'},f);
  } else if(shape==='lane'){
    hit=long>=-.3&&long<reach+p.radius&&Math.abs(side)<width+p.radius;
    if(kind==='charge') {f.dash=8;f.dashDir=d;f.dashSpeed=reach/8;}
  } else if(shape==='cross') {
    hit=(Math.abs(side)<width+p.radius&&Math.abs(long)<reach)||
      (Math.abs(long)<width+p.radius&&Math.abs(side)<reach);
  } else if(shape==='circle'){
    hit=r<=reach+p.radius;
    if(kind==='quake') for(let i=0;i<8;i++) warn(sim,offset(f,directions[i*4],5.7),'quake',1.53,20,14);
  } else if(shape==='cone') hit=r<reach+p.radius&&long>r*.36;
  if(hit) {
    wound(sim,power,f);
    if(kind==='drain') f.hp=Math.min(f.max,f.hp+12);
    if(kind==='fang') p.slow=41;
  }
  f.action=kind;f.attack=12;
  event(sim,'strike',f,{...f.attacking,boss:f.boss});
  f.attacking=null;
  f.cd=f.boss?(f.phase===1?37:23):40+Math.floor(sim.rng()*20);
}
function enemy(sim,f) {
  const p=sim.hero;
  f.move=false;
  if(f.appear) {f.appear--;return;}
  if(f.dot) {
    if(--f.dot%15===0) hurt(sim,f,f.burn,f.ailment,p,true);
    if(f.hp<=0) return;
  }
  for(const k of ['flash','root','slow','hurt','attack']) if(f[k]) f[k]--;
  if(f.stagger) {f.stagger--;return;}
  if(f.dash){advance(f,sim.map,f.dashDir,f.dashSpeed);f.dash--;return;}
  if(f.attacking){
    if(--f.attacking.t<=0) strike(sim,f);
    return;
  }
  if(f.boss && f.phase===1 && f.hp<=f.max/2) {
    f.phase=2;f.cd=8;f.speed*=1.28;
    event(sim,'fury',f,{id:f.id});
  }
  if(f.cd) f.cd--;
  let d=dir(f,p);
  const r=Math.sqrt(dist2(p,f));
  const kind=f.boss?PATTERNS[f.kind-6][f.turn%3]:
    ['bite','volley','cleave','charge',f.turn%2?'heal':'volley','volley'][f.kind];
  const ranged=['volley','cannon','barrage','hail','cross','heal'].includes(kind);
  const target=ranged?8.3:kind==='charge'||kind==='flame'?5.7:kind==='bite'?1.63:3.45;
  if(!f.cd && r<target+.4) {
    telegraph(sim,f,d,kind); f.turn++; return;
  }
  if(f.root||f.attack>6) return;
  f.face=d;
  let factor=1;
  if(ranged&&r<4.3) {d=rot(d,Math.PI);factor=.6;}
  else if(r<(ranged?6.3:1.55)){
    if(!ranged && r<1.4) return;
    d=rot(d,(f.id%2?1:-1)*1.43);factor=.48;
  }
  // Steer around the tangent of nearby obstacles. Alternate the pursuit
  // side by id to keep packs from stacking on one another.
  for(const rock of sim.map.rocks){
    const dx=rock.x-f.x,dz=rock.z-f.z, forward=dx*d.x+dz*d.z, cross=dx*d.z-dz*d.x;
    const width=rock.radius+f.radius+.16;
    if(forward>0 && forward<width+.58 && Math.abs(cross)<width && r>width)
      d=rot(d,(Math.abs(cross)<.001?f.id%2?1:-1:Math.sign(cross))*1.24);
  }
  advance(f,sim.map,d,f.speed*factor/HZ*(f.slow?.48:1));
}
function collect(sim) {
  const p=sim.hero;
  const box=sim.map.cache;
  if(box&&!box.used&&dist2(box,p)<1.69) {
    box.used=true;p.focus=100;p.cd.fill(0);p.dodge=0;
    event(sim,'cache',box);
  }
  for(const b of sim.pick){
    b.age++;
    if(b.age<8) continue;
    if(dist2(b,p)<23||b.age>65) Object.assign(b,offset(b,dir(b,p),.34));
    if(dist2(b,p)<.72) {
      b.gone=true;
      if(b.health) heal(sim,13);
      else p.focus=Math.min(100,p.focus+12);
      event(sim,'pick',p,{health:b.health});
    }
  }
  sim.pick=sim.pick.filter(b=>!b.gone);
  for (const well of sim.map.wells) if(!well.used&&p.hp<p.max*.78&&dist2(well,p)<1.25) {
    well.used=true;heal(sim,34);event(sim,'well',well);
  }
}
export function step(sim,move=0,aim=0,keys=0) {
  if(sim.end) return;
  sim.events.length=0;
  sim.tick++;
  player(sim,move,aim,keys);
  animateZones(sim);
  animateShots(sim);
  for(const f of sim.foes) if(f.hp>0) enemy(sim,f);
  sim.foes=sim.foes.filter(f=>f.hp>0);
  for(let i=0;i<sim.foes.length;i++) {
    const f=sim.foes[i];
    for(let j=i+1;j<sim.foes.length;j++) {
      const other=sim.foes[j], separation=(f.radius+other.radius)*.94;
      const distance=Math.sqrt(dist2(f,other));
      if(distance>=separation) continue;
      const d=dir(f,other), push=(separation-distance)*.45;
      if(!f.attacking) Object.assign(f,contain(sim.map,offset(f,d,-push),f.radius));
      if(!other.attacking) Object.assign(other,contain(sim.map,offset(other,d,push),other.radius));
    }
  }
  collect(sim);
  if(sim.hero.hp<=0) sim.end='down';
  else if(!sim.foes.length) {
    if(sim.phase===sim.count) sim.end='won';
    else if(++sim.wait>=39) { sim.wait=0;spawn(sim); }
  }
  if(!sim.end && sim.tick>=LIMIT) sim.end='storm';
}
