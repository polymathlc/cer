// Mesh workshop. Shapes are authored in bind space, with one vertex stream
// per actor. Rigid skin weights let the entire articulated suit draw in one pass.
import * as T from './vendor/three.mjs';
export const TAU=Math.PI*2;
export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
export const color=(c)=>new T.Color(c);
export const mix=(a,b,t)=>color(a).lerp(color(b),t).getHex();
export const bright=(c,n)=>color(c).multiplyScalar(n).getHex();
const radians=(v)=>new T.Euler(...v);
const from=p=>p.isVector3?p:V(...p);
const basis=V(0,1,0);
const cache=new Map();
function shape(key,make){
  if(!cache.has(key)) cache.set(key,make());
  return cache.get(key);
}
const tint=new Map();
function rgb(c){
  if(c?.isColor) return c;
  if(!tint.has(c))tint.set(c,color(c));
  return tint.get(c);
}
export const METAL=.68, LIT=-1.25, FIRE=-2.8;
export function surface() {
  const mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.79});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float finish; varying float vFinish;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vFinish = finish;');
    shader.fragmentShader='varying float vFinish;\n'+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(0.,vFinish); roughnessFactor -= .6*metalnessFactor;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += max(0.,-vFinish)*diffuseColor.rgb;')
      .replace('#include <opaque_fragment>', `
        float rim = pow(1.0 - max(0.,dot(normal,normalize(vViewPosition))), 3.);
        vec3 reflectedSky = mix(vec3(.11,.06,.035),vec3(.87,.91,1.),smoothstep(-.15,.49,reflect(-normalize(vViewPosition),normal).y));
        outgoingLight += (diffuseColor.rgb * reflectedSky + rim*vec3(.34,.49,.53))*metalnessFactor;
        #include <opaque_fragment>
      `);
  };
  return mat;
}

