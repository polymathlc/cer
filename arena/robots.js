/*
 * ArenaRobots – Polymath's modular mech workshop.
 *
 * Original resolution-independent artwork. Points are in a 512x512 orthographic
 * three-quarter view. Every attachment is drawn in its own local coordinates
 * so the same model is used on a card, in the workshop and on the battlefield.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ArenaRobots = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  let sequence = 0;
  const mounts = {
    primary: [321, 321], secondary: [448, 287], rail: [348, 325], laser: [454, 280],
    rocket: [405, 174], arc: [74, 134], shield: [254, 255], armour: [133, 270],
    repair: [251, 49], barrier: [414, 376], drone: [72, 48], pulse: [275, 262],
    thruster: [48, 281], scope: [317, 174]
  };
  Object.values(mounts).forEach(Object.freeze);
  const ink = '#0b172c', deep = '#10253e', shine = '#faffff', haze = '#bbdcff';
  const palettes = [
    {lit:'#c5ffff', hi:'#5efff7', mid:'#0ad4cf', base:'#028b9a', low:'#015574', rim:'#3798be', energy:'#65fffa', glow:'#00ffee'},
    {lit:'#fff4d7', hi:'#ffb778', mid:'#ff6a41', base:'#db351b', low:'#92213c', rim:'#ff6e66', energy:'#ffdc87', glow:'#ff8139'}
  ];
  function paint(p) { return p.charAt(0) === '#' || p === 'none' ? p : 'url(#~'+p+')'; }
  const outline = (s,w) => s ? ' stroke="'+paint(s)+'" stroke-width="'+w+'"' : '';
  const path = (d,f,s,w=3,a=1) => '<path d="'+d+'" fill="'+paint(f)+'"'+outline(s,w)+(a===1?'':' opacity="'+a+'"')+'/>';
  const line = (d,s,w=2,a=1) => path(d,'none',s,w,a);
  const oval = (x,y,rx,ry,f,s,w=3,a=1) => '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+paint(f)+'"'+outline(s,w)+(a===1?'':' opacity="'+a+'"')+'/>';
  const circle = (x,y,r,f,s,w=3,a=1) => oval(x,y,r,r,f,s,w,a);
  const box = (x,y,w,h,r,f,s,sw=3,a=1) => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+paint(f)+'"'+outline(s,sw)+(a===1?'':' opacity="'+a+'"')+'/>';
  const move = (t,body) => '<g transform="'+t+'">'+body+'</g>';
  const at = (x,y,z,body) => move('translate('+x+' '+y+') scale('+z+')',body);
  const rot = (deg,x,y,body) => move('rotate('+deg+' '+x+' '+y+')',body);
  const anim = (cls,body) => '<g class="arb-'+cls+'">'+body+'</g>';
  const station = (key,body) => '<g data-part="'+key+'">'+body+'</g>';
  const series = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('');
  const stop = (c,i,a) => '<stop offset="'+(i/(a.length-1)).toFixed(3)+'" stop-color="'+c+'"/>';
  const linear = (name,colours,angle='0 0 0 1') => {
    const [x1,y1,x2,y2]=angle.split(' ');
    return '<linearGradient id="~'+name+'" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'">'+colours.map(stop).join('')+'</linearGradient>';
  };
  const radial = (name,colours,pos='.34 .14 .89') => {
    const [cx,cy,r]=pos.split(' ');
    return '<radialGradient id="~'+name+'" cx="'+cx+'" cy="'+cy+'" r="'+r+'">'+colours.map(stop).join('')+'</radialGradient>';
  };
  const light = (name,c,max) => '<radialGradient id="~'+name+'"><stop stop-color="'+c+'" stop-opacity="'+max+'"/><stop offset=".36" stop-color="'+c+'" stop-opacity="'+max*.59+'"/><stop offset="1" stop-color="'+c+'" stop-opacity="0"/></radialGradient>';
  function defs(t,body) {
    // Include just the materials a particular assembly uses.
    const mats = {
      hull:()=>radial('hull',[t.lit,t.hi,t.mid,t.base,t.low,t.rim],'.32 .05 .98'),
      shell:()=>linear('shell',[t.lit,t.hi,t.mid,t.base,t.low,t.rim],'0 0 .22 1'),
      enamel:()=>linear('enamel',[t.base,t.lit,t.mid,t.base,t.low,t.rim],'0 0 1 .1'),
      white:()=>radial('white',['#ffffff','#f2faff','#d0e0f0','#8fa7c6','#4d6188','#95aac4'],'.36 .03 .98'),
      pearl:()=>linear('pearl',['#fffffc','#e7f0ff','#c2d3e6','#7389aa','#516683','#8298af'],'0 .06 .15 1'),
      steel:()=>linear('steel',['#dbeefc','#97afc8','#6381a2','#304668','#192743','#69839d']),
      band:()=>linear('band',['#4c6283','#a7bbd8','#f6ffff','#849bb7','#334665','#14213a','#324b70','#779dbc']),
      alloy:()=>linear('alloy',['#435575','#97afcb','#e5f3ff','#54718f','#1c2c49','#3d5472','#121d37'],'0 0 1 .02'),
      gun:()=>linear('gun',['#6f88a2','#3b516e','#233750','#101c31','#0c1327','#3d526a']),
      black:()=>radial('black',['#6784a3','#394d69','#233350','#151f36','#0a1224','#293c5a'],'.38 .11 .92'),
      bezel:()=>linear('bezel',['#b8ccd9','#667994','#122039','#3c5470','#86a4c8'],'0 .1 .22 .98'),
      glass:()=>radial('glass',['#244d69','#173a5b','#0b2442','#07162e','#0c1830','#325278'],'.32 -.04 1.1'),
      glint:()=>linear('glint',['#e8ffff','#83bddd','#2a6193'],'0 .1 .04 .9'),
      lamp:()=>radial('lamp',[shine,shine,t.lit,t.energy,t.mid,t.low],'.43 .28 .83'),
      gold:()=>linear('gold',['#fff6be','#ffdc87','#f2a734','#915024','#844225','#ffc96d']),
      red:()=>linear('red',['#ffd6bd','#ff735d','#f03838','#922345','#541d3c','#f5475a']),
      mint:()=>radial('mint',['#e4fff2','#57ffc6','#00cba3','#008580','#137e77']),
      jade:()=>linear('jade',['#f6fff7','#75fbea','#21cec3','#008da2','#0a5f83','#47ada6']),
      violet:()=>linear('violet',['#fff1ff','#cea5ff','#9e73ff','#6744d1','#452184','#9d7cf9']),
      clear:()=>radial('clear',['#e4fcff','#81defb','#36bddd','#1176af','#49d7ff'],'.35 .19 .83'),
      glow:()=>light('glow',t.glow,.86), shadow:()=>light('shadow','#020912',.85),
      aqua:()=>light('aqua','#4bfaff',.85), amber:()=>light('amber','#ffac2d',.86),
      ion:()=>light('ion','#bc8aff',.9), green:()=>light('green','#77ffb0',.88),
      flare:()=>light('flare','#ffffff',1)
    };
    return '<defs>'+Object.keys(mats).filter(k=>body.includes('url(#~'+k+')')).map(k=>mats[k]()).join('')+'</defs>';
  }

  // Small mechanical fittings shared across assemblies.
  function bolt(x,y,r=3) {
    return circle(x,y,r,ink,'#a3bed2',.9)+circle(x-.1,y-.5,r*.63,'steel')+line('M'+(x-r*.34)+' '+(y-r*.22)+'l'+(r*.6)+' '+(r*.4),deep,.9);
  }
  function glow(x,y,r,c='glow',sy=1) { return oval(x,y,r,r*sy,c); }
  function rivets(points,r) { return points.map(([x,y])=>bolt(x,y,r)).join(''); }
  function wheel(x,y,r,t,mini,active=false) {
    if(mini) return oval(x,y,r*.77,r,'band',ink,3)+oval(x,y,r*.54,r*.74,ink)+oval(x,y,r*.33,r*.44,active?'lamp':'steel');
    return move('translate('+x+' '+y+') rotate(12) scale(.77 1)',
      circle(0,0,r,'gun',ink,3)+circle(0,0,r*.87,'bezel',deep,1.8)+
      circle(0,0,r*.72,'black',ink,2)+circle(0,0,r*.53,'band',ink,1.4)+
      circle(0,0,r*.4,active?'lamp':'gun',deep,2)+
      (mini?'':series(6,i=>rot(i*60,0,0,box(-r*.075,-r*.88,r*.15,r*.1,.7,i%2?t.hi:haze))))+
      (active?anim('breathe',glow(0,0,r*.74)):circle(0,0,r*.19,'steel')));
  }

  function boot(t,mini,plated) {
    const sole='M-61 -18Q-63 -38 -42 -44C-13 -51 38 -37 64 -19Q75 -10 70 8Q67 20 40 27C13 37 -34 21 -54 8Q-64 2 -61 -18Z';
    const upper='M-57 -21Q-58 -47 -40 -54Q-25 -62 0 -54C28 -47 61 -37 68 -19Q73 -7 63 2Q37 21 4 14Q-20 9 -46 -3Q-57 -8 -57 -21Z';
    if(mini) return path(sole,'gun',ink,4)+path(upper,'hull',ink,3.5)+
      path('M-18 -44Q11 -54 51 -32Q68 -24 68 -13Q69 -2 47 6Q18 15 -8 1Q-12 -2 -11 -19Q-11 -33 -18 -44Z',plated?'gold':'white',ink,3)+
      line('M13 -30L41 -22',ink,10)+line('M19 -28L37 -22',t.energy,4)+line('M-42 -20L-28 -18',t.energy,5);
    return path(sole,'gun',ink,4)+line('M-55 0Q-31 16 6 23Q32 29 64 11','#758ba6',2)+
      (mini?'':series(5,i=>line('M'+(-43+i*13)+' '+(6+i*3.6)+'l-.6 8',ink,3)))+
      path(upper,'hull',ink,3.5)+line('M-54 -31Q-52 -53 -28 -54Q-12 -55 14 -46',shine,3,.75)+
      path('M-18 -44Q11 -54 51 -32Q68 -24 68 -13Q69 -2 47 6Q18 15 -8 1Q-12 -2 -11 -19Q-11 -33 -18 -44Z',plated?'gold':'white',ink,2.8)+
      line('M-9 -38Q21 -46 53 -25',shine,3,.85)+
      path('M10 -33Q27 -34 47 -25Q52 -22 48 -20L34 -15Q29 -13 23 -16L8 -26Q3 -32 10 -33Z','gun',deep,1.5)+
      line('M19 -28L37 -22',t.energy,3)+
      box(-46,-27,22,16,6,'gun',deep,2)+line('M-40 -20L-30 -18',t.energy,3)+
      (mini?'':rivets([[-51,-34],[-18,-3],[2,2],[56,-10]],2.2));
  }
  function leg(t,mini,plated) {
    if(mini) return box(-39,-114,62,79,23,'alloy',ink,4)+boot(t,true,plated);
    return box(-39,-114,62,79,23,'alloy',ink,3.5)+
      box(-42,-82,70,44,17,'gun',ink,3)+
      line('M-37 -66L18 -56','#8295ae',3)+
      path('M-39 -95Q-45 -114 -23 -120Q6 -124 26 -110Q40 -94 33 -69Q31 -53 12 -50Q-7 -47 -29 -60Q-38 -67 -39 -95Z','pearl',ink,3)+
      path('M1 -103Q13 -112 29 -100Q40 -90 34 -72Q27 -58 7 -61Q-1 -63 -3 -76Q-5 -91 1 -103Z','hull',ink,2)+
      wheel(-25,-84,17,t,mini)+boot(t,mini,plated);
  }
  function hull(t,mini,chassis) {
    if(mini) return oval(245,311,78,51,'gun',ink,5)+
      path('M147 227C158 193 206 181 255 187Q311 190 335 215Q354 238 340 286Q337 314 296 330Q246 358 178 317Q148 298 146 254Q144 239 147 227Z','hull',ink,5)+
      path('M176 232Q207 239 252 238Q311 240 336 221Q349 228 348 244Q342 265 317 276Q281 291 249 284Q199 277 182 259Q172 247 176 232Z','white',ink,3)+
      wheel(271,259,chassis===3?34:29,t,true,true);
    return box(171,289,135,73,30,'gun',ink,4)+
      path('M172 300Q158 325 178 345Q202 368 260 366Q301 364 312 343Q322 324 309 310Z','gun',ink,3)+
      line('M183 339Q248 371 301 342','steel',5)+
      wheel(195,331,20,t,mini)+
      path('M147 227C158 193 206 181 255 187Q311 190 335 215Q354 238 340 286Q337 314 296 330Q246 358 178 317Q148 298 146 254Q144 239 147 227Z','black',ink,5)+
      path('M171 236Q201 216 267 221Q329 213 342 238Q357 267 335 305Q327 318 298 329Q272 338 241 330Q204 319 179 295Q158 271 171 236Z','hull',ink,3)+
      path('M176 232Q207 239 252 238Q311 240 336 221Q349 228 348 244Q342 265 317 276Q281 291 249 284Q199 277 182 259Q172 247 176 232Z','white',ink,3)+
      path('M202 293Q218 294 240 307Q270 323 318 304Q311 317 289 323Q244 338 211 310Z','gun',ink,2.5)+
      line('M280 312Q299 310 312 305',t.energy,3)+
      (mini?'':rivets([[204,274],[329,274],[321,297],[223,311]],2.1))+
      wheel(271,259,chassis===3?34:29,t,mini,true);
  }
  function shoulder(t,mini,chassis) {
    const shell=[
      'M-57 -9Q-53 -38 -21 -48Q19 -57 43 -30Q56 -16 49 9Q42 30 15 39Q-17 48 -41 30Q-61 14 -57 -9Z',
      'M-63 -4Q-56 -38 -31 -48Q16 -62 45 -38Q65 -21 56 7Q45 39 10 45Q-25 52 -54 27Q-66 15 -63 -4Z',
      'M-66 -6Q-62 -42 -34 -50Q10 -65 43 -39Q70 -18 60 17Q55 37 23 45Q-13 53 -51 31Q-70 20 -66 -6Z',
      'M-68 -5Q-66 -43 -38 -54Q7 -67 42 -46Q65 -32 62 -3Q65 28 40 41Q4 56 -38 40Q-71 26 -68 -5Z'
    ][chassis];
    return oval(0,12,54,45,'black',ink,4)+
      path(shell,'hull',ink,4)+
      path('M-47 -23Q-20 -54 24 -36Q55 -24 47 2Q42 17 22 21Q-4 24 -34 3Q-54 -10 -47 -23Z','white',ink,2.8)+
      path('M-27 -31Q-5 -39 19 -29Q36 -21 39 -9Q41 -2 33 0Q24 3 17 -6Q1 -23 -27 -23Q-35 -25 -27 -31Z','gun',ink,1.5)+
      line('M-11 -29Q9 -28 23 -15',t.energy,3)+
      line('M-43 -33Q-18 -52 17 -43',shine,3.3,.85)+
      line('M-20 29Q9 46 36 27',t.rim,3)+
      wheel(-38,6,19,t,mini)+
      (mini?'':rivets([[-25,-16],[36,10],[11,33]],2.5));
  }
  function arm(t,mini,chassis) {
    if(mini) return box(-32,3,72,81,24,'alloy',ink,4)+shoulder(t,true,chassis);
    return rot(-15,0,0,box(-37,3,72,81,26,'alloy',ink,4)+
      series(3,i=>box(-36,34+i*10,73,8,4,'gun',ink,1.6))+
      wheel(-15,64,29,t,mini))+
      shoulder(t,mini,chassis);
  }

  // Helmet profiles: short swept scout, dome, deep-cowl defender, heavy tank.
  function helmet(t,mini,chassis,style,gun) {
    // The ear cartridge keeps the blaster signature even with both weapons fitted.
    const port=move('translate(153 172) rotate(-11) scale(.81 1)',
      circle(0,0,20,'band',ink,2.5)+circle(0,0,15,'black',ink,2)+
      (gun===0?circle(0,0,10,'lamp'):
        gun===1?circle(0,-6.5,5.7,'lamp')+circle(0,6.5,5.7,'lamp'):
        gun===2?series(3,i=>line('M-6 '+(-7+7*i)+'h12',t.energy,4.4)):
        series(3,i=>rot(120*i,0,0,circle(0,-8,5,'lamp'))))+
      (mini?'':anim('breathe',glow(0,0,20))));
    const shell=[
      'M141 163C138 122 181 92 242 92C310 91 349 121 350 164Q353 206 312 224C273 243 199 236 166 209Q141 190 141 163Z',
      'M143 162C141 109 179 79 237 79C303 79 342 111 347 159C350 205 326 227 274 235Q211 243 165 209Q140 188 143 162Z',
      'M136 158C138 102 173 85 231 83C290 82 337 99 349 146Q358 187 334 213Q310 240 256 239Q192 236 154 206Q134 188 136 158Z',
      'M133 154Q134 108 168 93C203 76 281 79 318 97Q349 113 351 146Q355 186 334 210Q304 239 257 238C192 238 138 214 133 154Z'
    ][chassis];
    const visor=[
      'M191 164C192 153 202 146 215 149Q281 160 329 138Q341 135 345 151Q354 178 329 202Q309 220 260 222Q224 221 208 206Q192 186 191 164Z',
      'M195 169C194 147 213 146 233 146Q288 146 320 134Q342 129 345 150C350 191 321 217 266 221Q204 225 195 169Z',
      'M196 164Q192 146 211 145Q267 151 319 134Q344 128 346 150C353 193 326 216 277 221Q232 227 213 205Q201 191 196 164Z',
      'M193 163Q190 144 210 143Q277 146 324 130Q342 125 346 147Q350 185 327 202Q306 219 261 221Q228 221 211 202Q197 187 193 163Z'
    ][chassis];
    const stripe=[
      'M183 111Q221 91 266 101Q291 106 308 124Q286 134 269 132C246 112 227 110 183 111Z',
      'M172 109Q185 89 223 87Q275 83 301 128Q282 137 261 136Q240 95 207 96Q191 96 172 109Z',
      'M162 119Q175 91 212 91Q261 85 294 130Q279 135 258 135Q224 88 162 119Z',
      'M161 115Q180 91 210 91Q270 87 303 122Q289 132 252 133Q227 102 161 115Z'
    ][chassis];
    const antenna=[
      path('M151 175Q123 174 116 154Q104 125 91 110Q80 94 97 97Q127 106 151 135Q163 152 151 175Z','hull',ink,4)+
      line('M98 105Q126 119 140 142',shine,3.2,.77)+line('M114 128Q127 143 130 160',t.low,5)+
      line('M115 126Q127 141 131 156',t.energy,2.6)+anim('blink',glow(105,114,16)),
      rot(-20,147,166,box(134,98,21,67,9,'alloy',ink,3)+box(139,71,11,60,5,'band',ink,3)+
       box(135,85,19,24,8,'hull',ink,2.6)+circle(144.5,76,12,'gun',ink,3)+
       circle(144.5,75,8,'lamp',ink,1.4)+anim('blink',glow(144,75,24))),
      move('translate(121 135) rotate(-28)',box(-6,-6,14,60,6,'alloy',ink,3)+
        path('M-29 -17C-25 13 -11 24 3 24Q26 23 30 -17Z','hull',ink,3)+
        oval(0,-15,30,13,'pearl',ink,3)+oval(0,-15,23,9,'gun',deep,2)+
        box(-4,-30,8,22,4,'band',ink,2)+circle(0,-30,7,'lamp',ink,2)+anim('blink',glow(0,-31,16)))
    ][style];
    const eye=(x,y,s,lean)=>move('translate('+x+' '+y+') rotate('+lean+') scale('+s+')',
      glow(0,0,29,'glow',1.08)+box(-10,-17,20,34,10,t.energy)+box(-6,-14,12,25,6,shine)+
      oval(0,-9,9,6,'flare')+(mini?'':line('M-6 19Q0 22 7 18',t.energy,1.5,.5)));
    if(mini) return path(shell,'white',ink,5)+path(stripe,'hull',t.base,1.6)+
      path('M179 177Q224 252 320 211Q301 243 243 239Q192 232 179 177Z','shell',ink,2.7)+
      (chassis>=2?path('M156 133Q180 102 216 121Q250 144 307 120Q345 105 353 137Q340 130 322 140Q267 161 211 152Q194 150 185 167Q175 149 156 133Z','shell',ink,3):'')+
      path(visor,'glass',ink,5)+line('M213 163Q228 158 242 160',shine,4,.65)+
      glow(247,185,30)+glow(309,176,29)+
      line('M245 176L248 194',shine,17)+line('M310 168L308 185',shine,16)+
      antenna+oval(154,171,34,40,'shell',ink,4)+oval(153,171,23,29,'white',ink,2)+port;
    return oval(240,226,108,37,'shadow')+
      oval(312,152,36,40,'gun',ink,4)+
      path(shell,'white',ink,4.5)+
      path(stripe,'hull',t.base,1.2)+
      line('M204 105Q234 101 252 119',shine,3,.8)+
      (chassis===2||chassis===3?
        path('M156 133Q180 102 216 121Q250 144 307 120Q345 105 353 137Q340 130 322 140Q267 161 211 152Q194 150 185 167Q175 149 156 133Z','shell',ink,3)+line('M210 132Q258 157 320 124',shine,3,.78)
        :line('M160 133Q180 113 200 123Q244 146 306 130Q320 122 329 114','#597e9b',2.6,.7))+
      line('M158 124Q171 101 206 96',shine,3,.9)+
      path('M177 160Q178 189 199 210Q227 235 271 230Q299 226 318 215Q312 238 271 242Q220 247 181 217L159 193Z','hull',ink,3)+
      path(visor,'bezel',ink,4)+
      move('translate(270 178) scale(.923 .84) translate(-270 -178)',path(visor,'glass',ink,3.5))+
      path('M209 164Q210 153 228 155Q286 159 327 143Q337 140 339 153Q343 161 329 157Q295 153 234 173Q207 184 209 164Z','glint',null,0,.4)+
      line('M215 162Q228 159 241 160',shine,3.3,.65)+
      line('M249 160Q258 159 264 159',shine,2,.5)+
      line('M231 204Q253 218 294 209',t.rim,2,.6)+
      anim('eyes',eye(247,185,1,-7)+eye(309,176,.89,4))+
      (mini?'':path('M273 195Q278 198 284 193','none',t.energy,2.4)+
        series(3,i=>line('M'+(244+i*11)+' 231l6 4',deep,3))+
        rivets([[212,220],[317,123],[191,137]],2.1))+
      antenna+
      move('translate(159 171) rotate(-12) scale(.83 1)',
        oval(0,0,42,43,'gun',ink,3.5)+circle(-5,0,38,'shell',ink,3)+
        circle(-7,-1,29,'white',deep,3)+circle(-7,-1,22,'band',ink,2.5)+
        rivets([[-7,-27],[-7,24],[-32,-1],[18,-1]],2.4))+port;
  }

  // Local X is the bore axis. Elliptical end-caps retain volume when tilted.
  function barrel(x,y,length,r,mat,lit,mini) {
    const a=x+length, u=r*.61;
    if(mini) return box(x-u,y-r,length+u,r*2,r*.4,mat,ink,3)+
      oval(a,y,u,r,'band',ink,2.6)+oval(a+.7,y,u*.66,r*.68,lit?'lamp':ink,ink,2)+
      (lit?glow(a+1,y,r*1.3):'');
    return box(x-u,y-r,length+u,r*2,r*.4,mat,ink,2.6)+
      line('M'+x+' '+(y-r*.74)+'h'+(length-1),shine,1.6,.58)+
      oval(a,y,u,r,'band',ink,2.7)+oval(a+.7,y,u*.8,r*.81,'gun',deep,1.4)+
      oval(a+1,y,u*.51,r*.52,lit?'lamp':ink,ink,1.4)+
      (mini?'':line('M'+(a-2)+' '+(y-r*.7)+'q'+(r*.38)+' 1 '+(r*.47)+' '+(r*.56),shine,1.4,.74))+
      (lit?anim('breathe',glow(a+1,y,r*1.32,'glow',1.1)):'');
  }
  function starterGun(t,mini,gun) {
    const body=mini?box(-133,-35,91,71,29,'shell',ink,3)+box(-103,-35,45,70,16,'pearl',ink,3):box(-133,-35,91,71,30,'gun',ink,4)+
      box(-127,-33,66,66,23,'shell',ink,3)+
      box(-102,-36,43,72,19,'pearl',ink,3)+
      line('M-105 -28H-83',shine,3,.8)+wheel(-110,3,14,t,mini,true)+
      box(-84,-29,38,58,13,'band',ink,2.5);
    let bore;
    if (gun===0) bore=barrel(-55,0,54,24,'gun',true,mini)+
      box(-63,-23,26,46,7,'shell',ink,2)+box(-54,-14,9,27,4,'band',deep,2)+
      line('M-30 -14v20',t.energy,3)+anim('cell',oval(0,0,7,14,shine));
    if (gun===1) bore=barrel(-53,-14,49,14,'gun',true,mini)+barrel(-56,14,56,14,'gun',true,mini)+
      box(-65,-31,32,62,12,'shell',ink,2.5)+series(3,i=>line('M-56 '+(-14+i*13)+'h13',ink,5))+
      anim('laser-a',glow(-3,-14,17,'flare'))+anim('laser-b',glow(1,14,17,'flare'));
    if (gun===2) bore=barrel(-51,0,48,17,'black',true,mini)+
      series(3,i=>box(-63+i*14,-28+i*2,11,56-i*4,5,i===1?'white':'shell',ink,2.2))+
      series(2,i=>line('M'+(-50+i*14)+' -14v23',t.energy,3))+
      anim('ion-band',oval(-52,0,10,30,'flare'));
    if (gun===3) bore=barrel(-59,0,50,25,'gun',false,mini)+
      box(-64,-29,25,58,9,'shell',ink,2.4)+
      move('translate(-9 0) scale(.63 1)',anim('volt',
        series(3,i=>rot(i*120,0,0,circle(0,-12,7.4,'lamp',ink,2)))))+
      anim('blink',glow(-8,0,29));
    return body+bore+(mini?'':rivets([[-91,-23],[-89,23],[-72,19]],2.2));
  }
  // Attachments
  // Rail cannon. Paired electromagnets accelerate a moving charge along the
  // central bore. The two shoes and their return springs are separate pieces.
  function rail(t,mini) {
    const shoe=(y)=>move('translate(-130 '+y+')',
      box(-19,-10,139,20,8,'gun',ink,2.3)+
      box(-20,-10,36,20,6,'gold',ink,2.2)+
      box(11,-11,76,21,5,'pearl',ink,2.2)+
      box(84,-12,27,24,7,'gold',ink,2.2)+
      box(21,-6,55,9,4,ink)+line('M25 -2H71',t.energy,3)+
      anim('charge',oval(30,-2,14,8,'flare'))+
      (mini?'':rivets([[3,-1],[96,-1]],2.4)));
    return rot(10,0,0,
      box(-172,-39,77,78,26,'black',ink,4)+
      box(-162,-40,50,80,17,'shell',ink,3)+
      wheel(-149,1,15,t,mini,true)+
      anim('rail',
        barrel(-127,0,125,18,'band',false,mini)+
        box(-118,-16,92,33,9,'glass',ink,2.3)+
        line('M-109 -1H-29',t.mid,11)+line('M-109 -3H-32',shine,3.5)+
        anim('charge',glow(-94,-1,25,'glow',.68))+
        series(5,i=>box(-117+i*17,-16,7,33,3,'alloy',ink,1.5))+
        shoe(-27)+shoe(27)+
        barrel(-23,0,23,24,'gun',true,mini)+
        oval(.5,0,15,24,'none','gold',3.4)+
        anim('blink',glow(1,0,34)+oval(1,0,7,12,shine)))+
      (mini?'':line('M-158 -27V-32Q-155 -37 -149 -37',shine,2.5)));
  }
  function laser(t,mini) {
    const optic=(x,y,cls)=>move('translate('+x+' '+y+')',
      barrel(-104,0,81,16,'band',false,mini)+
      box(-89,-19,35,38,10,'gun',ink,2.2)+
      series(3,i=>box(-85+9*i,-15,5,30,2,'red',ink,1))+
      barrel(-48,0,46,20,'white',false,mini)+
      box(-36,-20,14,40,5,'red',ink,1.8)+
      oval(-2,0,8,13,'red',ink,1.3)+oval(0,0,4,8,'#ffede4')+
      anim(cls,glow(2,0,28,'amber')+glow(0,0,14,'flare')+
        line('M2 0H45','#ff452c',5,.52)+line('M2 0H45','#fff3c8',2.2)+glow(45,0,9,'amber')));
    return rot(13,0,0,
      box(-155,-42,82,88,28,'black',ink,4)+
      box(-151,-39,52,83,20,'shell',ink,3)+
      box(-146,-23,30,50,11,'gun',deep,2.5)+
      series(3,i=>line('M-137 '+(-13+i*14)+'h11','#ff9770',4))+
      optic(-12,-21,'laser-a')+optic(0,21,'laser-b')+
      box(-113,-47,24,95,8,'pearl',ink,2.5)+
      wheel(-102,2,14,t,mini,true)+
      (mini?'':rivets([[-101,-34],[-101,36]],2.6)));
  }
  function rocket(t,mini) {
    const bay=(x,y,cls)=>move('translate('+x+' '+y+')',
      oval(-2,0,16,22,'band',ink,2.5)+oval(0,0,13.5,18.4,'gun',ink,2.5)+
      oval(1,0,11,15,ink)+anim(cls,
        path('M0 -13H8Q17 -11 17 0Q17 11 8 13H0C-10 12 -10 -12 0 -13Z','pearl',ink,1.6)+
        path('M8 -13Q22 -11 30 -3Q33 0 30 3Q20 12 8 13C-1 11 -1 -11 8 -13Z','red',ink,1.6)+
        line('M9 -8Q17 -9 22 -4',shine,2,.76)+
        (mini?'':line('M6 10Q10 11 15 9','#ffb599',1.2))));
    return rot(9,0,0,box(-120,24,68,65,17,'alloy',ink,3)+
      box(-148,-43,124,90,23,'gun',ink,4)+
      box(-139,-53,140,104,26,'shell',ink,3.6)+
      path('M-122 -43Q-113 -57 -98 -58H1Q16 -58 24 -45L-85 -34Q-119 -19 -122 -43Z','white',ink,2.5)+
      line('M-99 -51H-5',shine,2.5)+
      box(-114,-18,64,53,11,'pearl',ink,2.6)+
      series(3,i=>line('M'+(-98+i*13)+' 19l9 -20',ink,7))+
      box(-64,-58,98,115,30,'gun',ink,3.4)+
      box(-48,-58,91,115,28,'pearl',ink,3.4)+
      box(-40,-51,78,102,25,'black',ink,2.4)+
      bay(-18,-23,'missile-a')+bay(15,-23,'missile-b')+
      bay(-18,23,'missile-b')+bay(15,23,'missile-a')+
      (mini?'':rivets([[-49,-44],[-51,42],[-102,-10],[-65,25]],2.5))+
      box(-82,-39,12,10,4,ink)+anim('blink',circle(-76,-34,3.5,'#ff844e')+glow(-76,-34,16,'amber')));
  }
  function arc(t,mini) {
    const wind=(i)=>move('translate(0 '+(i*18+16)+')',
      oval(0,0,43,17,'violet',ink,2.8)+oval(0,-4,39,11,'black',ink,1.5)+
      line('M-34 4Q0 19 34 4','#e7bdff',3));
    const spark=(d)=>line(d,'#ad6cff',7,.72)+line(d,'#fcf6ff',2.1);
    return rot(-13,0,0,
      box(-34,87,66,75,17,'alloy',ink,3.5)+
      path('M-44 78Q-45 52 0 50Q44 50 44 77L41 99Q39 117 0 117Q-38 117 -42 98Z','enamel',ink,3.2)+
      oval(0,76,44,18,'band',ink,3.5)+
      box(-20,-6,40,84,10,'alloy',ink,2.5)+
      series(4,i=>wind(3-i))+
      box(-14,-8,28,23,8,'alloy',ink,2)+
      oval(0,0,33,26,'violet',ink,3)+oval(0,-5,29,17,'violet',deep,2)+
      line('M-19 -9Q-10 -21 6 -17',shine,3)+
      anim('breathe',glow(0,-6,53,'ion')+oval(4,-3,11,6,'flare'))+
      anim('arc-a',spark('M-17 -19Q-35 -35 -49 -23Q-55 -18 -51 0Q-66 3 -61 16Q-47 28 -35 49'))+
      anim('arc-b',spark('M23 -14Q45 -19 47 -3Q48 5 58 13Q68 23 52 39Q45 43 39 55'))+
      (mini?'':rivets([[-29,96],[29,96]],2.4)));
  }

  // A full sphere projects from a low emitter ring beneath the robot.
  function shield(t,mini,card) {
    const ring=(d,w)=>line(d,'#76edff',w,.69)+line(d,shine,w*.35,.94);
    const base=move('translate(0 196)',
      oval(0,0,117,26,'gun',ink,3)+oval(0,-10,115,24,'band',ink,3)+
      oval(0,-11,101,18,'glass',deep,2)+oval(0,-11,89,13,'none','#3dfbff',4)+
      anim('breathe',glow(0,-17,135,'aqua',.29))+
      series(7,i=>box(-85+i*27,7-Math.pow(i-3,2)*.7,12,6,3,shine)));
    return (card?base:'')+
      anim('bubble',
        oval(0,0,233,221,'clear','#62e6ff',6,card?.52:.085)+
        oval(0,0,231,220,'none','#59e4ff',3.3,.81)+
        oval(0,0,225,214,'none','#92ffff',2,.27)+
        path('M-217 -64C-190 -172 -74 -220 17 -210C110 -204 157 -166 183 -132C115 -182 -120 -190 -217 -64Z','#85faff',null,0,card?.41:.16)+
        ring('M-203 -103Q-173 -162 -101 -198M-84 -204Q-64 -212 -40 -213M169 140Q194 112 207 78',5)+
        line('M-192 -83Q-154 -146 -115 -158',shine,8,.39)+
        line('M-96 -168L-77 -176',shine,6,.53)+
        anim('orbit',glow(-227,0,26,'aqua')+glow(228,0,26,'aqua')+
          oval(-230,0,5,14,shine)+oval(230,0,5,14,shine)))+
      (card?
        move('translate(0 16) scale(.8)',
          oval(0,97,100,27,'aqua')+
          box(-83,-45,165,102,33,'enamel',ink,6)+
          oval(0,-45,83,36,'pearl',deep,5)+oval(0,-47,63,27,'glass',ink,4)+
          oval(0,-50,49,17,'lamp',deep,3)+anim('breathe',glow(0,-60,128,'aqua',.61))+
          box(-54,1,108,31,14,'gun',ink,4)+line('M-36 16H36','#65ffff',10)+
          series(3,i=>anim('rise-'+i,oval(0,-99,68+i*10,24+i*3,'none','#baffff',4,.8))))
        :'');
  }
  function armour(t,mini) {
    return path('M-78 -7Q-78 -50 -36 -64Q10 -81 56 -49Q81 -32 79 1Q76 37 45 56Q9 77 -46 55Q-77 40 -78 -7Z','black',ink,4)+
      path('M-75 -11Q-69 -57 -22 -65C17 -72 62 -46 70 -16Q86 38 33 53Q0 65 -46 43Q-75 28 -75 -11Z','gold',ink,3.4)+
      path('M-65 -21Q-53 -54 -21 -57C14 -63 43 -42 57 -25Q71 -2 58 14Q51 24 20 20Q-7 17 -20 5Q-35 -8 -56 -3Q-70 2 -65 -21Z','white',ink,2.7)+
      path('M-32 -43Q-6 -55 23 -36Q42 -22 45 -13Q48 -3 37 -2Q19 -4 10 -12Q-12 -25 -29 -25Q-51 -27 -32 -43Z','gun',ink,2.4)+
      series(3,i=>anim('plate-'+i,line('M'+(-25+i*17)+' '+(-34+i*6)+'l6 -5',t.energy,5)))+
      line('M-51 -43Q-32 -65 3 -55',shine,3.2,.85)+
      path('M-56 11Q-40 5 -17 22Q1 35 31 35Q49 36 34 45Q-5 57 -51 32Q-67 21 -56 11Z','shell',ink,2.3)+
      wheel(-49,12,20,t,mini,false)+(mini?'':rivets([[-43,-19],[36,-34],[53,8],[32,30],[-10,37]],3));
  }
  function repair(t,mini) {
    const cross=(x,y,s,c)=>at(x,y,s,path('M-6 -14Q-6 -18 -2 -18H2Q6 -18 6 -14V-6H14Q18 -6 18 -2V2Q18 6 14 6H6V14Q6 18 2 18H-2Q-6 18 -6 14V6H-14Q-18 6 -18 2V-2Q-18 -6 -14 -6H-6Z',c));
    return anim('hover',
      glow(0,32,51,'green',.6)+oval(0,33,35,12,'mint',ink,2.5)+
      anim('breathe',oval(0,34,21,7,shine)+glow(0,37,42,'green',.48))+
      box(-58,-18,116,43,18,'jade',ink,3)+
      box(-66,-11,132,29,14,'gun',ink,3)+
      series(2,i=>move('translate('+(i?-50:50)+' 0)',box(-11,-15,22,30,9,'pearl',ink,2.5)+line('M0 -8V5','#34ddb3',5)))+
      oval(0,0,43,40,'white',ink,3.5)+oval(0,0,34,32,'gun',ink,3)+oval(0,0,28,26,'mint',ink,2)+
      cross(0,0,1.05,shine)+anim('blink',glow(0,0,38,'green'))+
      (mini?'':rivets([[0,-36],[0,36]],2))+
      anim('rise-0',cross(-52,-29,.47,'#82ffd0'))+anim('rise-1',cross(47,-19,.52,'#a4ffcc'))+anim('rise-2',cross(-38,-21,.31,'#84ffd7')));
  }
  function barrier(t,mini) {
    const edge='M-71 -52Q-69 -68 -54 -69Q-29 -68 -9 -84Q0 -90 10 -84Q35 -67 52 -68Q67 -68 70 -51C75 10 58 62 9 90Q-1 96 -11 89C-55 61 -75 6 -71 -52Z';
    return rot(10,0,0,move('scale(.88 1)',
      path(edge,'bezel',ink,4)+
      at(3,-1,.94,path(edge,'gold',deep,3))+
      at(4,-1,.83,path(edge,'glass',ink,3))+
      at(4,-1,.78,path(edge,'clear','#8cefff',3,.8))+
      path('M5 -66Q29 -53 50 -53Q58 -11 24 35Q36 9 26 -12Q10 -28 5 -66Z',shine,null,0,.19)+
      line('M-38 -38Q-12 -38 4 -49Q20 -36 42 -38M-39 -25Q-42 21 3 54Q36 30 39 -22','#94fcff',3,.78)+
      anim('ward',at(4,-1,.74,path(edge,'none',shine,4)))+
      circle(2,-6,29,'gun',ink,3)+circle(2,-6,23,'gold',ink,2)+circle(2,-6,16,'lamp',ink,2)+
      anim('blink',glow(3,-6,44,'aqua')+circle(2,-6,7,shine))+
      (mini?'':rivets([[-57,-51],[58,-52],[5,76]],3))));
  }

  function drone(t,mini) {
    const rotor=(x,y)=>move('translate('+x+' '+y+')',
      box(-31,-5,62,19,8,'gun',ink,2.5)+oval(0,0,32,14,'shell',ink,2.6)+
      oval(0,0,24,9,'glass',ink,2)+
      move('scale(1 .4)',anim('rotor',series(3,i=>rot(i*120,0,0,
        path('M-3 0Q-8 -14 0 -21Q8 -24 9 -15L4 0Z','pearl')))))+
      oval(0,-2,6,4,'lamp',ink,1.5)+anim('breathe',glow(0,17,21,'glow',.65)));
    return anim('fly',rot(8,0,0,
      box(-63,-12,124,24,10,'alloy',ink,3)+
      rotor(-55,-3)+rotor(54,-10)+
      oval(-2,22,29,19,'gun',ink,3)+
      barrel(1,34,19,8,'band',true,mini)+
      path('M-42 2Q-42 -30 -7 -36Q33 -42 44 -12Q53 9 34 23Q14 38 -20 28Q-42 23 -42 2Z','white',ink,3.5)+
      path('M-36 -10Q-19 -36 9 -29Q23 -27 32 -19Q-5 -21 -24 -7Q-35 -1 -36 -10Z','hull',ink,1.8)+
      oval(12,5,30,20,'glass',ink,3)+circle(14,4,15,'bezel',ink,2)+circle(15,4,11,'lamp',ink,1.7)+
      anim('blink',glow(15,4,28)+circle(15,3,5,shine))+
      (mini?'':rivets([[-29,7],[-21,17]],2.5))));
  }
  function pulse(t,mini) {
    const ray=(d)=>line(d,'#be83ff',9,.65)+line(d,shine,3.5);
    return rot(-12,0,0,move('scale(.88 1)',
      circle(-5,2,70,'gun',ink,4)+circle(0,0,67,'pearl',ink,3.5)+
      circle(0,0,59,'violet',ink,3)+circle(1,0,50,'glass',ink,3)+
      series(6,i=>rot(i*60,0,0,box(-12,-65,24,19,6,'band',ink,2.5)+line('M-5 -54L5 -54','#e8baff',4)))+
      circle(0,0,34,'violet',ink,2.5)+circle(0,0,26,'black',ink,2.5)+
      anim('breathe',glow(0,0,59,'ion'))+
      ray('M-40 0H-20Q-15 0 -13 -8L-8 -21Q-4 -30 -2 -20L6 22Q8 28 12 17L16 5Q17 0 23 0H39')+
      anim('wave-a',circle(0,0,64,'none','#d3b0ff',4))+
      anim('wave-b',circle(0,0,65,'none','#eec8ff',3))));
  }
  function thruster(t,mini) {
    const nozzle=(x,y,s,cls)=>at(x,y,s,
      anim(cls,
        path('M-25 -7Q-31 25 -10 66Q-2 83 4 70C22 41 31 5 24 -7Z','clear',null,0,.81)+
        path('M-16 0Q-16 26 -4 51Q0 60 5 49Q19 18 16 -6Z','#a0ffff')+
        path('M-10 0Q-10 24 0 39Q10 18 10 0Z',shine)+glow(0,18,36,'aqua',1.46))+
      box(-30,-42,60,43,12,'alloy',ink,2.6)+oval(0,-2,30,10,'gun',ink,2.5)+
      oval(0,0,21,5,'#a6ffff')+glow(0,2,29,'aqua',.58)+
      box(-37,-113,74,97,29,'enamel',ink,4)+
      box(-35,-133,70,69,32,'white',ink,3)+
      path('M-34 -98Q-5 -85 34 -98L34 -64Q-3 -54 -34 -65Z','gun',ink,2.6)+
      series(3,i=>box(-20+i*15,-84,8,16,3,'lamp',ink,1.4))+
      line('M-24 -111Q-18 -129 -3 -127',shine,3)+
      (mini?'':rivets([[-21,-45],[22,-44]],2.2)));
    return rot(13,0,0,
      box(-4,-110,120,89,21,'gun',ink,3.5)+
      nozzle(72,-4,.92,'flame-b')+nozzle(0,0,1,'flame-a'));
  }
  function scope(t,mini) {
    return rot(8,0,0,
      box(-95,-20,95,40,13,'gun',ink,3)+
      box(-77,-30,77,60,18,'shell',ink,3)+
      series(3,i=>line('M'+(-67+i*10)+' -11v20',ink,4.2))+
      oval(-11,0,41,49,'band',ink,3)+
      oval(1,0,40,49,'black',ink,3.5)+
      oval(2,0,33,42,'gold',ink,2.3)+
      oval(3,0,27,36,'glass',ink,2.5)+
      oval(3,0,19,25,'red',ink,1.7)+oval(4,0,14,18,'glass',ink,2.2)+
      anim('scan',line('M-14 0H23','#ff7659',5)+line('M-15 0H22',shine,1.6)+glow(5,0,35,'amber',.44))+
      line('M3 -29V-16M3 16V29M-20 0H-11M17 0H26','#ffcc8a',3.1)+
      circle(3,0,4,'#ff6644')+oval(3,-2,2.7,2.4,shine)+
      line('M-17 -16Q-16 -23 -8 -27',shine,2.8,.83)+
      anim('blink',glow(4,0,29,'amber'))+
      (mini?'':rivets([[-27,-19],[-27,19],[32,-21],[32,21]],2.5)));
  }

  // Origin is a hardpoint on the robot. Card transforms show the very same model.
  const models={
    rail:{draw:rail,scale:1,card:[218,142,1.14]},
    laser:{draw:laser,scale:.84,card:[191,139,1.06]},
    rocket:{draw:rocket,scale:.88,card:[185,121,1.06]},
    arc:{draw:arc,scale:.63,card:[107,62,1.06]},
    shield:{draw:shield,scale:1,card:[128,128,.5]},
    armour:{draw:armour,scale:.84,card:[128,129,1.37]},
    repair:{draw:repair,scale:.59,card:[128,146,1.65]},
    barrier:{draw:barrier,scale:.70,card:[128,122,1.18]},
    drone:{draw:drone,scale:.67,card:[128,125,1.3]},
    pulse:{draw:pulse,scale:.37,card:[128,128,1.17]},
    thruster:{draw:thruster,scale:.78,card:[78,152,.99]},
    scope:{draw:scope,scale:.52,card:[172,130,1.58]}
  };
  // Every tier changes the physical silhouette as well as the material.
  // Coordinates are local to the individual drawing, including on the robot.
  const centres={rail:[-82,-14,86],rocket:[-51,-5,88],laser:[-65,-9,82],arc:[0,54,64],
    armour:[0,0,77],repair:[0,0,51],barrier:[0,0,69],drone:[0,0,60],
    pulse:[0,0,77],thruster:[45,-23,93],scope:[-29,-4,61],shield:[0,0,212]};
  function forged(key,t,rank,mini,card,active=true){
    const m=models[key],lvl=Math.min(4,Math.max(1,rank)),[x,y,r]=centres[key];
    const material=['','shell','jade','violet','gold'][lvl];
    const beam=['',t.energy,'#79fff7','#efadff','#fff1a2'][lvl];
    const metal=['','alloy','pearl','violet','gold'][lvl];
    // In manual combat the shield emitter idles until the pilot fires it.
    if(key==='shield'&&!active)return at(0,178,.86,oval(0,0,105,17,metal,ink,4)+oval(0,-4,91,11,'gun',beam,4));
    let body=m.draw(t,mini,card);
    if(lvl===1)return body;
    body=body.replace(/url\(#~(shell|enamel|hull)\)/g,'url(#~'+material+')');
    if(key==='armour'&&lvl>1)body=body.replaceAll('url(#~white)','url(#~'+material+')');
    if(lvl>=3)body=body.replaceAll('url(#~band)','url(#~'+metal+')');
    let rear='',front='';
    const halo=()=>circle(0,0,97,'none',beam,2.3,.81)+series(lvl*2,i=>rot(i*180/lvl,0,0,
      path('M-14 -94Q0 -110 14 -94L7 -86Q0 -81 -7 -86Z',metal,ink,1.8)+circle(0,-94,3.5,shine)));
    const wing=(length)=>path('M-38 -28Q-62 -22 -77 -40L-'+length+' -86Q-114 -99 -91 -91L-42 -75Q-25 -66 -38 -28Z',metal,ink,3)+
      line('M-54 -45L-89 -82',beam,5)+circle(-51,-48,7,'gun',beam,2);
    if(key==='shield'){
      front=anim('orbit',halo())+oval(0,0,86,98,'none',beam,1.6,.75);
      if(lvl>=3)front+=series(lvl,i=>rot(i*180/lvl,0,0,oval(0,0,42,100,'none',beam,1,.55)));
      if(lvl===4)front+=anim('cell',circle(0,0,105,'none','#ffdc6b',4)+circle(0,0,111,'none',shine,1.2));
    }else{
      rear=glow(0,0,133,lvl===4?'amber':lvl===3?'ion':'aqua');
      if(['rail','laser','rocket'].includes(key)){
        const angle=key==='rocket'?9:11;
        rear+=rot(angle,0,0,series(lvl-1,i=>barrel(-75,i%2?79:-77-(i===2?29:0),154-i*7,15,metal,true,mini)));
      }else if(key==='thruster') {
        rear+=series(lvl-1,i=>at([-93,88,0][i],i===2?17:-22,1,box(-17,-47,34,110,16,metal,ink,3)+box(-12,8,24,31,8,'gun',beam,2)+anim('flame-a',oval(0,73,19,50,'aqua')+oval(0,66,7,27,shine))));
      }else {
        rear+=wing(97)+move('scale(-1 1)',wing(97));
        if(lvl>=3)rear+=move('scale(1 -1)',wing(105)+move('scale(-1 1)',wing(105)));
      }
      if(lvl>=3)rear+=anim('orbit',halo());
      if(lvl===4)rear+=series(6,i=>rot(60*i,0,0,box(-6,-115,12,44,6,'gold',beam,2)));
      front=at(0,55,1,box(-34,-11,68,22,10,'gun',metal,3)+
        series(lvl,i=>box(-lvl*7+2+i*14,-6,10,12,3,beam)));
      if(lvl===4)front+=anim('cell',series(4,i=>rot(i*90+45,0,0,at(0,-84,1,
        glow(0,0,29,'amber')+path('M0 -17Q2 -2 14 0Q2 2 0 17Q-2 2 -14 0Q-2 -2 0 -17Z',shine)))));
    }
    return at(x,y,r/100,rear)+body+at(x,y,r/100,front);
  }
  // Animation is declarative so both inline SVG and standalone images move.
  // Scope styles to each generated drawing, including when stills sit next to it.
  const motion = {
    cell:['2.4s','0%,100%{opacity:.1}72%{opacity:.87}'],
    'ion-band':['2s','0%,100%{opacity:0;transform:translateX(0)}18%{opacity:.7}78%{opacity:0;transform:translateX(35px)}'],
    volt:['4.2s','to{transform:rotate(360deg)}','','linear'],
    idle:['3.6s','0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}'],
    eyes:['5.9s','0%,43%,46%,100%{transform:scaleY(1)}44.5%{transform:scaleY(.1)}','transform-box:fill-box;transform-origin:center;'],
    breathe:['2.5s','0%,100%{opacity:.35}50%{opacity:1}'],
    blink:['2.4s','0%,35%,100%{opacity:.18}72%{opacity:1}'],
    rail:['2.6s','0%,54%,77%,100%{transform:translateX(0)}59%{transform:translateX(-10px)}'],
    charge:['2.6s','0%,20%{opacity:0;transform:translateX(-4px)}32%,51%{opacity:1}60%,100%{opacity:0;transform:translateX(43px)}'],
    'missile-a':['2.8s','0%,60%,100%{transform:translateX(-6px)}40%{transform:translateX(7px)}'],
    'missile-b':['2.8s','0%,35%,100%{transform:translateX(-6px)}76%{transform:translateX(7px)}'],
    'laser-a':['1.85s','0%,34%,100%{opacity:.04}14%{opacity:1}'],
    'laser-b':['1.85s','0%,43%,82%,100%{opacity:.04}59%{opacity:1}'],
    'arc-a':['1.7s','0%,60%,100%{opacity:.15;transform:translateY(4px)}30%,70%{opacity:1;transform:translateY(-4px)}'],
    'arc-b':['1.7s','0%,40%,100%{opacity:1;transform:translateX(-3px)}25%,78%{opacity:.15;transform:translateX(3px)}'],
    bubble:['3.2s','0%,100%{transform:scale(.98);opacity:.8}50%{transform:scale(1);opacity:1}'],
    orbit:['9s','to{transform:rotate(360deg)}','','linear'],
    'plate-0':['1.9s','0%,50%,100%{opacity:.16}24%{opacity:1}'],
    'plate-1':['1.9s','0%,22%,75%,100%{opacity:.16}48%{opacity:1}'],
    'plate-2':['1.9s','0%,44%,100%{opacity:.16}71%{opacity:1}'],
    hover:['2.5s','0%,100%{transform:translateY(2px)}50%{transform:translateY(-4px)}'],
    'rise-0':['2.4s','0%{opacity:0;transform:translateY(6px)}20%{opacity:1}75%,100%{opacity:0;transform:translateY(-30px)}'],
    'rise-1':['2.4s','0%,25%{opacity:0;transform:translateY(6px)}46%{opacity:1}97%,100%{opacity:0;transform:translateY(-28px)}'],
    'rise-2':['2.4s','0%,47%{opacity:0;transform:translateY(6px)}66%{opacity:1}100%{opacity:0;transform:translateY(-27px)}'],
    ward:['2.7s','0%{opacity:0;transform:scale(.67)}50%{opacity:1}100%{opacity:0;transform:scale(1.18)}'],
    fly:['3.1s','0%,100%{transform:translate(0,4px) rotate(2deg)}50%{transform:translate(3px,-7px) rotate(-5deg)}'],
    rotor:['.76s','to{transform:rotate(360deg)}','','linear'],
    'wave-a':['2.2s','0%{opacity:1;transform:scale(.73)}68%,100%{opacity:0;transform:scale(1.57)}'],
    'wave-b':['2.2s','0%,30%{opacity:0;transform:scale(.8)}40%{opacity:1}100%{opacity:0;transform:scale(1.51)}'],
    'flame-a':['.64s','0%,100%{transform:scale(1,.93)}45%{transform:scale(.89,.69)}'],
    'flame-b':['.54s','0%,100%{transform:scale(.87,.75)}63%{transform:scale(1,.98)}'],
    scan:['2.45s','0%,100%{transform:translateY(-19px)}50%{transform:translateY(19px)}']
  };
  function animationRules(body,mini,seat,crowded) {
    let css='';
    // Different bays start out of phase, avoiding simultaneous volleys.
    const delay=' -'+((seat*487)%3091)+'ms';
    const classes=new Set(Array.from(body.matchAll(/class="arb-([^"]+)"/g),m=>m[1]));
    for(const key of classes) {
      if(crowded && !['charge','fly','flame-a','missile-a','scan','wave-a','volt','plate-1','ward','laser-a','rise-0','bubble','arc-a','cell','ion-band'].includes(key)) continue;
      if(mini && ['breathe','eyes','blink','hover','orbit','rotor','wave-b','rise-2'].includes(key)) continue;
      const [duration,frames,origin='',timing='ease-in-out']=motion[key];
      css+='@keyframes ~'+key+'{'+frames+'}#~svg .arb-'+key+'{'+origin+'animation:~'+key+' '+duration+' '+timing+delay+' infinite}';
    }
    return css?'<style>@media (prefers-reduced-motion:no-preference){'+css+'}</style>':'';
  }
  function svg(size,t,body,options,seat=0) {
    const id='arb'+(++sequence)+'_';
    const style=options.still?'':animationRules(body,!!options.mini,seat,!!options.crowded);
    const root='<svg id="~svg" xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" aria-hidden="true" focusable="false" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision">';
    return (root+defs(t,body)+style+body+'</svg>').replace(/~/g,id);
  }
  function bot(player={},options={}) {
    const seat=Number.isInteger(player.seat)&&player.seat>=0&&player.seat<48?player.seat:0;
    // Matches ArenaBattle.starter while allowing artwork to be used by itself.
    const i=seat%4,k=Math.floor(seat/4)%4;
    const chassis=[1,2,3,0][i^k], gun=i^[0,2,3,1][k], style=seat%3;
    const mini=!!options.mini,t=palettes[player.team===1?1:0];
    const parts=Array.isArray(player.parts)?player.parts:[];
    const ranks=new Map();
    for(const key of parts) if(typeof key==='string'&&Object.prototype.hasOwnProperty.call(models,key)) {
      ranks.set(key,1+(ranks.get(key)||0));
    }
    function add(key) {
      if(!ranks.has(key)) return '';
      const [x,y]=mounts[key], m=models[key];
      return station(key,at(x,y,m.scale,forged(key,t,ranks.get(key),mini,false,!options.manual)));
    }
    const heavy=ranks.has('armour');
    const near=ranks.has('rail')?add('rail'):station('primary',at(321,321,1,rot(10,0,0,starterGun(t,mini,gun))));
    const far=ranks.has('laser')?add('laser'):station('secondary',at(448,287,.9,rot(14,0,0,starterGun(t,mini,gun))));
    const foot=(side,shape)=>mini?'<g data-foot="'+side+'">'+shape+'</g>':shape;
    const feet=foot('far',at(305,378,.91,leg(t,mini,heavy)))+foot('near',at(185,418,1,leg(t,mini,heavy)));
    const body=add('thruster')+add('arc')+
      at(335,216,.86,mini?oval(0,5,55,58,'hull',ink,4):arm(t,false,chassis))+far+add('rocket')+
      hull(t,mini,chassis)+add('pulse')+helmet(t,mini,chassis,style,gun)+add('scope')+
      at(143,262,1,arm(t,mini,chassis))+
      rot(-12,154,323,box(145,299,82,53,23,'alloy',ink,3)+box(166,294,33,62,13,'shell',ink,2.8)+
        wheel(149,323,24,t,mini)+line('M175 308V336',t.energy,3))+near+add('armour')+add('repair');
    const whole=oval(249,409,179,59,'shadow')+feet+
      (mini?body:anim('idle',body))+add('barrier')+add('shield')+add('drone');
    return svg(512,t,options.flip?move('translate(512 0) scale(-1 1)',whole):whole,options,seat);
  }
  function part(id,options={}) {
    const t=palettes[options.team===1?1:0];
    if(typeof id!=='string'||!Object.prototype.hasOwnProperty.call(models,id)) return svg(256,t,at(128,128,2,shoulder(t,false,1)),options);
    const m=models[id];
    const rank=Number.isSafeInteger(options.level)?options.level:1;
    return svg(256,t,station(id,at(m.card[0],m.card[1],m.card[2]*(rank>1?(id==='rocket'?.88:id==='shield'?.97:id==='thruster'?.82:.94):1),forged(id,t,rank,false,true))),options);
  }
  return Object.freeze({bot,part,mounts:Object.freeze(mounts)});
});

