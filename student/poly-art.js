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
.pf-aura{--pf-r:#c9d6e3;--pace:3.1s;position:relative;display:inline-grid;place-items:center;isolation:isolate;vertical-align:middle;line-height:0}
.pf-aura>.pf-cube{position:relative;z-index:2}
.pf-aura[data-rarity=rare]{--pf-r:#45b8ff;--pace:2.9s}
.pf-aura[data-rarity=epic]{--pf-r:#b57bff;--pace:2.7s}
.pf-aura[data-rarity=legendary]{--pf-r:#ffc23a;--pace:2.5s}
.pf-aura[data-rarity=mythical]{--pf-r:#ff5788;--pace:2.3s}
.pf-aura::before,.pf-aura::after{
  content:'';position:absolute;inset:6%;pointer-events:none;border-radius:51% 49% 56% 44% / 47% 52% 48% 53%;
  border:1.5px solid var(--pf-r);opacity:.48;
  background:radial-gradient(ellipse,transparent 44%,color-mix(in srgb,var(--pf-r) 38%,transparent) 68%,transparent 73%);
  box-shadow:0 0 6px var(--pf-r),inset 0 0 6px var(--pf-r)
}
.pf-aura::after{transform:scale(1.22) rotate(38deg);opacity:.24}
@media(prefers-reduced-motion:no-preference){
  .pf-aura::before,.pf-aura::after{animation:pf-wave var(--pace) linear infinite}
  .pf-aura::after{animation-delay:calc(-.5 * var(--pace))}
}
@keyframes pf-wave{
  0%{transform:scale(.52) translateY(10%) rotate(-12deg);opacity:0}
  44%{opacity:.84}
  100%{transform:scale(1.48) translateY(-6%) rotate(32deg);opacity:0}
}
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
  // Non-human forms use their own joints. Coordinates start at the centre
  // of the creature, 100 units above the ground. Feet and claws move locally.
  const creatures=new Set([4,5,8,10,11,12,14,16,17,18,19,20,21,23]);
  function familiar(c,f,t,x,y,size,m,p,hit,win,crew) {
    const h=colors[f], light=trim[f], shadow=tint(h,-.64), mid=tint(h,-.34);
    const cast=sin(pi*p), wing=sin(t*(f===8?5.1:3.1)+f), breath=sin(t*2.4+f);
    const flying=![10,11,12,18].includes(f);
    const jump=(flying?13+7*breath:0)+cast*(m===3?41:19);
    const metal=gradient(c,0,-80,0,80,light,h,mid,shadow);
    const line=(d,fill,stroke=ink,w=2.4)=>path(c,d,fill,stroke,w);
    const joint=(u,v,angle,sx,sy,draw)=>{
      c.save();c.translate(u,v);c.rotate(angle);c.scale(sx,sy);draw();c.restore();
    };
    const oval=(u,v,a,b,fill,stroke=ink,w=2.5)=>{
      c.beginPath();c.ellipse(u,v,a,b,0,0,tau);c.fillStyle=fill;c.fill();
      if(stroke){c.lineWidth=w;c.strokeStyle=stroke;c.stroke();}
    };
    function gem(u,v,s,col=light){
      joint(u,v,0,s,s,()=>{
        line('M-13 -4L-4 -13H6L14 -4L0 14Z',col);
        line('M-13 -4H14L0 14Z',mid,null);line('M-5 -4L1 -12L6 -4L0 9Z',ivory,null);
      });
    }
    function eye(u,v,s) {
      joint(u,v,0,s,sin(t*1.63+f)>.996?.13:s,()=>{
        line('M-14 -7Q-3 -1 13 -5Q7 10 -4 6Z',light,ink,3);
        oval(3,0,2.3,4,ink,null);oval(6,-2,1.6,1.6,ivory,null);
      });
    }
    c.save();c.translate(x,y);c.scale(size,size);c.lineJoin=c.lineCap='round';
    oval(0,2,76,12,'#080d276b',null);
    c.translate(0,-100-jump);c.rotate(.035*breath-.28*hit+.19*cast-(win?.1:0));
    if(f===5||f===16||f===20){
      // Falcon, crystal crane and phoenix. The primary feathers trail the
      // elbow on the downstroke. Long tail streamers counterbalance the neck.
      const fire=f===20, crane=f===16, coat=fire?'#b52632':crane?'#d7fffa':'#1c5074';
      for(let j=-2;j<=2;j++)joint(-24,17,.47+.25*j+.16*sin(t*3+j),1,fire?1.18:.78,()=>{
        line('M-10 -12Q-7 44 -19 100Q10 82 11 14L4 -9Z',j%2?coat:metal);
        line('M-3 31Q-3 67 -16 91L-3 77L4 43Z',light,null);
      });
      function fan(side){
        const n=fire?8:crane?6:5;
        joint(side*13,-10,side*(-.55+.36*wing-.35*cast),side,1,()=>{
          line('M0 16Q26 -37 76 -43L113 -39L56 10L7 32Z',coat);
          for(let j=n-1;j>=0;j--){
            const a=-.39+j*(1.35/n)+.08*sin(3*t+j);
            joint(21+5*j,-19+j*3,a,1-j*.066,1,()=>{
              line(fire?'M0 3Q36 -18 56 -3L111 -22Q100 7 75 14L83 8Q52 27 2 21Z':
                'M-4 0Q58 0 99 -15Q75 23 6 20Z',j%2?h:coat);
              line('M16 7L90 -9Q59 9 16 13Z',j%2?ivory:light,null);
            });
          }
          line('M-5 19Q9 -28 61 -25L37 -7L50 -4L3 28Z',metal);gem(23,-7,.67);
        });
      }
      fan(1);
      line('M-50 32Q-33 -23 12 -37Q28 -47 27 -70L57 -59Q47 -40 53 -9Q51 43 -50 32Z',metal);
      line('M-7 33Q33 16 37 -41L52 -27Q60 25 -7 33Z',ivory);
      fan(-1);
      joint(42,crane?-71:-56+4*breath,.08*wing-.21*cast,1,1,()=>{
        line('M-17 -7Q-26 -14 -61 -39L-9 -27L-25 -46L8 -27Q28 -26 31 -5L19 14L-20 25L-12 11L-33 10Z',metal);
        line('M23 -5Q43 -6 46 7L35 4L27 13L10 15Z',gold);
        if(crane)line('M25 -5L90 2L25 7Z',gold);
        if(fire)line('M-23 -12L-55 -49L-18 -25L-31 -57L12 -28Z',light);
        line('M-23 -17L13 -6L22 -11L15 3L-6 10Z',coat,null);eye(9,-2,.85);
      });
    }else if(f===10||f===18){
      // Glacier wolf and polar stag. Independent haunches and forelegs.
      const stag=f===18, fur=stag?'#13304b':'#daeefe';
      joint(-55,-4,-.18+wing*.2,1,stag?.52:1,()=>{
        line('M10 13Q-63 29 -85 -55L-54 -28L-62 -61Q-14 -55 3 -20Z',metal);
        line('M-80 -48L-55 -26L-59 -52L-37 -36L-32 -12Z',ivory,null);
      });
      for(const s of [1,-1])for(const l of [-1,1]){
        joint(49*l+9*s,-6,.16*l*s+.27*s*cast,1,1,()=>{
          line('M-15 -11L14 -8L12 39L5 66L9 96L-8 96L-13 52L-22 29Z',s>0?shadow:fur);
          line('M-13 56L9 63L6 75L-10 74Z',h);line('M-8 89L9 88L22 99H-10Z',stag?gold:mid);
        });
      }
      line('M-73 0Q-74 -37 -38 -34Q13 -29 39 -44L64 -72L81 -51L61 14Q-3 28 -33 14L-55 37Z',metal);
      line('M-44 -31L18 -32L53 -61L40 -14L0 8L-6 -6Z',shadow);
      joint(48,-51+breath*3,.04*wing+.14*cast,1,1,()=>{
        if(stag) for(const side of [-1,1])joint(side*8,-8,side*.23,side,1,()=>{
          line('M-4 0L10 -32L-2 -61L16 -44L22 -75L26 -40L48 -59L43 -37L24 -30L4 0Z',light);
        });
        line('M-27 -18L-64 -17L-39 -4L-65 13L-33 9L-49 31L-18 26L-21 50L1 28L12 52L25 7Z',fur);
        line('M-12 -11L-22 -46L7 -30L26 -45L32 -17L42 1L72 8L54 28H18L-15 8Z',metal);
        line('M9 13L39 2L65 8L56 22L24 24Z',ivory);line('M56 6L72 7L61 17Z',ink);
        eye(25,-6,1);gem(-17,8,.75);
      });
    }else if(f===8||f===14||f===17||f===23){
      // Floating spirits with a different mantle and head silhouette for each.
      const moth=f===8, lotus=f===14, oracle=f===23;
      if(oracle||f===17) {
        c.save();c.rotate(t*.32);ring(c,0,-5,91,1,light,3);
        for(let j=0;j<12;j++)joint(0,-5,j*tau/12,1,1,()=>{
          if(oracle)line('M-8 -93L0 -124L8 -93L0 -84Z',j%3?gold:light);
          else gem(0,-92,.89);
        });c.restore();
      }
      for(const s of [-1,1]){
        if(moth)joint(0,-10,s*wing*.15,s*(.83+wing*.15),1,()=>{
          line('M0 0Q10 -66 147 -93Q158 -31 84 0Q144 37 120 75Q43 96 0 0Z',metal,ink,5);
          line('M14 -2Q49 -56 130 -77L89 -26L58 -19L83 -15Z',light);
          line('M24 11L85 15L108 66L67 54Z',shadow);oval(94,-45,18,13,ink,ivory);gem(94,-46,.7);
          oval(75,36,16,14,light);oval(75,36,7,7,h);
        });
        if(lotus)for(let j=0;j<5;j++)joint(0,38,s*(.39+j*.54+wing*.09),1,1,()=>{
          line('M0 18Q-47 -16 0 -114Q43 -28 0 18Z',j%2?light:metal);
          line('M0 13Q-17 -23 0 -94Q19 -17 0 13Z',j%2?h:ivory,null);
        });
        if(!moth)joint(s*24,-9,s*(.2+wing*.18+cast),s,1,()=>{
          line('M-8 0L30 -6L53 27L43 76L19 57L5 70Z',metal);gem(35,22,.85);
        });
      }
      line('M-22 -19Q-29 38 -63 72L-25 65L0 94L24 67L59 71L25 -22Z',oracle?ink:metal);
      line('M-17 -14L0 73L16 -14Z',shadow);gem(0,5,1.1);
      joint(0,-41,.06*wing,1,1,()=>{
        if(moth)for(const s of [-1,1])joint(0,0,s*(.5+breath*.09),s,1,()=>{
          line('M0 -17Q5 -73 34 -68',null,h,6);oval(35,-68,7,7,light);
        });
        line('M-52 7Q-43 -51 0 -57Q47 -46 51 8L32 25L0 36L-34 24Z',metal);
        oval(0,0,37,28,ink);
        if(oracle){
          line('M-47 -10L-63 -69L-21 -33L0 -89L23 -33L64 -69L50 -10L0 -26Z',gold);
          line('M-28 4Q0 -20 28 4Q0 27 -28 4Z',ivory);oval(0,4,10,11,'#f04072');oval(0,4,3,8,ink,null);
        }else{
          if(f===17)line('M-82 -14L-33 -31L-28 -63L23 -85L14 -59L37 -36L84 -24L31 -14Z',shadow);
          for(const s of [-1,1])oval(s*15,2,5,10,light,null);
          gem(0,-28,.9);
        }
      });
    }else if(f===11||f===19){
      const crab=f===11;
      if(crab){
        let u=-45,v=34;
        for(let j=0;j<11;j++){
          const a=3.34+j*.32+.12*wing;
          joint(u,v,a,1,1,()=>line('M-4 -13L23 -9L23 9L-4 13Z',metal));
          u+=cos(a)*21;v+=sin(a)*21;
        }
        joint(u,v,.12*breath,1,1,()=>line('M-9 -10Q28 -21 50 22L15 10L-12 9Z',light));
      }
      for(const s of [-1,1])for(let j=0;j<4;j++){
        joint(s*18,6,s*(-.35+j*.26),s,1,()=>{
          const u=sin(t*3+j)*15;
          const d=crab?'M0 20L75 18L97 61':'M0 12C30 120 103 48 99 '+u+'Q96 '+(u-49)+' 68 '+(u-18);
          line(d,null,ink,23);line(d,null,j%2?mid:h,18);line(d,null,light,4);
        });
      }
      for(const s of [-1,1])if(crab)joint(s*40,10,s*(.5+cast*.51),s,1,()=>{
        line('M-4 12Q5 -29 36 -33L92 -14L47 -4L93 15L47 26L12 22Z',metal);gem(23,-1,.71);
      });
      joint(0,crab?8:-20,0,1,1,()=>{
        line(crab?'M-61 -8L-31 -46L36 -42L60 -4L44 30H-42Z':
          'M-55 26Q-75 -59 -19 -78L0 -99L19 -78Q82 -56 55 26L24 47L-33 37Z',metal);
        line('M-51 -20L0 -8L49 -20L37 16L0 23L-37 16Z',shadow);
        for(const s of [-1,1])joint(22*s,0,-s*.18,-s,1,()=>eye(0,0,1.28));
        gem(0,-22,.92);
        if(!crab)line('M-16 19L0 10L16 19L0 46Z',gold);
      });
    }else{
      // A floating geode, a walking forge and a miniature star engine.
      const nova=f===21, forge=f===12;
      for(const s of [-1,1]){
        if(forge)joint(28*s,36,-s*.09,1,1,()=>{
          line('M-20 -10H20L25 60H-26Z',shadow);line('M-26 28H23L25 45H-27Z',metal);
        });
        for(let j=0;j<3;j++)joint(s*27,-27,s*(.51+j*.57+.15*wing),1,1,()=>{
          line(forge?'M-10 0V-66H10V0Z':'M-16 0L-21 -51L0 -92L18 -51L14 0Z',j%2?metal:shadow);
          line('M-8 -35L0 -58L8 -35Z',light,null);
        });
        joint(s*(77+breath*6),-16+wing*6,s*(.14+.82*cast),s,1,()=>{
          line('M-29 2L-21 -30L22 -44L49 -2L38 49L0 58L-21 37Z',metal);
          line('M-22 11L42 -5L39 23L-15 33Z',shadow);
          for(let j=0;j<3;j++)oval(-6+j*16,42-j*4,9,15,light);
        });
      }
      line('M-67 -44L0 -69L63 -41L46 25L0 64L-41 28Z',metal);
      line('M-47 -28L0 -6L47 -28L36 15L0 44L-39 8Z',shadow);
      if(forge){
        line('M-32 -29L-28 -83L20 -91L39 -72V-35L8 -20Z',mid);
        line('M-22 -67H37L30 -48H-22Z',ink);line('M-14 -58H30',null,'#ffdc6d',5);
        for(let j=0;j<4;j++)line('M-17 '+j*7+'h34',null,light,4);
      }else{
        oval(0,-22,nova?48:38,nova?48:38,ink,light,4);
        if(nova){c.save();c.translate(0,-22);c.rotate(t*.77);sigil(c,f,0,0,2.35,0);c.restore();}
        else gem(0,-22,2.05);
      }
    }
    // Crew affinity appears as a personal floating pennant.
    joint(-78,-45+7*wing,.12*breath,1,1,()=>{
      line('M0 -14L12 -4L9 9L0 17L-9 9L-12 -4Z',styles[crew][0],gold,2);
      sigil(c,[0,2,14,21][crew],0,1,.52,0);
    });
    c.restore();
  }
  // Different body proportions, costume cuts and moving gear for each sailor.
  function costume(joint,body,i,f,t,accent,coat,burst) {
    const w=sin(t*3), dark=tint(coat,-.56);
    if(i>=4){
      if(i===5||i===8||i===11)for(let j=0;j<4;j++)
        body(0,-82+j*14,-18,75+7*j,16,18,j===3?gold:dark);
      if(i===7||i===4)for(let j=0;j<5;j++)body(24-12*j,-103+9*j,20,13,12,5,j%2?accent:ivory);
      if(i===9||i===6||i===10)for(const s of [-1,1])for(let j=0;j<4;j++){
        const fin=joint(s*28,-100,-20,s*(.42+j*.44+w*.06));
        fin(0,-28,0,14,65-j*5,18,j%2?accent:coat);
      }
      return;
    }
    if(f===2||f===6||f===22||f===25){
      for(let j=0;j<3;j++){
        body(0,-106+16*j,19,65-j*7,18,11,j%2?dark:coat);
        body(0,-100+16*j,25,65-j*7,4,4,accent);
      }
      body(0,-96,28,16,22,7,gold);body(0,-95,32,10,13,4,accent);
      for(const s of [-1,1]){
        const pad=joint(s*39,-117,4,s*.46);
        pad(0,0,0,41,21,39,coat);pad(0,8,0,43,5,40,accent);
        if(f===22||f===2)pad(9*s,-13,0,14,26,15,ivory);
      }
    }else if(f===1||f===9||f===13){
      body(0,-90,20,51,42,8,dark);
      for(let j=0;j<3;j++)body(0,-99+10*j,25,32+w*4-j*5,5,4,accent);
      if(f===13)for(let j=0;j<5;j++){
        const jet=joint(-23,-91,-39-j*19,-.29+.07*w);
        jet(0,2+sin(t*4+j)*6,0,18-j*2,14-j,26,j%2?accent:coat);
      }
    }else{
      body(0,-87,18,44,43,5,styles[i][0]);
      for(let j=0;j<5;j++)body(24-12*j,-104+9*j,22,16,13,5,j===2?gold:accent);
      if(f===7)body(-13,-72,28,23,24,14,'#a26028');
      if(f===15||f===3)for(let j=0;j<6;j++){
        const scarf=joint(-30-j*14,-111+sin(w+j*.65)*8-j*burst*6,-23,w*.3);
        scarf(0,0,0,22,25-j*3,10,j%2?accent:coat);
      }
    }
  }
  function fighter(ctx,i,t,x,y,size,reverse,m,p,hit,defeat,win,f) {
    const [jacketColor,scarf,hair,skin]=styles[i], villain=i>=4;
    if(!villain && creatures.has(f))return familiar(ctx,f,t,x,y,size,m,p,hit,win,i);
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
    const ratio=villain?[[1,.92],[1.15,1],[1.1,.9],[.92,1],[.86,1.04],[1,.94],[1.21,.96],[1.12,1]][i-4]:
      ({0:[.84,1.04],1:[1.15,.88],2:[1.17,1],3:[.84,.95],6:[.96,1],7:[.96,.84],9:[.84,.89],13:[.87,1.07],15:[1,1.08],22:[1.22,1],24:[1.15,.92],25:[1.02,.96]})[f];
    ctx.scale(...ratio);
    const joint=rig(ctx,0,-jump+over*35+wind*9,size,yaw,lean);
    const bounce=wave*2+over*20, body=joint(0,bounce,0);
    const jacket=tint(coat,-.29), weapon=reverse?accent:'#79fff4';
    if(!villain)back(joint,f,t,p);
    // Split coat tails and trailing scarf.
    for(const side of [-1,1]){
      const tail=joint(20*side,-94+bounce,-14,.18*side+.13+.1*wave+burst*.41);
      tail(0,30,0,28,64,7,jacket);tail(0,60,0,29,6,8,accent);
    }
    const flap=joint(-10,-116+bounce,-19,-.22+wave*.17+burst*.35);
    if(i===0||i===7||f===0||f===24){flap(-32,4,0,77,14,6,accent);flap(-70,9,0,15,11,5,accent);}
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
      if([2,6,22].includes(f)||i===10)hand(0,1,0,39,31,43,jacket);
      hand(0,1,0,26,21,31,villain?accent:jacket);
      hand(0,5,0,28,6,33,gold); hand(0,34,0,23,17,26,'#342137');
      hand(0,42,0,25,6,28,gold);
      hand(0,53,2,21,17,23,skin);
      if(f===24){
        for(let j=0;j<5;j++)hand(0,38+j*9,7,32+(j%2)*6,9,29,j%2?coat:accent);
        hand(0,86,11,51,41,48,coat);hand(0,78,31,48,15,12,accent);
        hand(19*side,84,31,20,24,16,coat);
      }else if(near&&(f===2||i===5||i===10)){
        hand(0,44,12,47,75,25,jacket);hand(0,44,25,38,66,5,accent);
        hand(0,44,29,29,52,5,coat);hand(0,44,32,15,17,4,gold);
      }else if(!villain && (!near || ['fists','claws'].includes(kits[f][2]))) {
        equipment(hand,f,wave);
      } else if(!near){
        hand(0,53,21,8,9,39,'#5e362a'); hand(0,53,35,27,10,6,gold);
        if(i===5||i===11)hand(0,52,79,51,51,36,coat);
        else if(i===8||i===9)for(const u of [-1,1])hand(u*16,53,72,7,8,46,accent);
        else if(i===6)hand(0,54,64,25,28,58,accent);
        else {hand(0,53,65,11,8,58,'#cecbe7');hand(0,53,66,6,9,56,weapon);}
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
    costume(joint,body,i,f,t,accent,coat,burst);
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
    if(!villain){
      if(i===1||i===3)for(let j=0;j<6;j++){
        head(-27-j*2,7+j*8,-11+sin(j+t*4)*5,13,13,16,j===5?accent:hair);
        if(i===3)head(27+j*2,7+j*8,-11,13,13,16,j===5?accent:hair);
      }
      if(i===2)head(0,17,24,55,12,9,scarf);
      helm(head,f,t,charge);
    }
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
    if(f===0){
      head(0,-17,0,64,12,51,col);
      for(let j=0;j<5;j++)head(-6*j,-28-j*3,-7*j,16,16,20,j%2?line:col);
      head(0,4,25,59,9,6,dark);head(4,4,29,41,4,3,ivory);return;
    }
    if(f===1){
      head(0,-9,-4,82,65,69,dark);head(0,1,29,65,50,9,line);
      head(0,1,35,56,41,7,ink);head(-4,-8,39,38,7,3,col);
      head(-15,-4,40,12,11,3,ivory);head(0,21,36,28,9,11,dark);
      for(const s of [-1,1])head(43*s,-2,0,9,38,36,gold);return;
    }
    if(f===7||f===15){
      for(let j=0;j<5;j++)head(0,-21-j*6,0,108-j*19,8,95-j*15,f===7?(j===1?line:gold):j%2?col:ink);
      if(f===7)for(let j=0;j<5;j++)head(-5*j,-46-3*j,0,18,8,15,line);
      else{
        head(0,17,23,57,15,10,dark);
        for(const s of [-1,1])head(29*s,0,-7,10,65,15,line);
      }
      return;
    }
    if(f===3||f===13){
      for(let j=-2;j<=2;j++)for(let k=0;k<4;k++){
        const dy=5+4*(2-Math.abs(j))+2*sin(t*4+j);
        head(11*j-2*k,-22-k*dy,-8*k,16-k*2,17,22,k>2?line:col);
      }
      if(f===13){head(0,2,29,67,23,10,dark);head(0,4,35,51,5,3,line);}
      return;
    }
    if(f===24){
      head(0,-13,0,66,11,57,col);
      for(const s of [-1,1])for(let j=0;j<3;j++){
        head(s*(16+j*12),-30-j*5+sin(t*4+j)*4,-j*8,23,28,26,j%2?line:ivory);
      }
      head(0,15,26,22,7,4,ivory);return;
    }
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

  // Concentric fronts expand, lift and dissipate. The second harmonic
  // ripples along each crest, so a wave changes shape as it travels.
  function aura(c,x,y,r,f,t) {
    const k=rank(f),col=rarities[k].color, hue=colors[f];
    const count=k>=3?4:3, speed=.29+.026*k;
    c.save();c.translate(x,y);c.lineCap='round';
    glow(c,0,0,r*1.03,hue,.24+.03*k);
    for(let n=0;n<count;n++){
      const age=(t*speed+n/count)%1, radius=r*(.32+.94*age);
      const alpha=sin(age*pi)**1.4;
      const tone=n%2?hue:col;
      const crest=c.createLinearGradient(-radius,0,radius,0);
      crest.addColorStop(0,tone);crest.addColorStop(.24,trim[f]);crest.addColorStop(.52,col+'44');
      crest.addColorStop(.8,tone);crest.addColorStop(1,ivory);
      const front=new Path2D();
      for(let j=0;j<=80;j++){
        const a=j/80*tau;
        const d=radius*(1+.055*sin(a*5-4*t+age*6)+.026*sin(a*9+t*3));
        const px=d*cos(a),py=d*sin(a)*.89-r*.13*age;
        if(!j)front.moveTo(px,py);else front.lineTo(px,py);
      }
      front.closePath();
      c.strokeStyle=crest;
      for(const [width,weight] of [[.119,.12],[.048,.24],[.011,.89]]){
        c.globalAlpha=alpha*weight*(.55+k*.1);
        c.lineWidth=r*width*(1.3-age);c.stroke(front);
      }
    }
    // Two curling streams rise from the ground and peel away in opposite directions.
    for(const s of [-1,1])for(let j=0;j<2;j++){
      const rise=(t*.51+j*.5+(s>0?.22:0))%1, h=r*(.65+rise*.65);
      c.save();c.scale(s,1);c.translate(0,r*(.58-rise*.52));c.globalAlpha=sin(pi*rise)*(.45+.08*k);
      const g=c.createLinearGradient(0,0,0,-h);
      g.addColorStop(0,hue+'00');g.addColorStop(.46,hue);g.addColorStop(.68,ivory);g.addColorStop(1,col+'00');
      const edge=r*(.88+.28*rise+.12*sin(t*4+j));
      c.fillStyle=g;c.beginPath();c.moveTo(r*.12,0);
      c.bezierCurveTo(edge*1.29,-h*.07,edge*.48,-h*.53,edge,-h);
      c.bezierCurveTo(edge*.42,-h*.63,edge*1.06,-h*.13,r*.12,0);c.fill();c.restore();
    }
    c.restore();
  }

  function ripples(c,x,y,r,f,t) {
    c.save();
    for(let n=0;n<3;n++) {
      const age=(.45*t+n/3)%1;
      c.globalAlpha=sin(age*pi)*.85;
      ring(c,x,y,r*(.42+age*.86),.188,n===1?trim[f]:colors[f],4-3*age);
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
      glow(c,710,221,286,hue,.40);glow(c,223,251,200,hue,.25);
      ripples(c,224,402,147,f,t);
      aura(c,224,250,168,f,t);
      c.save();c.translate(224,244+9*sin(t*2));c.scale(2.55,2.55);cube(c,f,.46+t*.75);c.restore();
    } else {
      deck(c);
      const shade=gradient(c,0,0,0,460,'#07143465','#0a1c445e','#10143378');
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
    ripples(c,x,y,121,f,t);
    glow(c,x,y-111,144,hue,.24);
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
  // Hand-lettered capitals with an inlaid compass star and a sprouting O.
  // Inline outlines keep the sign identical on school tablets and offline.
  function wordmark(place) {
    const id='pf-'+place;
    const poly='M0 0H22Q38 0 38 17T19 35H14V49L0 51ZM14 12V24H19Q25 24 25 18T19 12Z '+
      'M41 17Q41 -2 61 -2Q81 -2 81 17V32Q81 51 61 51Q41 51 41 32ZM55 17V32Q55 39 61 39T67 32V17Q67 10 61 10T55 17Z '+
      'M85 0L100 -1V37L117 35V49H85Z M104 0H120L127 18L134 0H149L134 31V50L119 49V31Z';
    const fruits='M160 -2H194L192 12H175V20L190 19V32H175V50H160Z '+
      'M197 0H218Q236 0 236 15Q236 27 227 30L239 49L222 51L212 33V49H197ZM212 11V23H216Q222 23 222 17T216 11Z '+
      'M240 0H254V31Q254 39 260 39T266 31V0H280V32Q280 51 260 51T240 32Z '+
      'M284 0H299V50H284Z M302 0H339V13H328V50L313 49V13H302Z '+
      'M375 2L371 14Q350 7 354 16Q355 18 364 20Q380 24 376 39Q372 56 340 49L341 36Q364 43 362 35Q361 33 353 31Q337 27 340 12Q343 -5 375 2Z';
    const letters=(a,b)=>'<path d="'+poly+'" fill="'+a+'"/><path d="'+fruits+'" fill="'+b+'"/>';
    const fade=(k,c,d)=>'<linearGradient id="'+id+k+'" x2="0" y2="1"><stop stop-color="'+c+'"/><stop offset=".48" stop-color="'+c+'"/><stop offset=".5" stop-color="'+d+'"/><stop offset="1" stop-color="'+d+'"/></linearGradient>';
    return '<svg role="img" aria-label="Poly Fruits" viewBox="0 -10 422 104" xmlns="http://www.w3.org/2000/svg"><title>Poly Fruits</title><defs>'+
      fade('sea','#ecfff8','#69f4dc')+fade('sun','#fff79a','#ffba37')+'</defs>'+
      '<g transform="translate(23 25) skewX(-10) rotate(-1 192 25)" fill-rule="evenodd" stroke-linejoin="round">'+
      '<g stroke="#07132a" stroke-width="10" transform="translate(0 6)">'+letters('#096693','#a84422')+'</g>'+
      '<g stroke="#07132a" stroke-width="6">'+letters('#096693','#a84422')+'</g>'+
      '<g transform="translate(0 5)">'+letters('#1588ac','#d14c1d')+'</g>'+letters('url(#'+id+'sea)','url(#'+id+'sun)')+
      '<path d="M61 -4Q33 -6 36 -23Q56 -23 61 -4Q61 -24 86 -25Q83 -7 61 -4" fill="#7af275" stroke="#07132a" stroke-width="4"/>'+
      '<path d="M61 14L64 22L71 25L64 28L61 36L58 28L51 25L58 22Z" fill="#fff399"/>'+
      '<path d="M380 -11L383 -2L392 1L383 4L380 14L377 4L368 1L377 -2Z" fill="white"/></g></svg>';
  }
  root.PolyArt={wordmark,paint,icon,badge,colors,heroes,bosses,names,cube,rarities,rarity,rank,order};
})(typeof window==='undefined'?globalThis:window);
