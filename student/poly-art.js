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
    '#32e1c1','#367fe8','#ff8028','#ffdf47','#a4ef3b','#ca57ff'
  ];
  const pi = Math.PI, tau = 2*pi, {sin,cos} = Math;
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
    'M15 3A15 15 0 1 1 0 -15Q-6 2 15 3ZM5 -15L8 -10L15 -9L10 -5L7 0L5 -6L1 -8Z'
  ];
  let sigils;
  function icon(index) {
    const i = colors[index] ? Number(index) : 0;
    const c=colors[i], low=tint(c,-.52), hi=tint(c,.58);
    const body = [
      'M13 39L32 25H67L86 39V75L69 90H30L13 75Z',
      'M26 30L50 21L75 30L89 54L78 82L50 94L21 82L11 54Z',
      'M13 44L24 32L39 33L50 26L70 29L87 44L82 73L50 94L18 73Z',
      'M11 57L25 39L38 34L48 18L71 34L88 60L79 81L52 92L23 84Z'
    ][i%4];
    const crest = i===22 ?
      '<path d="M35 47L9 32L3 10L36 31M65 47L91 32L97 10L64 31" fill="#dfff66"/>' :
      i===23 ? '<circle cx="50" cy="31" r="27" fill="#16092b" stroke="#fcd976"/>' :
      '<path d="M48 34L42 16L52 8L64 9L63 16L54 16L55 35Z" fill="#d78136"/><path d="M46 30Q23 32 18 11Q44 8 46 30Z" fill="#8ee43f"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 100 100" style="display:block;width:100%;height:100%"><g stroke="'+ink+'" stroke-width="4" stroke-linejoin="round">'+crest+
      '<path d="'+body+'" fill="'+low+'"/><path transform="translate(6 3) scale(.88 .88)" d="'+body+'" fill="'+c+'" stroke="none"/>'+
      '<path d="M22 44L37 33L63 33L75 40L39 39L26 51Z" fill="white" opacity=".63" stroke="none"/>'+
      '<path d="M22 61L30 74L52 79L75 70L80 54L79 74L66 84H33L22 77Z" fill="'+low+'" stroke="none" opacity=".57"/>'+
      '<g transform="translate(50 58) scale(1.19)"><path fill="'+ivory+'" fill-rule="evenodd" stroke-width="2.4" d="'+glyphs[i]+'"/></g>'+
      '<path d="M78 13L81 22L89 25L81 28L78 37L75 28L67 25L75 22Z" stroke-width="2" fill="'+hi+'"/></g></svg>';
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
  function fighter(ctx,i,t,x,y,size,reverse,m,p,hit,defeat,win) {
    const [coat,accent,hair,skin]=styles[i], villain=i>=4;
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
      if(!near){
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
    if(i===0||i===2||i===4){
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
  function familiar(c,i,q,x,y,accent,scale) {
    if(i===22) {
      // Nidhogg winds forward in articulated, ridged segments.
      c.save();c.translate(x,y);c.scale(scale,scale);
      for(let j=12;j>=0;j--) {
        const v=26*sin(q*13-j*.47), d=24-j*1.3;
        c.fillStyle='#184540';c.fillRect(-18*j,v-d,25,d*2);
        c.fillStyle='#196b55';c.fillRect(-18*j,v-d,16,d*.65);
        c.fillStyle=accent;c.fillRect(-18*j,v+d-7,23,7);
        poly(c,'#caff50',-18*j,v-d,-18*j+13,v-d,-18*j-8,v-d*2);
      }
      c.translate(8,26*sin(q*13));
      poly(c,ivory,-2,-15,-41,-56,26,-18);
      poly(c,'#1a3740',-8,-30,31,-30,45,-12,79,-12,79,17,32,26,0,21);
      poly(c,'#eaff4c',1,-22,41,-9,16,-7);
      poly(c,ivory,14,-16,32,-10,18,-9);
      poly(c,ivory,52,16,64,14,60,31);
      c.restore();
    }
    if(i===23) {
      const r=(26+sin(q*pi)*33)*scale;
      c.beginPath();c.arc(x,y,r,0,tau);
      c.fillStyle='#100722';c.fill();
      ring(c,x,y,r,1,'#ffda80',3);
      c.save();c.translate(x,y);c.rotate(-.35);ring(c,0,0,r*1.6,.21,accent,5);c.restore();
      for(let j=0;j<5;j++){
        const a=q*6+j*tau/5;
        c.beginPath();c.moveTo(x+cos(a)*r,y+sin(a)*r);
        c.quadraticCurveTo(x+cos(a)*r*2,y+sin(a)*r*2,x+cos(a+.6)*r*2.1,y+sin(a+.6)*r*2.1);
        c.lineWidth=6;c.strokeStyle='#1e0b39';c.stroke();
      }
    }
  }
  function effects(c,index,m,p) {
    if(!sigils) sigils=glyphs.map(d=>new Path2D(d));
    const col=colors[index], q=Math.min(1,Math.max(0,(p-.23)/.42)), k=Math.max(0,(p-.65)/.35);
    const x=345+q*405, y=265-(m===1?125:m===3?67:12)*sin(pi*q);
    c.save();
    c.globalAlpha=Math.min(1,p*11,1-k*k);
    if(m===4){c.translate(1000,0);c.scale(-1,1);}
    c.shadowColor=col;c.shadowBlur=12;
    ring(c,237,386,64+25*sin(pi*p),.21,col,5);
    if(m===0 || m===4) {
      poly(c,col,x-186,y-20,x+36,y,x-163,y+22,x-38,y);
      poly(c,ivory,x-142,y-9,x+26,y,x-105,y+15,x-16,y);
      c.beginPath();c.arc(x-17,y,85,-1.21,1.19);c.strokeStyle=col;c.lineWidth=19;c.stroke();
      c.strokeStyle=ivory;c.lineWidth=6;c.stroke();
    } else if(m===1) {
      for(let j=0;j<7;j++){
        const b=q*5+j*tau/7;
        sigil(c,index,x+58*cos(b),y+54*sin(b),.82,b);
      }
      ring(c,x,y,66,1,col,3);
    } else if(m===2) {
      for(let j=0;j<=7*q;j++) {
        const a=329+j*59, height=(85+54*sin(j*4))*(1-k);
        poly(c,col,a-24,369,a+27,369,a+64,332-height,a+13,347-height*.72);
        poly(c,ivory,a-10,365,a+7,365,a+49,347-height);
      }
      ring(c,236,272,99,1.13,col,6);
      sigil(c,index,236,276,2.5,0);
    } else {
      const flash=sin(pi*p);
      c.shadowBlur=0; c.fillStyle='#1d0c3b';c.globalAlpha*=flash*.39;c.fillRect(0,0,1000,460);
      c.shadowBlur=10;
      c.globalAlpha=1-k;
      ring(c,259,260,132,1,col,6);
      for(let j=0;j<8;j++){
        const b=p*pi+j*tau/8;
        sigil(c,index,259+133*cos(b),260+133*sin(b),.88,0);
      }
      const thick=56*flash;
      poly(c,col,291,268-thick,x,247-thick,x,285+thick,291,268+thick);
      poly(c,ivory,291,268-thick*.35,x,240,x,285,291,268+thick*.35);
    }
    c.shadowBlur=0;
    for(let j=0;j<13;j++){
      const d=(j/13+p*3)%1;
      c.fillStyle=j%2?ivory:col;
      c.fillRect(x-d*168,y+sin(8*d+3*j)*d*73,12-d*9,12-d*9);
    }
    sigil(c,index,x,y,m===3?3:1.8,0);
    familiar(c,index,q,x,y,col,m===3?1.55:m===1?.75:1);
    if(k>0){
      ring(c,750,257,144*k,1,ivory,8*(1-k)+1);
      for(let j=0;j<19;j++){
        c.save();c.translate(750,257);c.rotate(j*tau/19);
        const r=k*(116+47*(j%3));
        poly(c,j%2?ivory:col,r-45,0,r,-10,r+65,0,r,11);
        c.restore();
      }
      sigil(c,index,750,255,3.8-k,0);
    }
    c.restore();
  }

  function paint(canvas,state={}) {
    if(canvas.width!==1000)canvas.width=1000;
    if(canvas.height!==460)canvas.height=460;
    const c=canvas.getContext('2d');
    const t=(state.time||0)/1000, m=state.move??-1;
    const p=Math.min(1,Math.max(0,state.progress||0));
    const boss=(state.boss>>>0)%bosses.length, hero=(state.hero>>>0)%heroes.length, fruit=(state.fruit>>>0)%colors.length;
    c.clearRect(0,0,1000,460);
    deck(c);
    const lunge=Math.pow(sin(pi*p),2);
    const hit=p>.63?Math.max(0,sin((p-.63)*pi/.37)):0;
    const player=m>=0&&m<4, enemy=m===4;
    fighter(c,hero,t,235+(player?(m===0?130:59)*lunge:-43*hit),389,1.06,false,player?m:-1,player?p:0,enemy?hit:0,state.lost,state.won);
    fighter(c,boss+4,t,760+(enemy?-140*lunge:46*hit),384,1.14,true,enemy?0:-1,enemy?p:0,player?hit:0,state.won,state.lost);
    if((enemy||player)&&p>0&&p<1)effects(c,enemy?[3,0,10,2,20,15,17,21][boss]:fruit,m,p);
  }
  root.PolyArt = { paint, icon, colors, heroes, bosses };
})(typeof window==='undefined'?globalThis:window);
