// The map, coastline, rocks and wells come from the same seed as collision
// and replay. Non-interactive dressing uses its own independent random stream.
import * as T from './vendor/three.mjs';
import {random,ground,coast} from './engine.mjs';
import {Forge,TAU,V,color,mix,bright,METAL,LIT,FIRE,surface} from './forge.mjs';

export const BIOMES = [
  {name:'Drowned Abbey',fog:0x31616d,sky:0xaad6fc,soil:0x5e5367,key:0xffdaa2,rim:0x54e9ff,
   sea:0x0a343f,foam:0x4bd8ba,rock:0x344554,stone:0x80979c,plant:0x4e8b61,leaf:0xb8914f,
   spark:0xff9228,light:0x28eddf,air:0x87dce4},
  {name:'Briar Hollow',fog:0x466754,sky:0xc3d8d1,soil:0x974e35,key:0xffc973,rim:0x8affc9,
   sea:0x113532,foam:0x7ecd76,rock:0x4f4d44,stone:0x988968,plant:0x64924b,leaf:0xe89434,
   spark:0xffbf49,light:0x9eed66,air:0xf5bc45},
  {name:'Ashen Caldera',fog:0x6d352b,sky:0xc3badf,soil:0xef5624,key:0xffc99e,rim:0xff7435,
   sea:0x8a2114,foam:0xffac28,rock:0x332f38,stone:0x7e6d68,plant:0x713933,leaf:0xa04b26,
   spark:0xff631d,light:0xffb446,air:0xff9b39},
  {name:'Glassfjord',fog:0x6285a5,sky:0xcbe5ff,soil:0x61678a,key:0xffedae,rim:0x57bfff,
   sea:0x184563,foam:0x8accf1,rock:0x374861,stone:0x8194ac,plant:0x336266,leaf:0xb8d6ec,
   spark:0xff9f43,light:0x61e6ff,air:0xdff9ff}
];
const clamp=(a,min=0,max=1)=>Math.min(max,Math.max(min,a));
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
const zero=[0,0,0],brass=0xad7742,gold=0xe5b46b, iron=0x252835, bark=0x49342d;
const noise=`
  float hash21(vec2 p) {
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
  }
  float grain(vec2 p) {
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1)),f.x),f.y);
  }
`;

