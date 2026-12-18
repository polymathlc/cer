/* Poly Fruits • independent block models, fruit badges and battle effects.
   The stage and all joint pivots use a fixed 1000 × 460 coordinate system. */
(function (root) {
  'use strict';
  const heroes = ['Kaito','Mira','Ren','Zia'];
  const bosses = ['Reef Raider','Admiral Brass','Frost Fang','Jade Ronin','Ember Queen','Storm Warden','Abyss Knight','Crownbreaker'];
  const colors = [
    '#ffb718','#28bfff','#60cf3a','#ff542e','#ef93ff','#64e5cc',
    '#ff6589','#ff9c1c','#b990ff','#758dff','#8ceaff','#ffcc77',
    '#ea6545','#01dafa','#f35ba7','#6272ff','#49f4a6','#9f5bef',
    '#32e1c1','#367fe8','#ff8028','#ffdf47','#a4ef3b','#ca57ff','#fa72a4','#03e4c1'
  ];
  const pi = Math.PI, tau = 2*pi, {sin,cos} = Math;
  // Rarity, lowest to highest. Indices are the server's and never move.
  // Dragon (25) is Legendary, below the three Mythicals (22 to 24).
  const rarities = [
    {key:'common',    name:'Common',    color:'#c9d6e3', stars:1},
    {key:'rare',      name:'Rare',      color:'#45b8ff', stars:2},
    {key:'epic',      name:'Epic',      color:'#b57bff', stars:3},
    {key:'legendary', name:'Legendary', color:'#ffc23a', stars:4},
    {key:'mythical',  name:'Mythical',  color:'#ff3d77', stars:5}
  ];
  const mythicals = [22,23,24];
  function rank(i) {
    return mythicals.includes(i) ? 4 : i>=18 ? 3 : Math.max(0,Math.min(2,Math.floor(i/6)));
  }
  const rarity = i => rarities[rank(i)];
  // Display order for every list: by rarity, then by index. Dragon sits
  // with the Legendaries, before the Mythicals.
  const order = Array.from({length:colors.length},(_,i)=>i).sort((a,b)=>rank(a)-rank(b)||a-b);
  const ink='#10152d', gold='#ffcc55', ivory='#fffae4';
  const shades = new Map();
  function tint(hex,n) {
    const key = hex + n;
    if (!shades.has(key)) {
      const s = parseInt(hex.slice(1),16);
      shades.set(key, 'rgb(' + [16,8,0].map(offset => {
        const c = (s>>offset)&255;
        return Math.round(c+(n>0?255-c:c)*n);
      }).join(',') + ')');
    }
    return shades.get(key);
  }
  // These emblems are repeated on the projectile and impact.
  const glyphs = [
    'M4 -17L-12 2H-2L-6 17L13 -4H3Z',
    'M0 -16Q-21 6 -5 13Q6 18 11 7Q14 0 0 -16M-6 3Q-5 9 1 9',
    'M0 -15L4 -4L14 -8L9 7L0 14L-10 7L-14 -8L-4 -4ZM0 0V9',
    'M2 -16Q2 -6 10 -3Q20 14 0 15Q-18 13 -12 -3L-7 2ZM0 3L-4 10L1 13L4 9Z',
    'M0 -16L12 -4L9 8L0 15L-10 6L-12 -4ZM0 -13L-4 -4L0 13L4 -4Z',
    'M-15 -6H6Q12 -15 15 -7Q16 -2 10 -1H-11ZM-15 3H5Q15 5 8 13Q3 17 1 10H-5L1 7H-12Z',
    'M-3 14V4L-12 0L-14 -10L-8 -11L-7 -4L-3 -3V-14H3V3L9 0L8 -8L14 -9L14 3L3 8V14Z',
    'M-11 -4Q-6 -19 7 -11Q13 -6 10 6Q8 15 -6 14Q-14 10 -11 -4M-6 -5L-5 5L2 8',
    'M0 -3Q-21 -25 -13 1L-8 4Q-16 14 -5 13L0 5L5 13Q16 14 8 4L13 1Q21 -25 0 -3',
    'M-14 -5H-8L0 -14V14L-8 6H-14ZM5 -7Q13 0 5 7M10 -13Q22 0 10 13',
    'M0 -16V16M-14 -8L14 8M14 -8L-14 8M-5 -12L0 -7L5 -12M-5 12L0 7L5 12',
    'M-16 9L-5 -8L1 0L7 -13L17 9ZM5 -2L1 6L10 6Z',
    'M-13 -13H6L13 -7L5 0H-3V15H-8V0H-13Z',
    'M-15 7L-13 -2L-4 -10L-6 -3L13 -16L6 -5L15 -7L0 12L-10 13ZM-6 0L-11 6L-6 9L-1 4Z',
    'M0 13Q-17 8 -15 -8L-7 -4L0 -16L7 -4L15 -8Q17 8 0 13M0 8L-4 0L0 -7L4 0Z',
    'M-15 -8L-3 -14L-7 -5L15 -9L8 4L4 0L-3 15L-3 4L-12 7L-6 -2Z',
    'M0 -14L16 12H-16ZM0 -4L-6 7H6Z',
    'M16 -4Q10 -14 1 -9Q18 -8 11 9Q10 -1 4 -1Q10 14 -7 14Q0 11 -2 5Q-13 12 -15 -3Q-11 4 -6 0Q-14 -13 2 -15Z',
    'M-16 6L-12 -9L-7 -2L1 -14L0 4L10 -11L15 9L7 5L2 13L-3 5L-9 11Z',
    'M-10 -1Q-12 -15 0 -15Q12 -15 10 -1L15 7L12 13L6 5L2 14L-4 8L-12 14L-15 5ZM-6 -6L-4 -1L0 -3L4 -1L6 -6L0 -4Z',
    'M0 -14L4 -4L16 -12L12 2L5 5L0 16L-5 5L-12 2L-16 -12L-4 -4Z',
    'M0 -17L4 -5L16 -8L8 2L14 13L2 9L-6 17L-6 6L-17 3L-6 -3Z',
    'M-15 -14L-3 -9L0 -15L8 -7L15 -10L11 1L5 1L13 8L5 14L-11 10L-3 5L-10 0ZM-2 -6L1 -1L6 -3Z',
    'M15 3A15 15 0 1 1 0 -15Q-6 2 15 3ZM5 -15L8 -10L15 -9L10 -5L7 0L5 -6L1 -8Z',
    'M-13 -12H11L14 -6H-5L-6 -2Q16 -8 14 6Q13 18 -12 13L-14 6Q7 11 5 4L-12 5Z',
    'M-16 -13L-5 -8L2 -15L8 -6L16 -5L10 0L15 5L4 7L-1 16L-13 12L-6 6L-12 4L-6 -2ZM1 -3L5 -1L2 1Z'
  ];
  let sigils;
  // Project the four faces and lid of a rotating seed cube. The same model
  // supplies the inventory thumbnails and the full-size spinning collectible.
  const trim=['#743cea','#c9fffc','#f2ff64','#ffc542','#75e8ff','#fcffff',
    '#95fff6','#78f750','#ffaae6','#66ffe9','#e9feff','#fa7442',
    '#fbd376','#eefbff','#ffd265','#f5f876','#ffe1ff','#ff66ae',
    '#d9ff80','#5bfff6','#ffe174','#ff7541','#fefa72','#faacff','#fff9c0','#ffc14e'];
  const names=['Storm runner','Pearl diver','Thorn knight','Ash dancer','Geode sentinel','Wind falcon',
    'Coral shaman','Sun gardener','Lunar moth','Pulse pilot','Glacier wolf','Dune scorpion',
    'Anvil giant','Comet lancer','Lotus spirit','Storm herald','Crystal crane','Gravity mage',
    'Polar spirit','Deep kraken','Solar phoenix','Star breaker','Worldroot wyrm','Eclipse oracle',
    'Spring boxer','Dragon hybrid'];
  const badges=[];
  function icon(i) {
    if(!colors[i]) i=0;
    if(!badges[i]){
      const tile=document.createElement('canvas');
      tile.width=tile.height=196;
      const c=tile.getContext('2d');
      c.translate(98,112);c.scale(1.3,1.3);
      cube(c,i,.48);
      badges[i]='<img class="pf-cube" alt="" width="196" height="196" src="'+tile.toDataURL()+'">';
    }
    return badges[i];
  }
  // The same cube inside a rarity aura. The aura is CSS (transform and
  // opacity only, so phones keep it smooth) and stops for reduced motion.
  const auraCss = `
.pf-aura{--pf-r:#c9d6e3;position:relative;display:inline-grid;place-items:center;isolation:isolate;vertical-align:middle;line-height:0}
.pf-aura>.pf-cube{position:relative;z-index:2}
.pf-aura::before,.pf-aura::after{content:'';position:absolute;border-radius:50%;pointer-events:none;z-index:0}
.pf-aura::before{inset:4%;background:radial-gradient(circle,color-mix(in srgb,var(--pf-r) 70%,transparent) 0,color-mix(in srgb,var(--pf-r) 22%,transparent) 45%,transparent 70%);opacity:.5}
.pf-aura[data-rarity=rare]{--pf-r:#45b8ff}
.pf-aura[data-rarity=epic]{--pf-r:#b57bff}
.pf-aura[data-rarity=legendary]{--pf-r:#ffc23a}
.pf-aura[data-rarity=mythical]{--pf-r:#ff3d77}
.pf-aura[data-rarity=rare]::before{opacity:.72}
.pf-aura[data-rarity=epic]::before{inset:-4%;opacity:.85}
.pf-aura[data-rarity=legendary]::before{inset:-8%;opacity:1}
.pf-aura[data-rarity=mythical]::before{inset:-12%;opacity:1;background:radial-gradient(circle,#fff6 0,#ff3d77cc 22%,#a64dff88 46%,transparent 70%)}
.pf-aura[data-rarity=epic]::after{inset:-2%;background:radial-gradient(circle,transparent 56%,#d9b8ff 58%,transparent 62%,transparent 70%,#b57bff99 72%,transparent 76%)}
.pf-aura[data-rarity=legendary]::after{inset:-18%;z-index:1;background:repeating-conic-gradient(from 0deg,#ffe58a 0deg 5deg,transparent 7deg 30deg);
  -webkit-mask:radial-gradient(circle,transparent 30%,#000 44%,transparent 70%);mask:radial-gradient(circle,transparent 30%,#000 44%,transparent 70%);opacity:.8}
.pf-aura[data-rarity=mythical]::after{inset:-16%;z-index:1;background:conic-gradient(from 0deg,#ff3d77,#ffb13d,#fff27a,#3dffd0,#45b8ff,#a64dff,#ff3d77);
  -webkit-mask:radial-gradient(circle,transparent 52%,#000 56%,#000 63%,transparent 68%);mask:radial-gradient(circle,transparent 52%,#000 56%,#000 63%,transparent 68%)}
@media (prefers-reduced-motion:no-preference){
  .pf-aura[data-rarity=rare]::before{animation:pf-aura-breathe 3.2s ease-in-out infinite}
  .pf-aura[data-rarity=epic]::before,.pf-aura[data-rarity=epic]::after{animation:pf-aura-breathe 2.4s ease-in-out infinite}
  .pf-aura[data-rarity=legendary]::before{animation:pf-aura-breathe 2s ease-in-out infinite}
  .pf-aura[data-rarity=legendary]::after{animation:pf-aura-spin 9s linear infinite}
  .pf-aura[data-rarity=mythical]::before{animation:pf-aura-breathe 1.4s ease-in-out infinite}
  .pf-aura[data-rarity=mythical]::after{animation:pf-aura-spin 3.2s linear infinite}
}
@keyframes pf-aura-spin{to{transform:rotate(1turn)}}
@keyframes pf-aura-breathe{0%,100%{transform:scale(.9);opacity:.55}50%{transform:scale(1.08);opacity:1}}
`;
  function auraStyle() {
    if (typeof document==='undefined' || document.getElementById('pf-aura-css')) return;
    const style=document.createElement('style');
    style.id='pf-aura-css';style.textContent=auraCss;
    document.head.appendChild(style);
  }
  function badge(i) {
    if(!colors[i]) i=0;
    auraStyle();
    const r=rarity(i);
    return '<span class="pf-aura" data-rarity="'+r.key+'" title="'+r.name+'">'+icon(i)+'</span>';
  }
  function path(c,d,fill,stroke,width=1) {
    const shape=typeof d==='string'?new Path2D(d):d;
    if(fill){c.fillStyle=fill;c.fill(shape,'evenodd');}
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(shape);}
  }
  function gradient(c,x,y,X,Y,...colors) {
    const g=c.createLinearGradient(x,y,X,Y);
    colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));return g;
  }
  function cube(c,i,a) {
    if(!sigils)sigils=glyphs.map(d=>new Path2D(d));
    const f=colors[i],light=trim[i],low=tint(f,-.63),high=tint(f,.46);
    const d=.34,h=Math.sqrt(1-d*d), S=sin(a), C=cos(a);
    c.save(); c.lineJoin='round';c.lineCap='round';
    const face='M-32 -38H32L38 -32V32L32 38H-32L-38 32V-32Z';
    // Inner core shows through the cut corners as the light moves.
    const corners=[0,1,2,3].map(k=>[38*(cos(a+k*pi/2)+sin(a+k*pi/2)),38*d*(cos(a+k*pi/2)-sin(a+k*pi/2))]);
    const left=corners.reduce((x,y)=>x[0]<y[0]?x:y), right=corners.reduce((x,y)=>x[0]>y[0]?x:y);
    const front=corners.reduce((x,y)=>x[1]>y[1]?x:y), far=corners.reduce((x,y)=>x[1]<y[1]?x:y);
    poly(c,low,left[0]+1,left[1]-31,far[0],far[1]-35,right[0]-1,right[1]-31,
      right[0]-1,right[1]+31,front[0],front[1]+35,left[0]+1,left[1]+31);
    c.save();c.transform(C,-d*S,S,d*C,0,-37*h);
    path(c,face,gradient(c,0,-35,0,35,high,f),ink,3);
    for(let j=0;j<4;j++){
      c.rotate(pi/2);
      path(c,'M0 0L-16 -15L-12 -28L-2 -19L5 -32L14 -20Z',light,low,2);
    }
    c.restore();
    // Side normals determine visibility and diffuse shading.
    for(let n=0;n<4;n++) {
      const b=a+n*pi/2, cosB=cos(b),sinB=sin(b);
      if(cosB<=.0001)continue;
      c.save();c.transform(cosB,-d*sinB,0,h,38*sinB,38*d*cosB);
      path(c,face,gradient(c,0,-38,0,38,high,f,low),ink,2.7);
      path(c,'M-35 18L-35 -29L-29 -35H29L33 -31H-22L-30 -23Z',ivory);
      path(c,'M-34 26L-25 30H25L34 22V29L29 35H-28Z',low);
      for(let j=0;j<4;j++){
        c.rotate(pi/2);
        const curve='M-28 9C-40 -12 -16 -8 -14 -19C-11 -36 -35 -32 -29 -20Q-24 -14 -21 -22';
        path(c,curve,null,low,5.5);c.save();c.translate(0,-1.6);path(c,curve,null,high,2.7);c.restore();
      }
      c.save();c.scale(1.25,1.25);
      path(c,sigils[i],light,ink,3);
      path(c,sigils[i],light,ivory,.75);
      c.restore();
      c.globalAlpha=.38*(1-cosB)+.13*(sinB<0);
      path(c,face,'#101535');c.restore();
    }
    // Crown, leaf and spiral stalk swivel with the cap.
    c.save();c.translate(0,-36*h);c.scale(.78+.22*cos(a),1);
    const stalk='M0 2C-18 -11 -4 -34 16 -34C36 -34 35 -10 20 -13Q10 -14 17 -23';
    path(c,stalk,null,ink,10);path(c,stalk,null,'#8c512c',6);path(c,stalk,null,'#ffc969',2);
    path(c,'M0 -4Q-21 -36 -45 -24Q-30 6 0 -4',gradient(c,0,-25,-12,0,'#c4ff51','#279657'),ink,2.5);
    path(c,'M-4 -6L-32 -19L-13 -14',ivory);
    for(const s of [-1,1]) {
      c.save();c.scale(s,1);
      const crest=[
        'M24 9L40 -19L40 -3L56 -10L38 19L38 8Z',
        'M20 9Q38 -23 47 -4Q56 16 31 17Z',
        'M27 12L29 -8L40 -6L48 -22L48 7L36 18Z',
        'M26 9Q30 -7 46 -22Q40 -10 53 -6Q54 9 34 16Z',
        'M28 15L31 -5L45 -20L51 -3L42 18Z',
        'M27 11Q38 -9 58 -6L47 5L54 5L34 18Z'
      ][i%6];
      if([22,25].includes(i))path(c,'M22 10L42 -10L38 -26L48 -18L58 -35L54 -8L36 17Z',light,ink,2.5);
      else if(i===23)path(c,'M23 12Q38 -28 60 -19Q41 -10 47 8L37 19Z',ink,light,2.5);
      else if(i===24)path(c,'M24 12C57 -10 61 18 45 18Q30 14 43 8',null,light,6);
      else path(c,crest,gradient(c,0,-22,0,17,ivory,light,f),ink,2);
      c.restore();
    }
    c.restore();c.restore();
  }
  // Orthographic projection. Compose joints locally, rotate the whole rig
  // in yaw, then project. Draw only front-facing planes of each solid.
  function rig(ctx,x,y,scale,yaw,lean) {
    const C=cos(yaw), S=sin(yaw), r=cos(lean), s=sin(lean);
    ctx.save(); ctx.translate(x,y); ctx.scale(scale,scale);
    function joint(a,b,d,angle=0) {
      const ac=cos(angle), as=sin(angle);
      function vertex(u,v,w) {
        const X=a+u*ac-v*as, Y=b+u*as+v*ac, Z=w+d;
        const U=X*r-(Y+79)*s, V=(Y+79)*r+X*s-79;
        return [U*C+Z*S,V+(Z*C-U*S)*.17];
      }
      return (u,v,w,width,height,depth,color,trim=false) => {
        const points=[];
        for(let i=0;i<8;i++) points.push(vertex(u+(i&1?.5:-.5)*width,v+(i&2?.5:-.5)*height,w+(i&4?.5:-.5)*depth));
        function face(i,j,k,l,shade) {
          const [a,b,c,d]=[points[i],points[j],points[k],points[l]];
          if ((b[0]-a[0])*(c[1]-a[1]) < (b[1]-a[1])*(c[0]-a[0])) return;
          ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineTo(...c);ctx.lineTo(...d);ctx.closePath();
          ctx.fillStyle=shade?tint(color,shade):color;ctx.fill();
          ctx.lineJoin='round'; ctx.lineWidth=trim?.6:1.35;
          ctx.strokeStyle=trim?'#15122b33':'#0a12295c';ctx.stroke();
        }
        face(4,5,7,6,0);face(1,0,2,3,-.28);
        face(0,4,6,2,-.25);face(5,1,3,7,-.13);
        face(0,1,5,4,.24);face(6,7,3,2,-.45);
      };
    }
    return joint;
  }
  const styles = [
    // jacket, scarf, hair, face
    ['#028aa2','#ff5835','#182444','#f4ad70'],
    ['#d52c51','#fcb72a','#743527','#8e5338'],
    ['#5c3cb6','#53f2df','#c8e1ef','#dea976'],
    ['#f78f12','#2761c6','#34203d','#bd6842'],
    ['#af2338','#edab3d','#522939','#f0a166'],
    ['#233664','#ffc94b','#d5e4f9','#ac6740'],
    ['#1361af','#86f4ff','#e4fcff','#6696c4'],
    ['#126645','#8bf18a','#252c47','#d1a573'],
    ['#8e1941','#ff9600','#ff5017','#774333'],
    ['#45519b','#fbdf4b','#c0eef8','#91b1d4'],
    ['#401570','#da67fe','#39155c','#231b47'],
    ['#82204a','#ffbb41','#312143','#432342']
  ];
  function fighter(ctx,i,t,x,y,size,reverse,m,p,hit,defeat,win,f) {
    const [jacketColor,scarf,hair,skin]=styles[i], villain=i>=4;
    const coat=villain?jacketColor:tint(colors[f],-.22),accent=villain?scarf:trim[f];
    const wave=sin(t*3.3+i), cast=m===1||m===3, swing=m===0||m===2;
    const wind=sin(pi*Math.min(1,p/.32)), charge=sin(pi*p);
    const burst=sin(pi*Math.max(0,(p-.24)/.76));
    const jump=(m===3?59:m===2?29:12)*burst;
    const over=defeat?1:0;
    const yaw=.59+.025*wave - wind*.22 + (swing?.38:-.13)*burst;
    const lean=hit*-.33+.19*burst-.15*wind+.57*over;
    ctx.save();ctx.translate(x,y);ctx.scale(reverse?-1:1,1);
    ctx.fillStyle='#210e2d65'; ctx.beginPath();ctx.ellipse(0,3,69*size,12*size,0,0,tau);ctx.fill();
    const joint=rig(ctx,0,-jump+over*35+wind*9,size,yaw,lean);
    const bounce=wave*2+over*20, body=joint(0,bounce,0);
    const jacket=tint(coat,-.29), weapon=reverse?accent:'#79fff4';
    if(!villain) back(joint,f,t,p);
    // Split coat tails and trailing scarf.
    for(const side of [-1,1]){
      const tail=joint(20*side,-94+bounce,-14,.18*side+.13+.1*wave+burst*.41);
      tail(0,30,0,28,64,7,jacket);tail(0,60,0,29,6,8,accent);
    }
    const flap=joint(-10,-116+bounce,-19,-.22+wave*.17+burst*.35);
    flap(-32,4,0,77,14,6,accent);flap(-70,9,0,15,11,5,accent);
    for(const side of [1,-1]){
      const leg=joint(13*side,-61+bounce,0,-side*(.21+burst*.34+over*.48));
      leg(0,16,0,23,38,26,'#2a3253');leg(0,41,1,25,30,28,'#251d38');
      leg(0,32,1,26,6,29,accent);leg(0,52,6,26,15,37,'#432438');
      leg(0,59,6,27,5,38,ink);
    }
    function arm(side) {
      const near=side===-1;
      const angle=near ? .14+wave*.045+wind*1.38-(cast?1.92:1.3)*burst- (win?2.45:0) :
        -.42+wave*.08-(cast?1.62:.46)*charge+hit*.4;
      // The near shoulder swings towards the viewer as a blade sweeps across.
      const hand=joint(side*39,-108+bounce,near?9+burst*26:0, angle);
      hand(0,15,0,22,42,26,coat);
      hand(0,1,0,26,21,31,villain?accent:jacket);
      hand(0,5,0,28,6,33,gold); hand(0,34,0,23,17,26,'#342137');
      hand(0,42,0,25,6,28,gold);
      hand(0,53,2,21,17,23,skin);
      if(!villain && (!near || ['fists','claws'].includes(kits[f][2]))) {
        equipment(hand,f,wave);
      } else if(!near){
        hand(0,53,21,8,9,39,'#5e362a'); hand(0,53,35,27,10,6,gold);
        hand(0,53,65,11,8,58,'#cecbe7');hand(0,53,66,6,9,56,weapon);
        hand(0,53,97,6,5,10,ivory);
      }
    }
    arm(1);
    body(0,-84,0,59,63,33,coat);
    body(0,-87,17,18,49,2,ivory,true);
    for(const side of [-1,1]){
      body(side*12,-95,18,6,31,3,accent,true);
      for(let k=0;k<3;k++) body(side*20,-100+k*9,18,4,4,3,gold,true);
    }
    body(0,-64,1,62,13,36,'#4b2538');body(0,-64,20,17,12,5,gold);
    body(0,-64,23,9,6,1,ink,true);
    body(0,-114,2,64,16,40,accent);body(-17,-112,23,14,12,6,tint(accent,-.21));
    arm(-1);
    const head=joint(0,-141+bounce,-1,.028*wave+.16*wind+hit*.21+over*.4);
    head(0,0,0,56,49,48,skin);head(0,-14,-4,63,30,53,hair);
    head(-28,0,-2,7,32,43,hair);head(-30,7,11,7,13,12,skin);
    head(-32,13,19,6,7,5,gold);
    const masked=[6,9,10,11].includes(i);
    if(masked) head(0,4,23,55,20,5,ink);
    for(const side of [-1,1]){
      const eyes=masked?accent:ink, blink=sin(t*1.7+i)>.994;
      head(side*13,6,26,7,blink||defeat?2:10,2,eyes,true);
      if(!blink&&!defeat) head(side*13+1,3,27,2,3,1,ivory,true);
      head(side*11,-1,26,11,3,2,eyes,true); head(side*18,-3,26,7,3,2,eyes,true);
      if(!masked) head(side*19,13,25,8,2,1,tint(skin,-.11),true);
    }
    head(1,17,25,win||charge>.5?13:9,win||charge>.5?6:2,2,masked?accent:ink,true);
    if(win||charge>.5) head(1,15,26,11,2,2,ivory,true);
    head(-16,-12,23,23,15,9,hair);
    if(!villain) helm(head,f,t,charge);
    else if(i===0||i===2||i===4){
      head(0,-19,0,66,11,56,accent);
      for(let n=0;n<4;n++) head(21-n*14,-29,3,15,12+(n%3)*8,38,hair);
      head(-32,-17,-4,11,13,17,accent);
      if(i===4){ head(-11,6,28,18,15,4,ink);head(-19,0,28,16,5,4,ink); }
      if(i===2) head(0,17,24,57,15,9,coat);
    } else if(i===1||i===5||i===9){
      head(0,-22,1,81,6,60,ink);head(0,-34,-2,63,24,42,coat);
      head(0,-25,-1,65,7,45,gold);
      head(0,-31,27,17,16,5,gold);head(0,-31,30,9,8,3,accent);
      for(const side of [-1,1]) head(side*32,-30,19,17,16,9,coat);
      if(i===9) for(let k=0;k<4;k++) head(-25-k*4,-44-k*6,-8,9,10,10,accent);
    } else if(i===3 || i===7){
      for(let k=0;k<4;k++) head(0,-16-k*7,0,89-k*17,8,74-k*13,k%2?coat:accent);
      head(0,-46,0,14,9,15,gold);
      if(i===7) head(0,17,24,56,14,8,jacket);
    } else {
      head(0,-15,0,63,16,56,coat);
      head(0,-13,27,16,22,7,gold);head(0,-13,31,8,12,4,accent);
      for(const side of [-1,1]){
        for(let k=0;k<3;k++) head(side*(30+5*k),-22-11*k,0,17-k*3,15,16,k===2?ivory:accent);
        head(side*27,0,21,9,34,11,jacket);
      }
      if(i===8||i===11) for(let k=-1;k<2;k++) head(k*16,-37,4,10,k?20:35,14,k?gold:accent);
    }
    ctx.restore();ctx.restore();
  }
  function poly(ctx,color,...coords) {
    ctx.beginPath();ctx.moveTo(coords[0],coords[1]);
    for(let k=2;k<coords.length;k+=2)ctx.lineTo(coords[k],coords[k+1]);
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  function deck(ctx) {
    for(let i=0;i<8;i++){
      const x=i*149-17;
      ctx.beginPath();ctx.moveTo(x,299);ctx.quadraticCurveTo(x+75,341,x+149,299);
      ctx.lineWidth=6;ctx.strokeStyle='#653427';ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle='#ffcd77';ctx.stroke();
      ctx.fillStyle='#713f2b';ctx.fillRect(x-9,288,18,55);
      ctx.fillStyle='#bc6832';ctx.fillRect(x-9,288,9,55);
      ctx.fillStyle='#ffb862';ctx.fillRect(x-11,285,22,7);
      ctx.fillStyle='#472433';ctx.fillRect(x-10,308,20,5);
    }
    ctx.fillStyle='#452533';ctx.fillRect(0,329,1000,131);
    for(let i=-8;i<8;i++){
      const x=500+i*72, y=500+i*121;
      poly(ctx,i%2?'#b96237':'#d07a41',x,329,x+70,329,y+118,460,y,460);
      poly(ctx,'#ffb863',x,329,x+2,329,y+4,460,y,460);
      poly(ctx,'#71312865',x+9,329,x+24,329,y+13,460);
      poly(ctx,'#ffc166a1',y+48,460,y+65,460,x+33,334);
      for(let j=0;j<2;j++){
        const d=.34+.23*j, a=x+(y-x)*d+58;
        ctx.fillStyle='#743528';ctx.fillRect(a,329+131*d,8,3);
      }
    }
    ctx.fillStyle='#ffd580';ctx.fillRect(0,329,1000,4);
    ctx.fillStyle='#40183499';ctx.fillRect(0,447,1000,13);
    ctx.fillStyle='#ffc06a';ctx.fillRect(0,447,1000,3);
  }
  function ring(c,x,y,radius,ratio,color,width) {
    c.beginPath();c.ellipse(x,y,Math.max(0,radius),Math.max(0,radius*ratio),0,0,tau);
    c.lineWidth=width;c.strokeStyle=color;c.stroke();
  }
  function sigil(c,i,x,y,size,angle) {
    c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);
    c.fillStyle=ivory;c.strokeStyle=colors[i];c.lineWidth=2;
    c.stroke(sigils[i]);c.fill(sigils[i],'evenodd');c.restore();
  }
  // Back piece, helmet and weapon. Each silhouette has its own articulated
  // attachments and cadence. Local pivots inherit the sailor's yaw and lean.
  const kits=[
    ['arcs','fork','rod'],['pearls','bubble','trident'],['vines','antlers','thorn'],
    ['flames','flame','cleaver'],['crystals','geode','lance'],['wings','plumes','sabre'],
    ['fins','coral','trident'],['leaves','sprout','hammer'],['moth','antennae','wand'],
    ['speakers','phones','fork'],['crystals','wolf','claws'],['tail','turban','sabre'],
    ['engine','visor','hammer'],['jets','star','lance'],['petals','lotus','wand'],
    ['arcs','plumes','trident'],['wings','geode','lance'],['orbit','hood','fork'],
    ['ribbons','antlers','wand'],['tentacles','fins','trident'],['phoenix','flame','claws'],
    ['orbit','star','hammer'],['bat','horns','claws'],['eclipse','halo','wand'],
    ['springs','visor','fists'],['tail','dragon','claws']
  ];
  function back(joint,f,t,p) {
    const [kind]=kits[f], hue=colors[f], edge=trim[f], mid=tint(hue,-.32);
    for(const s of [-1,1]){
      const pulse=sin(t*(2+f%4*.4)+s*.35), lift=sin(pi*p);
      const part=(a,x,y,z=-24)=>joint(s*x,y,z,s*a);
      if(['wings','bat','moth','phoenix','fins','petals','leaves','ribbons'].includes(kind)){
        const count={wings:5,bat:5,moth:3,phoenix:7,fins:4,petals:6,leaves:3,ribbons:4}[kind];
        for(let k=count-1;k>=0;k--){
          const wing=part(.24+k*(1.96/count)+pulse*.16-.45*lift,19,-101,-27-3*k);
          const length=({phoenix:115,bat:112,moth:95,fins:61,leaves:63,petals:70,ribbons:107}[kind]||89)-k*5;
          const width=kind==='moth'?32:kind==='ribbons'?8:18;
          wing(s*length*.5,0,0,length,width,10,k%2?mid:hue);
          wing(s*length*.73,0,0,length*.53,width*.64,12,kind==='bat'?ink:edge);
          wing(s*length,0,0,14,width*.35,10,ivory);
          if(kind==='moth')wing(s*length*.76,0,8,16,16,5,ink);
          if(kind==='bat')wing(s*length*.88,14,0,6,32,9,edge);
        }
      } else if(['vines','tail','tentacles','springs'].includes(kind)){
        const tendrils=kind==='tentacles'?4:kind==='vines'?2:1;
        if(kind==='tail'&&s===1)continue;
        for(let n=0;n<tendrils;n++){
          let x=12,y=-76,z=-22;
          const length=kind==='tail'?15:9;
          for(let k=0;k<length;k++){
            const a=.92-n*.55-.15*k+sin(k*.61+t*3+n)*.49-lift*.4;
            const w=kind==='springs'?7:21-k*.94;
            const tip=part(a,x,y,z);
            tip(s*6,0,0,15,w,w,k%3?hue:mid);
            if(kind==='springs')tip(s*6,0,0,5,27,26,edge);
            else if(k%2===0)tip(s*7,-w*.53,3,6,w*.7,7,edge);
            x+=12*cos(a); y+=12*sin(a); z-=1;
          }
          part(.74,x,y,z)(0,0,0,kind==='tail'?27:15,10,11,edge);
        }
      } else if(['orbit','pearls','eclipse'].includes(kind)){
        const n=kind==='eclipse'?13:5;
        for(let k=0;k<n;k++){
          const a=k*pi/n+t*.55, r=kind==='orbit'?103:89;
          const sat=joint(s*cos(a)*r,-114+s*sin(a)*r,-44,a);
          sat(0,0,0,kind==='eclipse'?10:17,kind==='eclipse'?22:17,14,k%2?edge:hue);
          sat(0,0,8,7,7,4,ivory);
        }
      } else if(['speakers','engine','jets'].includes(kind)){
        const pack=part(.28+.2*pulse,47,-100);
        pack(0,0,0,31,92,26,ink);pack(0,-38,0,33,13,28,edge);
        for(let k=0;k<3;k++)pack(0,27-k*23,15,22,14,6,k===1?hue:mid);
        if(kind!=='speakers')pack(0,56,0,19,32+14*pulse+33*lift,17,hue);
      } else for(let k=0;k<4;k++){
        const ray=part(-1.19+k*.44+pulse*.12,23,-95);
        const len=(kind==='crystals'?64:79)+14*sin(k*3+t*3);
        ray(s*len*.57,0,0,len,kind==='arcs'?7:16,16,k%2?mid:hue);
        ray(s*len,0,0,21,8,12,edge);
        if(kind==='arcs')ray(s*len,-11,0,7,27,8,edge);
      }
    }
  }
  function helm(head,f,t,charge) {
    const kind=kits[f][1], col=colors[f], line=trim[f], dark=tint(col,-.53);
    head(0,-21,0,66,17,57,dark);head(0,-13,0,68,5,58,col);
    head(0,-17,30,12,13,4,line);
    if(kind==='visor'||kind==='phones'){
      head(0,4,25,58,17,9,ink);
      head(0,3,30,49,6,3,line);
    }
    if(kind==='turban'||kind==='hood'||kind==='bubble'){
      for(let k=0;k<4;k++)head(0,-19-k*6,0,78-k*9,8,68-k*8,k===1?line:col);
    }
    if(['flame','star','lotus','sprout','geode','fork'].includes(kind)){
      for(let j=-2;j<=2;j++){
        const n=2-Math.abs(j), y=-27-n*6-3*sin(t*4+j);
        head(12*j,y,0,11,15+n*10,20,j%2?line:col);
        head(12*j,y-9-n*5,0,6,8,12,ivory);
      }
    }
    for(const s of [-1,1]){
      head(s*32,-1,0,9,27,34,col);head(s*33,4,15,9,13,9,line);
      if(['dragon','horns','antlers','coral'].includes(kind)){
        for(let j=0;j<5;j++){
          head(s*(22+j*6),-25-j*9,-2-j*5,15-j*1.7,13,14,j===4?ivory:line);
          if(j===2&&kind!=='horns')head(s*31,-50,0,8,25,9,line);
        }
        if(kind==='dragon'||kind==='horns'){
          head(0,16,26,49,19,18,dark);head(0,11,35,35,7,4,col);
          head(s*15,19,35,6,15,5,ivory);head(s*14,5,26,15,5,3,line);
        }
      } else if(['plumes','wolf','fins','antennae','halo'].includes(kind)){
        for(let k=0;k<4;k++){
          const w=kind==='antennae'?5:19-k*3;
          head(s*(24+k*(kind==='wolf'?2:5)),-24-9*k,-k*7,w,16,w,k===3?line:col);
        }
        if(kind==='halo')head(s*17,-58+4*sin(t*2),0,40,6,18,line);
      } else if(kind==='phones'||kind==='visor'){
        head(s*38,0,1,13,31,35,dark);head(s*45,0,1,5,22,23,line);
      }
    }
  }
  function equipment(hand,f,wave) {
    const kind=kits[f][2],col=colors[f],line=trim[f],shade=tint(col,-.54);
    hand(0,48,2,30,25,31,shade);hand(0,45,3,32,8,32,line);
    if(kind==='fists'||kind==='claws'){
      hand(0,54,16,40,34,38,col);
      for(let k=-1;k<=1;k++)hand(13*k,48,kind==='claws'?47:35,8,11,kind==='claws'?44:12,line);
      return;
    }
    hand(0,53,34,9,9,72,ink);hand(0,53,37,41,14,9,line);
    if(kind==='hammer'||kind==='cleaver'){
      hand(0,53,76,kind==='hammer'?54:10,64,45,shade);
      hand(0,54,86,kind==='hammer'?58:14,19,40,col);
      hand(0,53,100,kind==='hammer'?59:15,68,9,line);
    } else if(['trident','fork','wand','rod'].includes(kind)){
      for(const s of [-1,1]) hand(s*18,53,67,8,8,60,col);
      if(kind!=='fork')hand(0,53,75,8,9,77,line);
      if(['rod','wand'].includes(kind))hand(0,53,91+4*wave,25,25,25,line);
    } else {
      for(let n=0;n<5;n++){
        hand(0,53-n*n*.37,50+n*14,16-n*2,14-n,18,col);
        hand(0,47-n*n*.37,50+n*14,17-n*2,4,17,line);
      }
    }
  }
  function glow(c,x,y,r,color,alpha=1) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'#ffffff');g.addColorStop(.25,color);g.addColorStop(1,color+'00');
    c.save();c.globalAlpha*=alpha;c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore();
  }

  // Rarity aura on the stage, behind the fruit or its wielder. Common is a
  // faint ring; Rare and Epic glow; Legendary turns gold rays; Mythical adds
  // rising crimson flames and a rainbow halo. r is the aura's radius.
  function aura(c,x,y,r,f,t) {
    const k=rank(f), col=rarities[k].color;
    c.save();c.translate(x,y);c.lineCap='round';
    glow(c,0,0,r*(1.05+.04*sin(t*2.4)),col,[.16,.3,.42,.55,.62][k]);
    if(k>=3){
      // Light rays turn slowly; Mythical turns faster with more of them.
      const n=k===4?16:11, len=r*(k===4?1.42:1.3);
      c.save();c.rotate(t*(k===4?.55:.28));
      for(let j=0;j<n;j++){
        c.save();c.rotate(j*tau/n);
        const w=(j%2?.07:.11)*r;
        const g=c.createLinearGradient(0,0,len,0);
        g.addColorStop(0,col+'00');g.addColorStop(.35,(k===4&&j%3===1?'#fff27a':col)+'aa');g.addColorStop(1,col+'00');
        c.fillStyle=g;c.beginPath();c.moveTo(r*.18,0);c.lineTo(len,-w);c.lineTo(len,w);c.closePath();c.fill();
        c.restore();
      }
      c.restore();
    }
    if(k===4){
      // Flame tongues rise around the base, then the rainbow halo.
      for(let j=0;j<18;j++){
        const a=j*tau/18, wob=sin(t*7+j*1.7), h=r*(.34+.16*wob);
        const bx=cos(a)*r*.78, by=sin(a)*r*.3+r*.42;
        c.save();c.translate(bx,by);c.globalAlpha=.42+.2*wob;
        c.fillStyle=j%3===0?'#a64dff':j%3===1?'#ff3d77':'#ffb13d';
        c.beginPath();c.moveTo(-r*.07,0);
        c.quadraticCurveTo(-r*.06,-h*.6,r*.02*wob,-h);
        c.quadraticCurveTo(r*.07,-h*.5,r*.07,0);c.closePath();c.fill();
        c.restore();
      }
      for(let j=0;j<24;j++){
        const a=j*tau/24+t*1.3;
        c.strokeStyle='hsl('+Math.round((j*15+t*120)%360)+' 100% 66%)';
        c.globalAlpha=.75;c.lineWidth=r*.035;
        c.beginPath();c.arc(0,0,r*.92,a,a+tau/24+.02);c.stroke();
      }
      c.globalAlpha=1;
    }
    if(k>=1){
      // Sparks orbit the aura; more of them the rarer the fruit.
      const n=[0,5,9,13,20][k];
      for(let j=0;j<n;j++){
        const a=j*tau/n+t*(.7+k*.2)*(j%2?1:-1), rr=r*(.62+.3*((j*37)%10)/10);
        const twinkle=.5+.5*sin(t*5+j*2.1);
        c.globalAlpha=.35+.6*twinkle;
        c.fillStyle=j%4===0?ivory:k===4?'hsl('+Math.round((j*40+t*90)%360)+' 100% 70%)':col;
        const z=r*(.018+.022*twinkle);
        c.beginPath();c.moveTo(cos(a)*rr,sin(a)*rr*.82-z*2);
        c.lineTo(cos(a)*rr+z,sin(a)*rr*.82);c.lineTo(cos(a)*rr,sin(a)*rr*.82+z*2);
        c.lineTo(cos(a)*rr-z,sin(a)*rr*.82);c.closePath();c.fill();
      }
      c.globalAlpha=1;
    }
    c.restore();
  }

  // Nidhogg's full form: a Western dragon. Four legs, a heavy body, bat
  // wings on finger bones, back-swept horns, a hinged jaw and a spade tail.
  // The head sits at the origin and the mouth near (98, 0), where the
  // battle effects start; the feet stand on y = 252.
  function wyvern(c,x,y,t,s,f,p) {
    const col=colors[f], scale=tint(col,-.42), back=tint(col,-.68), light=trim[f];
    const belly='#ecdca0', bone='#f6ecc8', membrane='#5a2a86', fold='#2a1042';
    const roar=sin(pi*p), flap=sin(t*2.3+roar*1.6), breathe=sin(t*1.7);
    // Drawn at 0.9 around the mouth line so the raised wings stay on screen
    // while the feet still meet the ground.
    c.save();c.translate(x,y);c.scale(s,s);c.translate(10,25);c.scale(.9,.9);c.lineJoin='round';c.lineCap='round';
    const at=(o,a,l)=>[o[0]+l*cos(a),o[1]+l*sin(a)];
    function wing(shoulder,lift,shade) {
      const t1=-1.9+.32*flap+lift, t2=t1-.55+.14*flap;
      const elbow=at(shoulder,t1,72), wrist=at(elbow,t2,62);
      const spread=.5+.08*flap;
      const tips=[[t2+spread,94],[t2,122],[t2-spread,126],[t2-2*spread,108]].map(([a,l])=>at(wrist,a,l));
      const root=[shoulder[0]-112,shoulder[1]+22];
      c.beginPath();c.moveTo(...shoulder);c.lineTo(...elbow);c.lineTo(...wrist);c.lineTo(...tips[0]);
      let last=tips[0];
      for(const tip of tips.slice(1).concat([root])){
        const mx=(last[0]+tip[0])/2, my=(last[1]+tip[1])/2;
        c.quadraticCurveTo(mx+(wrist[0]-mx)*.28,my+(wrist[1]-my)*.28,...tip);last=tip;
      }
      c.closePath();
      c.fillStyle=gradient(c,wrist[0],wrist[1]-60,wrist[0]-40,wrist[1]+120,shade?tint(membrane,-.35):membrane,shade?'#14061f':fold);
      c.globalAlpha=.95;c.fill();c.globalAlpha=1;
      c.strokeStyle=ink;c.lineWidth=2.5;c.stroke();
      // Finger bones, the arm, and the thumb claw at the wrist.
      for(const tip of tips){
        c.beginPath();c.moveTo(...wrist);c.lineTo(...tip);
        c.strokeStyle=ink;c.lineWidth=7;c.stroke();c.strokeStyle=shade?back:scale;c.lineWidth=4;c.stroke();
      }
      c.beginPath();c.moveTo(...shoulder);c.lineTo(...elbow);c.lineTo(...wrist);
      c.strokeStyle=ink;c.lineWidth=17;c.stroke();c.strokeStyle=shade?back:scale;c.lineWidth=12;c.stroke();
      c.strokeStyle=shade?scale:light;c.lineWidth=3;c.stroke();
      poly(c,bone,wrist[0]-2,wrist[1]-6,wrist[0]+16,wrist[1]-22,wrist[0]+7,wrist[1]+3);
    }
    function leg(hip,knee,foot,width,shade) {
      const fill=shade?back:scale;
      const stroke=(w,colour)=>{
        c.beginPath();c.moveTo(...hip);c.quadraticCurveTo(...knee,...foot);
        c.strokeStyle=colour;c.lineWidth=w;c.stroke();
      };
      c.fillStyle=ink;c.beginPath();c.ellipse(hip[0],hip[1],width*.95+2.5,width*1.15+2.5,.3,0,tau);c.fill();
      stroke(width+5,ink);
      c.fillStyle=gradient(c,hip[0],hip[1]-width,hip[0],hip[1]+width,shade?back:col,fill);
      c.beginPath();c.ellipse(hip[0],hip[1],width*.95,width*1.15,.3,0,tau);c.fill();
      stroke(width,fill);
      // A clawed foot pointing forward.
      const [fx,fy]=foot;
      path(c,'M'+(fx-18)+' '+(fy-6)+'Q'+fx+' '+(fy-18)+' '+(fx+24)+' '+(fy-7)+'L'+(fx+27)+' '+fy+'H'+(fx-21)+'Z',fill,ink,2.5);
      for(let k=0;k<3;k++)poly(c,bone,fx+9+k*8,fy-3,fx+17+k*8,fy-1,fx+23+k*8,fy+6);
    }
    // Far wing, far legs and the tail sit behind the body.
    wing([-74,66],.62,true);
    leg([-150,165],[-172,214],[-156,250],34,true);
    leg([-46,150],[-28,200],[-36,250],28,true);
    // A smooth tube: every outline first, then every fill, so no seams.
    function tube(at,n,radius,spikeEvery,fill) {
      const pts=Array.from({length:n+1},(_,k)=>{
        const u=k/n,[a,b]=at(u),[l,m]=at(Math.min(1,u+.02));
        return {a,b,r:radius(u),turn:Math.atan2(m-b,l-a),k};
      });
      for(const q of pts) if(q.k%spikeEvery===0&&q.k<n-1){
        c.save();c.translate(q.a,q.b);c.rotate(q.turn);
        poly(c,ink,-q.r*.42,-q.r*.62,q.r*.15,-q.r*1.6,q.r*.55,-q.r*.58);
        poly(c,light,-q.r*.3,-q.r*.7,q.r*.15,-q.r*1.45,q.r*.42,-q.r*.66);
        c.restore();
      }
      c.fillStyle=ink;
      for(const q of pts){c.beginPath();c.arc(q.a,q.b,q.r+2.6,0,tau);c.fill();}
      for(const q of pts){
        c.save();c.translate(q.a,q.b);c.rotate(q.turn);
        c.fillStyle=gradient(c,0,-q.r,0,q.r,...fill);
        c.beginPath();c.arc(0,0,q.r,0,tau);c.fill();
        c.restore();
      }
    }
    const tail=u=>[-205-128*u+14*sin(u*pi),150+110*u-52*u*u+12*u*sin(2.6*t-6*u)];
    tube(tail,44,u=>31*(1-u)+5,4,[back,scale,tint(scale,.12)]);
    const [ex,ey]=tail(1),[px,py]=tail(.96);
    c.save();c.translate(ex,ey);c.rotate(Math.atan2(ey-py,ex-px));
    path(c,'M-4 0L10 -20L40 0L10 20Z',light,ink,2.5);path(c,'M4 0L14 -9L28 0L14 9Z',bone);
    c.restore();
    // The body breathes; belly plates face the ground.
    c.save();c.translate(-112,148);c.rotate(-.16);c.scale(1,1+.025*breathe);
    path(c,'M-112 4Q-110 -58 -20 -62Q72 -66 104 -18Q122 22 84 50Q10 76 -70 56Q-114 44 -112 4Z',
      gradient(c,0,-64,0,62,back,scale,col),ink,3);
    for(let k=0;k<7;k++){
      const bx=-76+k*24;
      path(c,'M'+(bx-12)+' '+(42+(k===0||k===6?-6:0))+'Q'+bx+' '+(60-Math.abs(k-3)*2)+' '+(bx+12)+' '+(42+(k===0||k===6?-6:0))+'Z',belly,tint(belly,-.35),1.4);
    }
    for(let k=0;k<8;k++){
      const a=-2.75+k*.27, rx=108*cos(a), ry=62*sin(a);
      c.save();c.translate(rx,ry);c.rotate(a+pi/2);
      poly(c,k%2?light:tint(light,-.3),-8,2,0,-24-6*(k%2),8,2);
      c.restore();
    }
    c.restore();
    // Near legs: the heavy hind leg and the front leg.
    leg([-182,170],[-210,214],[-188,252],40,false);
    leg([-72,158],[-52,204],[-64,252],32,false);
    // A thick neck rises from the chest to the head, with spines on its back.
    const neck=u=>{
      const v=1-u;
      return [v*v*v*-46+3*v*v*u*-8+3*v*u*u*-52+u*u*u*-8,
        v*v*v*118+3*v*v*u*86+3*v*u*u*30+u*u*u*6-roar*14*u];
    };
    tube(neck,22,u=>38-13*u,3,[back,scale,col]);
    for(let k=0;k<=8;k++){
      const u=k/8,[a,b]=neck(u),[l,m]=neck(Math.min(1,u+.04)),r=38-13*u;
      c.save();c.translate(a,b);c.rotate(Math.atan2(m-b,l-a));
      path(c,'M'+(-r*.4)+' '+(r*.62)+'Q0 '+(r*.98)+' '+(r*.4)+' '+(r*.62)+'Z',belly,tint(belly,-.35),1);
      c.restore();
    }
    // The head: horns behind, a hinged lower jaw that opens as it roars.
    c.save();c.translate(...neck(1));c.rotate(-.06+.05*sin(2*t)-.2*roar);
    path(c,'M-6 -16Q-40 -40 -96 -54Q-60 -30 -26 -2Z',tint(bone,-.42),ink,2.5);
    path(c,'M6 -20Q-30 -52 -82 -78Q-50 -40 -14 -6Z',gradient(c,-80,-70,0,-10,bone,tint(bone,-.3)),ink,2.5);
    c.save();c.translate(-2,8);c.rotate(.1+.55*roar);
    path(c,'M-12 -2L56 0L96 6L90 18L44 24L-4 22Z',gradient(c,0,0,0,24,scale,back),ink,2.5);
    for(const n of [26,44,62,78])poly(c,bone,n,1,n+5,-9,n+9,1);
    c.restore();
    if(roar>.05){
      c.save();c.globalAlpha=roar;path(c,'M2 4L92 2L90 14L4 22Z','#7d1530');glow(c,70,8,50,'#ffb13d',.7*roar);c.restore();
    }
    path(c,'M-30 -4Q-24 -32 6 -30L60 -18L100 -8L102 4L62 6L8 12Q-22 16 -30 -4Z',
      gradient(c,0,-32,0,14,back,scale,col),ink,3);
    for(const n of [24,42,60,80])poly(c,bone,n,4,n+5,14,n+9,4);
    path(c,'M2 -22L30 -26L48 -16L30 -14Z',back);
    for(let k=0;k<4;k++)poly(c,light,-24+k*11,-18-k*2,-30+k*11,-36-k*3,-14+k*11,-22-k*2);
    glow(c,32,-13,22,light,.75);
    path(c,'M22 -16Q32 -24 44 -15Q32 -9 22 -16Z',light,ink,2);
    path(c,'M32 -20L35 -11L31 -11Z',ink);
    path(c,'M86 -9L95 -8L90 -3Z',ink);
    c.restore();
    // Near wing over the shoulder.
    wing([-108,82],0,false);
    c.restore();
  }

  // Spline of articulated scale rings. The tail follows the head with a
  // travelling wave. Legs, horns, jaw and whiskers move on local pivots.
  function dragon(c,x,y,t,s,f,p) {
    const col=colors[f],dark=tint(col,-.62),line=trim[f],crest=f===22?'#68348c':'#1645a6';
    const roar=sin(pi*p);
    c.save();c.translate(x,y);c.scale(s,s);
    const spine=u=>[-265*u-63*sin(u*3*pi)+16*sin(3*t-u*8),
      179*u-57*sin(u*2.7*pi)+18*cos(t*2.5-u*9)-roar*30*(1-u)];
    for(let k=52;k>=0;k--){
      const u=k/52,[a,b]=spine(u),[l,r]=spine(u+.01);
      c.save();c.translate(a,b);c.rotate(Math.atan2(b-r,a-l));
      const radius=32-25*u;
      c.scale(radius/30,radius/30);
      if(k%2===0)path(c,'M-19 -11L-34 -56L11 -24L18 1Z',crest,ink,2);
      path(c,'M-18 -21Q-2 -37 15 -23Q28 -6 16 23Q-8 38 -20 19Z',
        gradient(c,0,-30,0,30,ivory,col,dark,line),dark,1.4);
      path(c,'M-17 17Q0 28 16 15L18 23Q0 33 -17 25Z',line);
      path(c,'M-9 -11L5 0L-9 12L-2 0Z',highScale(f));
      if([7,12,30,36].includes(k)){
        const side=k%2?1:-1;
        c.scale(1,side);c.rotate(sin(t*3+k)*.21);
        path(c,'M-7 15L-33 49L-5 69L-9 90L7 86L17 61L-9 42L14 24Z',col,dark,4);
        for(let j=-1;j<=1;j++)poly(c,ivory,3+j*9,78,12+j*10,103,12+j*9,77);
      }
      c.restore();
    }
    c.translate(...spine(0));c.rotate(-.05+.1*sin(2*t)+.22*roar);
    for(let k=0;k<6;k++){
      const a=k*pi/5+pi/2;
      c.save();c.rotate(a+.09*sin(t*5+k));path(c,'M0 -26L91 -22L65 -3L100 10L17 28Z',k%2?crest:dark,ink,2);c.restore();
    }
    for(let k=0;k<2;k++){
      c.save();c.translate(k*32,-19);
      path(c,'M-19 -5L-69 -66L-55 -63L-69 -90L-32 -58L-29 -87L-13 -43L10 -14Z',line,dark,3);
      c.restore();
    }
    c.save();c.rotate(.22+roar*.43);
    path(c,'M2 7L100 3L90 27L21 36L-11 20Z',line,dark,4);
    path(c,'M17 8L98 3L86 17L22 22Z','#8f2540');
    for(const n of [44,77])poly(c,ivory,n,14,n+8,-4,n+12,12);
    c.restore();
    path(c,'M-38 1L-20 -37L19 -44L56 -19L83 -22L102 -15L102 5L68 13L26 10L2 35L-42 22Z',
      gradient(c,0,-40,0,34,ivory,col,dark),ink,3);
    path(c,'M-30 -12L-62 -35L-20 5L-58 11L-15 31L-37 63L8 23L24 3Z',col,dark,3);
    path(c,'M-15 -31L33 -14L45 -30L29 0L5 -3Z',ink,line,4);
    path(c,'M4 -16L27 -10L18 -5Z',ivory);
    path(c,'M72 -14L89 -16L82 -8Z',ink);
    for(const n of [39,84])poly(c,ivory,n,9,n+6,26,n+12,8);
    for(const side of [-1,1]){
      c.beginPath();c.moveTo(83,-5);c.bezierCurveTo(155,side*68,40,side*86,-30,side*69+sin(t*5)*11);
      c.quadraticCurveTo(-84,side*48,-95,side*97+sin(4*t)*13);
      c.strokeStyle=line;c.lineWidth=4;c.stroke();
    }
    c.restore();
  }
  const highScale=f=>tint(colors[f],.38);
  function arc(c,x,y,r,start,end,width,col) {
    c.beginPath();c.arc(x,y,r,start,end);c.lineWidth=width;c.strokeStyle=col;c.stroke();
  }
  function impact(c,i,m,p,from,to,correct) {
    const [x,y]=to,[sx,sy]=from,col=colors[i],light=trim[i];
    const q=Math.min(1,Math.max(0,(p-.2)/.39)),k=Math.max(0,(p-.59)/.41);
    const a=sx+(x-sx)*q,b=sy+(y-sy)*q-(m===1?135:30)*sin(pi*q);
    c.save();c.globalAlpha=Math.min(1,p*9,1-k*k);
    c.lineJoin='round';c.lineCap='round';
    const big=correct?1:.48;
    glow(c,a,b,100*big,col,.85);
    if(m===3) {
      for(let j=0;j<3;j++){
        c.beginPath();c.moveTo(sx,sy);
        for(let l=1;l<=20;l++)c.lineTo(sx+(a-sx)*l/20,sy+(b-sy)*l/20+sin(l*.85+p*24)*j*11);
        c.strokeStyle=[col,light,ivory][j];c.lineWidth=[45,18,6][j]*big;c.stroke();
      }
      ring(c,sx,sy,88*sin(pi*p),1,light,5);
      for(let l=0;l<7;l++)sigil(c,i,sx+80*cos(p*6+l*tau/7),sy+80*sin(p*6+l*tau/7),.72,p*3);
    } else if(m===2) {
      for(let j=0;j<8*q;j++){
        const X=sx+(x-sx)*j/8,h=(90+35*sin(j*7))*big*(1-k);
        poly(c,col,X-30,379,X+16,379,X+37,340-h,X,331-h*.64);
        poly(c,light,X-13,367,X+8,367,X+37,340-h);
      }
      ring(c,sx,sy,99,.98,col,7);sigil(c,i,sx,sy,2.8,p);
    } else {
      for(let j=0;j<11;j++){
        const d=Math.max(0,q-j*.031);
        const X=sx+(x-sx)*d,Y=sy+(y-sy)*d-(m===1?135:30)*sin(pi*d);
        arc(c,X,Y,(m===1?32:68)*big,-1.24+p*.7,.87+p*.7,(15-j)*big,j%3?col:light);
      }
      if([0,9,15].includes(i)){
        c.beginPath();c.moveTo(sx,sy);
        for(let l=1;l<=15;l++)c.lineTo(sx+(a-sx)*l/15,sy+(b-sy)*l/15+21*sin(l*14+p*74));
        c.strokeStyle=ivory;c.lineWidth=4;c.stroke();
      }
      sigil(c,i,a,b,1.7*big,p*7);
    }
    // Signature trails stay attached to the travelling impact.
    if(i===24){
      for(let j=0;j<12;j++){
        const u=j/12;
        ring(c,sx+(a-sx)*u,sy+(b-sy)*u,18+8*sin(j+p*28),1.45,j%2?col:light,4);
      }
    }else if(i===23){
      c.save();c.translate(a,b);c.rotate(-.35);
      c.beginPath();c.arc(0,0,36*big,0,tau);c.fillStyle=ink;c.fill();
      ring(c,0,0,40*big,1,light,4);ring(c,0,0,78*big,.22,col,6);c.restore();
    }else if(i===25||i===22){
      for(let j=0;j<12;j++){
        const u=j/12, r=34*(1-u);
        const X=a-(a-sx)*u,Y=b-(b-sy)*u+sin(tau*u+p*24)*r;
        poly(c,j%2?light:col,X-r,Y-r,X+1.5*r,Y,X-r,Y+r,X-r/2,Y);
      }
    }
    if(k>0){
      c.translate(x,y);c.scale(big,big);
      glow(c,0,0,155*(1-k)+8,col);
      ring(c,0,0,134*k,1,ivory,7*(1-k)+1);
      ring(c,0,0,156*k,.37,col,6);
      for(let j=0;j<22;j++){
        c.save();c.rotate(j*tau/22);const r=k*(70+31*(j%4));
        poly(c,j%3?ivory:light,r-17,0,r,-5,r+47*(1-k),0,r,6);c.restore();
      }
      sigil(c,i,0,0,3.3-k,0);
    }
    c.restore();
  }
  let stencil;
  function paint(canvas,state={}) {
    if(!sigils)sigils=glyphs.map(d=>new Path2D(d));
    const c=canvas.getContext('2d'),t=(state.time||0)/1000;
    const {fruit:f=0,hero=0,move:m=-1,progress:p=0,preview=false,full=false,mask=false,
      hits=[],correct=true,target=0}=state;
    const enemies=state.enemies || [{boss:state.boss||0,hp:1}], hue=colors[f];
    c.clearRect(0,0,1000,460);
    c.save();
    const thrust=sin(pi*p)**2, hit=p>.58?sin((p-.58)*pi/.42):0;
    const transform=m===5;
    const zoom=1+(m===3?.085:.035)*thrust;
    c.translate(500+sin(p*98)*hit*7,230+sin(p*121)*hit*4);c.scale(zoom,zoom);c.translate(-500,-230);
    if(preview) {
      c.fillStyle=gradient(c,0,0,0,460,'#071331','#19335a','#0b142d');c.fillRect(0,0,1000,460);
      glow(c,710,221,286,hue,.83);glow(c,223,251,200,hue,.55);
      for(const x of [230,710]){
        ring(c,x,405,161,.18,hue,3);ring(c,x,405,125,.18,trim[f],2);
      }
      aura(c,224,250,168,f,t);
      c.save();c.translate(224,244+9*sin(t*2));c.scale(2.55,2.55);cube(c,f,.46+t*.75);c.restore();
    } else {
      deck(c);
      const shade=gradient(c,0,0,0,460,'#07143455','#0c27633d','#26123236');
      c.fillStyle=shade;c.fillRect(0,0,1000,460);
    }
    if(m===3||transform){
      c.fillStyle='rgba(5,3,32,'+(.54*thrust)+')';c.fillRect(0,0,1000,460);
    }
    const attack=m>=0&&m<4, inbound=m===4;
    const x=(preview?710:202)+(attack?(m===0?(full?66:178):48)*thrust:inbound?-40*hit:0);
    const y=preview?402:393;
    const shape=transform?(p<.45?!full:full):full;
    const change=transform?1-.82*sin(pi*p):1;
    const beast=shape && (f===22||f===25);
    const size=(preview?1.46:1.19)*change;
    for(let j=0;j<24;j++){
      const a=j*13.39+t*.82,r=92+22*sin(j*2+t),v=(j*37+t*63)%250;
      c.fillStyle=j%3?hue:ivory;
      c.globalAlpha=sin(pi*v/250)*.87;
      c.fillRect(x+r*cos(a),y-v+11*sin(a),4+j%4,4+j%4);
    }
    c.globalAlpha=1;
    // The wielder stands inside the fruit's rarity aura.
    if(beast)aura(c,x+24,y-128,(preview?230:212)*change,f,t);
    else aura(c,x,y-112,(preview?165:140)*size/1.19,f,t);
    ring(c,x,y,105,.21,hue,4);
    if(rank(f))ring(c,x,y,122+4*sin(t*3),.21,rarities[rank(f)].color,3);
    glow(c,x,y-111,144,hue,.46);
    c.save();
    let model=c;
    if(mask){
      if(!stencil){
        stencil=document.createElement('canvas');
        stencil.width=1000;stencil.height=460;
      }
      model=stencil.getContext('2d');
      model.clearRect(0,0,1000,460);
    }
    if(beast)(f===22?wyvern:dragon)(model,x+118,y-244,t,change*(preview?.99:.93),f,p);
    else fighter(model,hero,t,x,y,size,false,attack?m:-1,attack?p:0,inbound?hit:0,false,state.won,f);
    if(mask){
      model.save();model.globalCompositeOperation='source-in';
      model.fillStyle='#080d22';model.fillRect(0,0,1000,460);model.restore();
      c.shadowColor=trim[f];c.shadowBlur=10;c.drawImage(stencil,0,0);
    }
    c.restore();
    if(transform){
      c.save();c.globalAlpha=thrust;
      glow(c,x,y-151,288,hue);
      for(let k=0;k<8;k++)ring(c,x,y-340*p+k*13,155*sin(pi*p),.32,k%2?ivory:hue,4);
      c.restore();
    }
    const places=enemies.length===3?[[562,354,.89],[865,355,.93],[709,423,1.05]]:
      enemies.length===2?[[649,377,1.08],[856,404,1.12]]:[[765,392,1.27]];
    if(!preview)enemies.forEach(({boss,hp},j)=>{
      if(!hp)return;
      const [X,Y,z]=places[j],hurt=hits.some(a=>a.target===j)?hit:0;
      const prime=target===j, at=inbound&&prime;
      if(prime){
        ring(c,X,Y,79*z,.19,'#ffe87d',5);
        const y=Y-z*218+6*sin(t*5);
        poly(c,'#381935',X-18,y,X+18,y,X,y+22);
        poly(c,'#ffea66',X-13,y+2,X+13,y+2,X,y+17);
      }
      fighter(c,boss+4,t,X+(at?-112*thrust:38*hurt),Y-hurt*26,z,true,at?0:-1,at?p:0,hurt,false,false);
      c.fillStyle=prime?'#ffd34f':'#17203e';c.beginPath();c.arc(X,Y+4,17,0,tau);c.fill();
      c.fillStyle=prime?ink:ivory;c.font='bold 22px sans-serif';c.textAlign='center';c.fillText(j+1,X,Y+12);
    });
    if(attack)for(const a of hits){
      const [X,Y]=places[a.target];
      impact(c,f,m,p,[x+(beast?205:64),y-(beast?244:132)],[X,Y-109],correct);
      if(hit>0){
        c.font='900 48px sans-serif';c.lineWidth=7;c.strokeStyle=ink;c.fillStyle=correct?'#fff19a':ivory;
        c.textAlign='center';c.strokeText('−'+a.damage,X,Y-181-40*hit);c.fillText('−'+a.damage,X,Y-181-40*hit);
      }
    }
    if(inbound) impact(c,3,4,p,[places[target][0],places[target][1]-110],[x,y-125],false);
    c.restore();
  }
  root.PolyArt={paint,icon,badge,colors,heroes,bosses,names,cube,rarities,rarity,rank,order};
})(typeof window==='undefined'?globalThis:window);