export class Forge {
  constructor(skinned=true) {
    this.pos=[];this.normals=[];this.colors=[];this.finish=[];this.indices=[];
    this.skin=[];this.weights=[];this.bones={};this.list=[];this.part=0;
    this.skinned=skinned;
    this.base=new T.Matrix4();
    if(skinned)this.joint('base',null,[0,0,0]);
  }
  // A group transform is useful for clusters of props and repeated details.
  group(p,angles,scale,draw) {
    const keep=this.base;
    this.base=keep.clone().multiply(new T.Matrix4().compose(from(p),new T.Quaternion().setFromEuler(radians(angles)),typeof scale==='number'?V(scale,scale,scale):from(scale)));
    draw(this);this.base=keep;
  }
  joint(name,parent,at) {
    const bone=new T.Bone(), ancestor=this.bones[parent];
    bone.name=name;
    bone.bindPoint=from(at).clone();
    bone.position.copy(bone.bindPoint);
    if(ancestor) {bone.position.sub(ancestor.bindPoint);ancestor.add(bone);}
    bone.idx=this.list.length;
    bone.home=bone.position.clone();
    this.bones[name]=bone;this.list.push(bone);
    this.part=bone.idx;
    return bone;
  }
  use(name){ this.part=this.bones[name].idx; }
  vertex(p,n,c,finish) {
    this.pos.push(p.x,p.y,p.z);
    this.normals.push(n.x,n.y,n.z);
    const col=rgb(c);
    this.colors.push(col.r,col.g,col.b);
    this.finish.push(finish);
    if(this.skinned){this.skin.push(this.part,0,0,0);this.weights.push(1,0,0,0);}
  }
  mesh(g,p,scale,c,angles=[0,0,0],finish=0) {
    const base=this.pos.length/3;
    const q=angles.isQuaternion?angles:new T.Quaternion().setFromEuler(radians(angles));
    const matrix=new T.Matrix4().compose(from(p),q,from(scale)).premultiply(this.base);
    const normal=new T.Matrix3().getNormalMatrix(matrix);
    const points=g.attributes.position, normals=g.attributes.normal;
    const v=V(), n=V();
    for(let i=0;i<points.count;i++) this.vertex(v.fromBufferAttribute(points,i).applyMatrix4(matrix),
      n.fromBufferAttribute(normals,i).applyMatrix3(normal).normalize(),c,finish);
    const idx=g.index?.array;
    if(idx)for(const i of idx)this.indices.push(base+i);
    else for(let i=0;i<points.count;i++) this.indices.push(base+i);
  }
  box(p,scale,c,angles,finish) {
    this.mesh(shape('box',()=>new T.BoxGeometry(1,1,1)),p,scale,c,angles,finish);
  }
  ball(p,scale,c,angles,finish,n=10) {
    this.mesh(shape('ball'+n,()=>new T.SphereGeometry(1,n,Math.max(5,n*.64|0))),p,scale,c,angles,finish);
  }
  stone(p,scale,c,angles,finish,fine=0) {
    this.mesh(shape('rock'+fine,()=>new T.IcosahedronGeometry(1,fine)),p,scale,c,angles,finish);
  }
  band(p,r,t,c,angles=[Math.PI/2,0,0],finish=METAL,segs=16){
    this.mesh(shape('ring'+[t/r,segs],()=>new T.TorusGeometry(1,t/r,5,segs)),p,[r,r,r],c,angles,finish);
  }
  rod(a,b,r,R,c,finish=0,n=8) {
    const start=from(a),end=from(b),d=end.clone().sub(start);
    const length=d.length();
    if(length<.0001)return;
    const q=new T.Quaternion().setFromUnitVectors(basis,d.normalize());
    const top=Math.round(R/r*100)*.01;
    const geo=shape('rod'+[top,n],()=>new T.CylinderGeometry(top,1,1,n));
    this.mesh(geo,start.clone().lerp(end,.5),[r,length,r],c,q,finish);
  }
  face(points,c,finish=0) {
    const a=points.map(v=>from(v).clone().applyMatrix4(this.base));
    const n=a[1].clone().sub(a[0]).cross(a[2].clone().sub(a[0])).normalize();
    const index=this.pos.length/3;
    for(let i=0;i<a.length;i++)this.vertex(a[i],n,Array.isArray(c)?c[i]:c,finish);
    for(let j=2;j<a.length;j++)this.indices.push(index,index+j-1,index+j);
  }
  // Profile entries [height, half width, half depth, x offset, z offset].
  shell(rows,c,finish=0,sides=10,phase=0) {
    const loops=rows.map(([y,w,d,x=0,z=0])=>Array.from({length:sides},(_,i)=>{
      const a=i/sides*TAU+phase;return [x+Math.sin(a)*w,y,z+Math.cos(a)*d];
    }));
    for(let i=0;i<loops.length-1;i++) {
      const a=loops[i],b=loops[i+1];
      for(let j=0;j<sides;j++){
        const k=(j+1)%sides;
        this.face([a[j],a[k],b[k],b[j]],Array.isArray(c)?c[i%c.length]:c,finish);
      }
    }
    this.face(loops[0].slice().reverse(),Array.isArray(c)?c[0]:c,finish);
    this.face(loops.at(-1),Array.isArray(c)?c.at(-1):c,finish);
  }
  // Smooth tapered splines for horns, tentacles, branches, ropes and tails.
  curve(points,r,R,c,finish=0,n=8,sides=6) {
    const path=new T.CatmullRomCurve3(points.map(from));
    const frames=path.computeFrenetFrames(n,false), a=V(),v=V();
    const start=this.pos.length/3;
    const normalMatrix=new T.Matrix3().getNormalMatrix(this.base);
    for(let i=0;i<=n;i++){
      const at=path.getPointAt(i/n),radius=r+(R-r)*(i/n);
      for(let j=0;j<sides;j++){
        const angle=j*TAU/sides;
        a.copy(frames.normals[i]).multiplyScalar(Math.cos(angle)).addScaledVector(frames.binormals[i],Math.sin(angle));
        v.copy(at).addScaledVector(a,radius).applyMatrix4(this.base);
        this.vertex(v,a.applyMatrix3(normalMatrix).normalize(),Array.isArray(c)?c[Math.min(c.length-1,Math.floor(i*c.length/n))]:c,finish);
        if(i>0){
          const k=start+i*sides+j,l=start+i*sides+(j+1)%sides;
          this.indices.push(k-sides,l-sides,k,l-sides,l,k);
        }
      }
    }
  }
  // A raised ridge and two bevels, useful for feather vanes and edged weapons.
  leaf(a,b,width,c,finish=0,normal=[0,0,1],bend=0) {
    const start=from(a),end=from(b);
    const mid=start.clone().lerp(end,.43), axis=end.clone().sub(start).normalize();
    let across=axis.clone().cross(from(normal)).normalize();
    if(across.lengthSq()<.1)across=V(1,0,0);
    mid.addScaledVector(from(normal),bend);
    const ridge=mid.clone().addScaledVector(from(normal),width*.48);
    const left=mid.clone().addScaledVector(across,width),right=mid.clone().addScaledVector(across,-width);
    this.face([start,left,ridge],c,finish);this.face([ridge,left,end],c,finish);
    this.face([start,ridge,right],bright(c,.78),finish);this.face([ridge,end,right],bright(c,.78),finish);
  }
  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normals,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('finish',new T.Float32BufferAttribute(this.finish,1));
    if(this.skinned) {
      g.setAttribute('skinIndex',new T.Uint16BufferAttribute(this.skin,4));
      g.setAttribute('skinWeight',new T.Float32BufferAttribute(this.weights,4));
    }
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
  build(mat=surface()) {
    const m=this.skinned?new T.SkinnedMesh(this.geometry(),mat):new T.Mesh(this.geometry(),mat);
    if (this.skinned) {
      m.add(this.list[0]);m.bind(new T.Skeleton(this.list));m.bones=this.bones;
      m.frustumCulled=false;
    }
    m.castShadow=true;m.receiveShadow=true;
    return m;
  }
}
export function dispose(root) {
  const seen=new Set();
  root.traverse(obj=>{
    for(const part of [obj.geometry,obj.skeleton,obj.material].flat()) {
      if(!part||seen.has(part)||part.userData?.persistent)continue;
      seen.add(part);part.dispose?.();
    }
  });
  root.removeFromParent();
}