// Two material samples are blended per pixel. Mirrored sampling prevents
// seams in the atlas. Vertex channels hold shore distance, path wear and AO.
function island(map,biome,tex,lanterns) {
  const divisions=146, length=map.radius*2+12;
  const geometry=new T.PlaneGeometry(length,length,divisions,divisions);
  geometry.rotateX(-Math.PI/2);
  const pos=geometry.attributes.position;
  const data=[];
  const taps=[...map.rocks,...map.wells];
  for(let j=0;j<pos.count;j++) {
    const x=pos.getX(j), z=pos.getZ(j),d=Math.sqrt(x*x+z*z),a=Math.atan2(z,x),r=coast(map,a);
    const height=ground(map,x,z);
    pos.setY(j,height);
    let occ=1;
    for(const k of taps){
      const dx=x-k.x,dz=z-k.z,dist=dx*dx+dz*dz;
      occ=Math.min(occ,.32+.68*smooth(k.radius*.46,k.radius*2.31,Math.sqrt(dist)));
    }
    const causeway=Math.abs(Math.sin(3*a+.27*map.a+.135*Math.cos(d*.68))*d*.41);
    const path=Math.max(1-smooth(3,5.8,d),1-smooth(.42,2.98,causeway),
      .72*(1-smooth(.2,2.21,Math.abs(d-7.1))));
    data.push(r-d,path,occ);
  }
  geometry.computeVertexNormals();
  geometry.setAttribute('tideData',new T.Float32BufferAttribute(data,3));
  const mat=new T.MeshStandardMaterial({roughness:.86,metalness:.065});
  const lamps=lanterns.slice(0,10).map(p=>new T.Vector3(p.x,p.z,p.fire?1:0));
  while(lamps.length<10) lamps.push(V(80,80,0));
  mat.onBeforeCompile=shader=>{
    shader.uniforms.tiles={value:tex};
    shader.uniforms.lamps={value:lamps};
    shader.uniforms.fireColor={value:color(biome.spark)};
    shader.uniforms.crystalColor={value:color(biome.light)};
    shader.vertexShader='attribute vec3 tideData;varying vec3 islandData;varying vec3 landPos;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nislandData=tideData;landPos=position;');
    shader.fragmentShader=`
      varying vec3 islandData;varying vec3 landPos;
      uniform sampler2D tiles;uniform vec3 lamps[10];uniform vec3 fireColor;uniform vec3 crystalColor;
      ${noise}
      vec3 tile(vec2 uv,vec2 cell) {
        vec2 coord=1.-abs(fract(uv*.5)*2.-1.);
        return texture2D(tiles,(cell+.018+coord*.964)*.5).rgb;
      }
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 p=landPos.xz;
      vec2 r=mat2(.823,.568,-.568,.823)*p;
      float mottled=grain(p*.56)*.59+grain(p*2.13)*.28+grain(p*.164)*.33;
      vec3 bricks=tile(r*.116+.007*mottled,vec2(0,0));
      vec3 dirt=tile(p*.138+.018*mottled,vec2(${map.region===2?'0,1':map.region===3?'1,1':'1,0'}));
      vec3 slate=tile(r*.163+.13,vec2(0,1));
      float paved=smoothstep(.32,.85,islandData.y+(mottled-.71)*1.24);
      float damp=1.-smoothstep(-1.,3.,islandData.x);
      vec3 colorSoil=mix(dirt,slate,${[.44,.16,.12,.23][map.region]}+damp*.31);
      vec3 groundTint=mix(colorSoil*${[1.04,1.33,1.10,.86][map.region]},bricks*(.90+.18*mottled),paved);
      float occ=islandData.z*(.69+.42*mottled);
      diffuseColor.rgb=groundTint*occ;
      float relief=dot(groundTint,vec3(.299,.587,.114));
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(.91-.17*paved-.15*damp+.13*sin(mottled*8.),.45,.97);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(normal+vec3(-dFdx(relief),-dFdy(relief),0.)*1.59);
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      vec3 glow=vec3(0.);
      for(int i=0;i<10;i++){
        vec2 dd=p-lamps[i].xy;
        float f=1./(1.+1.04*dot(dd,dd));
        glow+=mix(crystalColor,fireColor,lamps[i].z)*f*f;
      }
      totalEmissiveRadiance+=glow*(.21+groundTint*2.4)*occ;
      ${map.region===2?'totalEmissiveRadiance+=vec3(.91,.13,.009)*(1.-smoothstep(-.77,1.5,islandData.x));':''}
    `);
  };
  mat.customProgramCacheKey=()=> 'tide-land-'+map.region;
  const mesh=new T.Mesh(geometry,mat);mesh.receiveShadow=true;mesh.name='Island';
  return mesh;
}

function tidePool(map,biome,time) {
  const material=new T.ShaderMaterial({
    uniforms:{time,deep:{value:color(biome.sea)},crest:{value:color(biome.foam)},
      radii:{value:new T.Vector4(map.radius,map.a,map.b,map.c)}},
    vertexShader:`
      uniform float time;
      varying vec2 seaPos;
      void main(){
        seaPos=position.xz;
        vec3 p=position;p.y+=.055*sin(p.x*.74+time*1.24)+.05*cos(p.z*1.41+time*.83);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform float time;uniform vec3 deep;uniform vec3 crest;uniform vec4 radii;
      varying vec2 seaPos;
      ${noise}
      void main(){
        vec2 p=seaPos;
        float a=atan(p.y,p.x);
        float r=radii.x+1.45*sin(${map.lobes}.0*a+radii.y)+.85*sin(7.*a+radii.z)+.52*cos(11.*a+radii.w);
        float dist=length(p)-r;
        vec2 uv=p*vec2(.56,1.26);
        float n=grain(uv+vec2(.24*time,-.135*time))+.42*grain(uv*3.-time*.18)+.21*grain(uv*8.+time*.11);
        float crestline=smoothstep(.71,.97, sin(6.2*dist-time*1.67+n*3.)*.5+.5);
        float froth=1.-smoothstep(.53,3.24,dist+n*.68+sin(time)*.154);
        vec3 c=mix(deep,crest,clamp(.023+n*n*.11+froth*.34,0.,.92));
        c+=crest*(.64*crestline+.55*n)*froth;
        ${map.region===2?'c+=crest*1.84*(1.-smoothstep(.05,.13,abs(n-.826)))+deep*n;':'c+=vec3(.46,.68,.75)*smoothstep(1.28,1.49,n);'}
        c=mix(c,deep*.63,smoothstep(4.,17.,dist));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const geometry=new T.PlaneGeometry(130,130,68,68);geometry.rotateX(-Math.PI/2);
  const mesh=new T.Mesh(geometry,material);
  mesh.position.y=-.692;
  return mesh;
}

function ruins(b,size,stone,broken,rng) {
  b.box([0,.136,0],[1.13,.295,1.13],bright(stone,.51),zero,.19);
  b.shell([[.23,.705,.705],[.363,.711,.71],[.41,.567,.567],[.55,.553,.553],[.61,.498,.496]],
    [stone,bright(stone,.69),stone,bright(stone,.6)],.12,8,.39);
  const segments=broken?2:Math.ceil(size/.78);
  for(let j=0;j<segments;j++) {
    const y=.6+j*(size-.59)/segments, h=(size-.59)/segments;
    b.rod([0,y,0],[0,y+h-.022,0],.451,.443,mix(stone,0x282538,rng()*.29),.09,10);
    for(let k=0;k<7;k++){
      const x=.428*Math.sin(k*TAU/7),z=.428*Math.cos(k*TAU/7);
      b.rod([x,y+.019,z],[x,y+h-.029,z],.034,.032,bright(stone,.91),.1,5);
    }
  }
  if(!broken){
    b.shell([[size-.088,.476,.476],[size,.61,.61],[size+.147,.646,.646],[size+.189,.711,.711]],[stone,brass,stone],.18,8,.39);
    b.box([0,size+.251,0],[1.201,.15,1.201],bright(stone,.86));
  }else for(let j=0;j<5;j++)b.stone([.231*Math.sin(1.25*j),size-.025,.237*Math.cos(1.25*j)],
    [.241,.1+rng()*.314,.24],bright(stone,.85+rng()*.28),[rng(),rng(),rng()]);
}
function gate(b,stone,rng) {
  for(const s of [-1,1]){
    b.group([s*1.758,0,0],[0,.05*s,.024*s],1,()=>ruins(b,3.455,stone,false,rng));
    for(let i=0;i<7;i++){
      const a=(i+.5)*Math.PI/14;
      b.box([s*Math.cos(a)*1.756,3.736+Math.sin(a)*1.756,0],[.776,.366,.912],bright(stone,.73+rng()*.31),[0,0,s*a],.14);
      b.box([s*Math.cos(a)*1.398,3.736+Math.sin(a)*1.398,.416],[.123,.32,.092],brass,[0,0,s*a],.29);
    }
  }
  b.stone([0,5.405,.491],[.373,.609,.144],gold,zero,METAL);
  b.stone([0,5.428,.619],[.16,.285,.125],0x71fbd6,zero,LIT);
}
function beacon(b,biome,fire) {
  b.rod([0,0,0],[0,.684,0],.214,.134,iron,.45);
  b.shell([[.598,.196,.196],[.841,.339,.339],[.917,.354,.354]],[brass,iron],.43,8);
  if(fire){
    for(let j=0;j<5;j++){
      const x=.157*Math.cos(j*TAU/5),z=.157*Math.sin(j*TAU/5);
      b.leaf([x,.884,z],[x*1.37+.058,1.242+.22*Math.sin(j*2),z*1.48],.128,j%2?biome.spark:0xffc044,FIRE);
    }
    b.ball([0,1.019,0],[.177,.254,.157],0xffd984,zero,FIRE,7);
  }else{
    b.stone([0,1.217,0],[.176,.478,.176],biome.light,zero,LIT);
    for(let i=0;i<4;i++){
      const a=i*TAU/4,x=.296*Math.sin(a),z=.296*Math.cos(a);
      b.rod([x,.912,z],[x*1.25,1.36,z*1.25],.034,.008,gold,.47);
    }
  }
}

function tree(b,rng,biome,region) {
  const snowy=region===3, dead=region===2, turn=rng()-.5;
  const pine=snowy||(!dead && rng()<.32);
  const wood=dead?0x302429:snowy?0x3a383f:bark;
  const h=2.6+1.6*rng();
  b.curve([[0,0,0],[-.12,.626,.07],[turn*1.054,h*.518,0],[turn*.96,h*.77,-.218],[turn,h,-.118]],.267,.023,[wood,bright(wood,1.17)],0,8,7);
  for(let i=0;i<7;i++){
    const a=i*2.546, x=Math.cos(a),z=Math.sin(a),y=.672+.31*i;
    b.rod([0,.436,0],[x*.76,-.05,z*.74],.127,.02,wood,0,5);
    if(pine){
      const r=1.249-.13*i;
      b.rod([turn*.5,y+.168,0],[turn*.63,y+1.81,0],r,.094,bright(biome.plant,.56+i*.086),.04,9);
      if(snowy)b.rod([turn*.5,y+.39,0],[turn*.62,y+1.837,0],r*.901,.066,0xadc9d5,.02,9);
    }else{
      const tip=[turn+x*(.915+rng()*.74),y+.756+rng(),z*1.152],path=[x*.612+turn*.583,y+.277,z*.611];
      b.curve([[turn*.59,y-.198,0],path,[x*.946+turn,y+.612,z*.91],tip],.124,.013,wood,.06,6,5);
      b.rod(path,[path[0]+z*.583,path[1]+.972,path[2]-x*.29],.063,.004,wood,0,5);
      if(!dead){
        for(let k=0;k<3;k++) b.stone([tip[0]+(rng()-.5)*.902,tip[1]+(rng()-.5)*.74,tip[2]+(rng()-.5)*.926],
          [.792,.596,.816],mix(biome.plant,biome.leaf,rng()*(region===1?1:.413)),[rng(),rng(),rng()]);
      }
    }
  }
}
function wreck(b,rng) {
  const wood=0x694b39;
  for(let i=0;i<7;i++) {
    const z=i*.57-1.62;
    b.box([0,.48+.13*Math.abs(i-3),z],[2.316-.164*Math.abs(i-3),.169,.494],bright(wood,.72+rng()*.64));
    for(const s of [-1,1]) {
      const x=s*(1.08-.12*Math.abs(i-3));
      b.rod([x*.71,.027,z],[x*1.37,1.27+rng(),z],.084,.061,wood);
      b.box([x,.673+rng()*.27,z],[.174,1.003,.561],wood,[.09,0,-s*.31]);
    }
  }
  b.rod([0,0,0],[0,5.82,0],.165,.057,bark);
  b.rod([-2.153,4.771,0],[2.107,4.771,0],.074,.055,wood);
  for(let i=0;i<11;i++) {
    const x=i*.34-1.87;
    if(rng()>.77)continue;
    b.face([[x,4.711,0],[x+.347,4.711,0],[x+.413,3.413+rng()*.49,.37],[x,3.291+rng()*.36,.516]],i%3?0x8e8175:0x94503d);
  }
  for(const s of [-1,1]) b.rod([s*1.154,1.27,0],[0,5.103,0],.019,.014,0x927458,0,4);
}
function compass(b,map,rng) {
  // Engraved bands and a broken compass rose set flush with the terrain.
  function pt(a,r){const x=r*Math.cos(a),z=r*Math.sin(a);return [x,ground(map,x,z)+.032,z];}
  for(let j=0;j<72;j++){
    const a=j*TAU/72, next=(j+.985)*TAU/72;
    if(rng()>.91)continue;
    for(const [inner,outer,col] of [[3.2,3.25,brass],[2.87,2.92,brass],[.84,.9,gold],[1.084,1.105,brass]]) {
      b.face([pt(a,inner),pt(a,outer),pt(next,outer),pt(next,inner)],bright(col,.43+rng()*.41),.42);
    }
    if (j%2===0) b.face([pt(a,2.947),pt(a,3.176),pt(a+.027,3.176),pt(a+.027,2.947)],brass,.29);
  }
  for(let k=0;k<16;k++){
    const a=k*TAU/16,r=k%2===0?2.71:1.896;
    const A=pt(a,1.11),B=pt(a-.15,1.28),C=pt(a+.15,1.28),tip=pt(a,r);
    b.face([A,B,tip],0x987044,.51);
    b.face([A,tip,C],0x66493a,.54);
    if(k%2===0) b.stone(pt(a,3.044),[.141,.076,.082],0x51c7af,[0,-a,0],-.24);
  }
}
function details(map,rng,biome,group,stoneMat) {
  const b=new Forge(false);
  const randomPoint=(a,d)=>[Math.cos(a)*d,Math.sin(a)*d];
  const lamps=[];
  const light=(x,y,z,fire=true)=>{lamps.push({x,y,z,fire});};
  for(const r of map.rocks){
    const {x,z,radius:r0,yaw,type}=r, y=ground(map,x,z),sz=Math.min(1.17,r0);
    b.group([x,y-.061,z],[0,yaw,0],sz,()=>{
      if(type===0||type===2){
        ruins(b,type===0?1.05:1.617,biome.stone,true,rng);
        if(type===0) {
          b.group([0,1.104,0],zero,.91,()=>beacon(b,biome,true));
          light(x,y+sz*2.082,z);
        }
      }else if(type===1){
        for(let j=0;j<9;j++){
          const a=j*TAU/9;
          b.stone([.524*Math.sin(a),.36+rng()*.327,.524*Math.cos(a)],[.212,.636+rng()*.476,.224],
            j%4===1?biome.light:mix(biome.light,biome.rock,.66),[.463*Math.cos(a),0,-.473*Math.sin(a)],j%4===1?-.46:.3);
        }
        light(x,y+1.1*sz,z,false);
      }else if(type===3){
        b.rod([0,.054,0],[.137,2.46,0],.076,.042,bark);
        b.rod([-.768,2.293,0],[.861,2.31,0],.036,.024,brass);
        for(let j=0;j<5;j++){
          const xx=j*.26-.576;
          b.face([[xx,2.26,0],[xx+.262,2.26,0],[xx+.341,.736+.154*Math.abs(2-j),.214],[xx+.05,.677+.126*Math.abs(2-j),.189]],j%2?0x164958:0x245468,.06);
        }
        b.band([.104,1.736,.157],.249,.019,gold,zero);
        b.leaf([.104,1.352,.184],[.104,2.105,.163],.124,gold,METAL);
        b.stone([.137,2.538,0],[.086,.185,.086],gold,zero,METAL);
      }
      for(let k=0;k<8;k++){
        const a=k*TAU/8;
        b.stone([Math.cos(a)*.623,.05,Math.sin(a)*.624],[.3+.25*rng(),.14+.417*rng(),.477],bright(biome.rock,.79+.616*rng()),[rng(),rng(),rng()]);
      }
      if(type===4)b.stone([0,.256,0],[.716,1.063,.771],biome.rock,[.22,yaw,.42],.21,1);
    });
  }
  // Broken roads, lanterns and rubble scatter. Keep the playable floor clear.
  for(let i=0;i<8;i++){
    const a=TAU*i/8+map.a*.22;
    const [x,z]=randomPoint(a,coast(map,a)-.112);
    const y=ground(map,x,z);
    b.group([x,y-.073,z],[0,-a,0],1.12,()=>beacon(b,biome,i%3!==1));
    light(x,y+1.122,z,i%3!==1);
  }
  for(let i=0;i<1250;i++) {
    const a=rng()*TAU,d=2.72+rng()*(map.radius+1.373), [x,z]=randomPoint(a,d);
    const side=coast(map,a)-d;
    if(side<-.812)continue;
    const y=ground(map,x,z)-.018;
    const cluster=Math.sin(x*.791)*Math.sin(z*.996)+Math.cos(x*.461-z*.392);
    if(side>1.5 && cluster<.03 && rng()<.68)continue;
    const colorLeaf=mix(biome.plant,biome.leaf,rng()*.94);
    if(rng()>.48){
      const scale=.038+rng()**3*(d<6?.075:.169);
      b.stone([x,y,z],[scale,scale*.46,scale*.768],mix(biome.stone,biome.rock,rng()),[.2,rng()*TAU,.16],0);
    }else if(rng()<.58 || map.region===2) {
      b.leaf([x,y+.04,z],[x+.193*Math.cos(a),y+.066,z+.156*Math.sin(a)],.052,bright(colorLeaf,1.257),0,[0,1,0]);
    }else{
      const h=(.15+.33*rng())*(1-smooth(6,2,d)*.52);
      for(let k=0;k<7;k++){
        const angle=rng()*TAU,dx=.21*Math.cos(angle),dz=.21*Math.sin(angle);
        b.face([[x+dx*.41,y,z+dz*.41],[x+dx*.5+.039,y,z+dz*.45+.052],
          [x+dx*1.53,y+h*(.57+rng()),z+dz*1.59]],[bright(biome.plant,.35),biome.plant,colorLeaf]);
      }
      if(rng()>.87)b.stone([x,y+h*.832,z],[.077,.053,.071],biome.light,zero,-.44);
    }
  }
  const model=b.build(stoneMat);model.name='Relics and ruins';group.add(model);
  const engrave=new Forge(false);compass(engrave,map,rng);
  const etch=engrave.build();etch.castShadow=false;group.add(etch);
  return lamps;
}

function masonry(tex) {
  const material=surface(), compile=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    compile(shader);
    shader.uniforms.strata={value:tex};
    shader.vertexShader='varying vec3 blockPos;varying vec3 blockNormal;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nblockPos=position;blockNormal=normal;');
    shader.fragmentShader=`
      varying vec3 blockPos;varying vec3 blockNormal;
      uniform sampler2D strata;
      vec3 seam(vec2 p){return texture2D(strata, vec2(.014,.514)+.47*abs(fract(p*.124)*2.-1.)).rgb;}
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 weights=abs(blockNormal);weights*=weights;weights/=max(.001,dot(weights,vec3(1.)));
      vec3 detail=weights.x*seam(blockPos.yz)+weights.y*seam(blockPos.xz)+weights.z*seam(blockPos.xy);
      float texel=clamp(dot(detail,vec3(2.5)),.02,1.);
      if(vFinish>=0. && vFinish<.42) diffuseColor.rgb*=.47+texel*1.29;
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(normal+.42*vec3(-dFdx(texel),-dFdy(texel),0.));
    `);
  };
  material.customProgramCacheKey=()=>'tide-stone';
  return material;
}
function skyline(map,rng,biome,group,stoneMat) {
  const b=new Forge(false);
  for(let j=0;j<124;j++){
    const a=j*TAU/124, d=coast(map,a)+.573+rng()*1.831;
    const x=Math.cos(a)*d,z=Math.sin(a)*d;
    const tall=z<0?.69:.25;
    const y=(.6+1.9*rng())*tall;
    b.stone([x,-.629,z],[.75+rng(),y,1+rng()],bright(biome.rock,.53+rng()*.67),[.3,rng()*TAU,.146],.13,0);
    if(j%5===0 && z<2.214) {
      b.group([x,-.336,z],[.064*rng(),a,.17*rng()],.68+rng()*.684,()=>{
        if(map.region===1||map.region===3||j%3===0)tree(b,rng,biome,map.region);
        else ruins(b,2.317+rng()*3.3,biome.stone,true,rng);
      });
    }
  }
  for(let i=0;i<7;i++){
    const a=3.303+i*.471+(rng()-.5)*.3,d=coast(map,a)+3.956+rng()*3.59;
    const x=Math.cos(a)*d,z=Math.sin(a)*d;
    b.group([x,-.931,z],[.06*rng(),-a-1.638,.067*rng()],1.14+rng()*.593,()=>{
      b.stone([0,-.27,0],[4.3,1.29,3.917],biome.rock,zero,.13,1);
      if(i%3===0&&map.region===0)wreck(b,rng);
      else gate(b,biome.stone,rng);
    });
  }
  for(let i=0;i<80;i++){
    const a=rng()*TAU,d=20+rng()*24, h=(.8+Math.pow(rng(),2)*9)*(Math.sin(a)<0?1:.11);
    const x=Math.cos(a)*d,z=Math.sin(a)*d;
    b.stone([x,-1.063,z],[1.712+rng()*2.97,h,3.168],bright(biome.rock,.45+.7*rng()),[.157*rng(),a,.17*rng()]);
    if(i%3===0&&z<-6)b.rod([x,0,z],[x+.366,h*1.497,z],1.535,.04,biome.stone,.22,7);
  }
  const cliffs=b.build(stoneMat);cliffs.castShadow=true;cliffs.name='Outer isles';group.add(cliffs);
}


function weather(map,rng,time,reduced) {
  const count=reduced?46:map.region===0?820:433;
  const g=new T.BufferGeometry(), points=[];
  for(let i=0;i<count;i++)points.push(rng()*42-21,rng()*12,rng()*42-21);
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  const rain=map.region===0,air=color(BIOMES[map.region].air);
  const m=new T.ShaderMaterial({uniforms:{time,air:{value:air}},transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,
    vertexShader:`
      uniform float time;
      varying float strength;
      void main(){
        vec3 p=position;
        float s=sin(p.z*13.+p.x);
        p.y=mod(p.y+time*${[-6.3,-.79,1.27,-1.22][map.region]},12.);
        p.x+=.53*sin(time*1.32+s*8.)+p.y*${rain?'.203':'.128'};
        strength=(.5+.4*s)*smoothstep(0.,1.,p.y)*(1.-smoothstep(7.7,10.,p.y));
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp(${rain?'281.':'74.'}*(1.+s*.37)/max(1.,-view.z),1.,18.);
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      uniform vec3 air;varying float strength;
      void main(){
        vec2 d=gl_PointCoord-.5;
        ${rain?'d.x=(d.x+.172*d.y)*6.8;':''}
        float a=(1.-smoothstep(.08,.48,length(d)))*strength;
        gl_FragColor=vec4(air*${[.29,1.14,2.8,1.36][map.region]},a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const obj=new T.Points(g,m);obj.frustumCulled=false;return obj;
}
export function lights(scene,biome,shadows) {
  const hemi=new T.HemisphereLight(biome.sky,biome.soil,1.13);
  const sun=new T.DirectionalLight(biome.key,2.527);
  sun.position.set(-10.5,15.8,6.6);
  sun.castShadow=shadows;
  if(shadows) {
    sun.shadow.mapSize.set(1536,1536);
    Object.assign(sun.shadow.camera,{left:-19,right:19,top:19,bottom:-19,near:.25,far:53});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias=-.00035;
    sun.shadow.normalBias=.028;
    sun.shadow.radius=2;
  }
  const rim=new T.DirectionalLight(biome.rim,2.52);
  rim.position.set(1.721,4.756,-9.11);
  const follow=new T.PointLight(0xffcb7a,7.7,5.73,1.65);
  scene.add(hemi,sun,rim,follow);
  return {sun,hemi,rim,follow};
}

// Bronze-bound, hinged sea chest. Its contents recharge techniques locally
// for this encounter only. All persistent loot still comes from CER grading.
function seaChest(group,map) {
  const p=map.cache;
  if(!p)return;
  const body=new Forge(false), lid=new Forge(false), oak=0x763418;
  const chest=new T.Group();
  chest.position.set(p.x,ground(map,p.x,p.z)-.043,p.z);chest.rotation.y=-.26;
  for(let j=0;j<3;j++)body.box([0,.121+.151*j,0],[1.24,.145,.746],j%2?oak:0x8f4926);
  for(const h of [.06,.523])body.box([0,h,0],[1.31,.074,.792],brass,zero,METAL);
  body.box([0,.567,0],[1.19,.06,.724],0xffbd31,zero,LIT);
  for(const S of [-1,1]){
    body.box([S*.464,.29,0],[.112,.482,.803],gold,zero,METAL);
    for(const y of [.136,.427])body.stone([S*.463,y,.409],[.04,.043,.029],iron);
    body.rod([S*.525,.541,-.385],[S*.295,.541,-.385],.054,.054,iron,METAL);
    body.band([S*.652,.31,0],.101,.029,gold,[0,Math.PI/2,0],METAL,12);
  }
  body.stone([0,.415,.418],[.143,.156,.067],gold,zero,METAL);
  body.stone([0,.42,.479],[.064,.087,.039],0x5dffe2,zero,LIT);
  for(let j=0;j<7;j++){
    const a=(j+.5)*Math.PI/7, y=.265*Math.sin(a),z=.38+.355*Math.cos(a);
    lid.box([0,y,z],[1.243,.081,.172],j%2?0x9c5128:oak,[a-Math.PI/2,0,0]);
    for(const S of [-1,1])lid.box([S*.467,y,z],[.115,.117,.195],gold,[a-Math.PI/2,0,0],METAL);
  }
  const shell=body.build(),top=lid.build();
  top.position.set(0,.585,-.38);
  chest.add(shell,top);group.add(chest);
  let triggered=null;
  return t=>{
    if(!p.used)return;
    triggered??=t;
    const f=Math.min(1,(t-triggered)*2.27);
    top.rotation.x=-1.92*(1-(1-f)**3);
    chest.scale.setScalar(1-.99*Math.min(1,Math.max(0,(t-triggered-.68)*3.2)));
    if(t-triggered>1)chest.visible=false;
  };
}


export function makeShore(scene,map,tex,{reduced,shadows}) {
  const rng=random(map.a*919999|0),biome=BIOMES[map.region],time={value:0};
  scene.background=color(biome.fog);
  scene.fog=new T.Fog(biome.fog,27.5,49);
  const Light=lights(scene,biome,shadows);
  const root=new T.Group();
  const stoneMat=masonry(tex);
  const lamps=details(map,rng,biome,root,stoneMat);
  skyline(map,rng,biome,root,stoneMat);
  root.add(island(map,biome,tex,lamps),tidePool(map,biome,time),weather(map,rng,time,reduced));
  const chest=seaChest(root,map);
  const wells=map.wells.map(well=>{
    const b=new Forge(false);
    b.shell([[0,.68,.68],[.156,.653,.653],[.212,.536,.536],[.361,.569,.569],[.406,.57,.57]],
      [biome.stone,brass,biome.rock,gold],.19,10);
    b.rod([0,.386,0],[0,.43,0],.507,.509,0x32ffae,LIT,18);
    for(const S of [-1,1])b.box([0,.487,0],[.116,.065,.621],0xeaffce,[0,S>0?Math.PI/2:0,0],LIT);
    const mesh=b.build();mesh.position.set(well.x,ground(map,well.x,well.z),well.z);
    root.add(mesh);return mesh;
  });
  scene.add(root);
  return {root,lamps,wells,biome,lights:Light,
    animate(t,hero) {
      time.value=reduced?0:t;
      chest?.(t);
      Light.follow.position.set(hero.x+.33,ground(map,hero.x,hero.z)+2.94,hero.z+.39);
      for(let i=0;i<wells.length;i++)if(map.wells[i].used)wells[i].visible=false;
    }};
}
