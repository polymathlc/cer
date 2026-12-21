// Local renderer, with a quarter-resolution bloom path on HDR-capable
// devices. The mobile/low setting draws directly to the browser framebuffer.
import * as T from './vendor/three.mjs';
import {dispose} from './forge.mjs';
const vertexShader='varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
function material(uniforms,fragmentShader){
  return new T.ShaderMaterial({vertexShader,uniforms,fragmentShader:'varying vec2 v;\n'+fragmentShader,
    depthTest:false,depthWrite:false});
}
function bloom(renderer) {
  const main=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:true,samples:2});
  const a=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  const b=a.clone();
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const scene=new T.Scene();
  const blur=material({img:{value:null},axis:{value:new T.Vector2()},initial:{value:0}},`
    uniform sampler2D img;
    uniform vec2 axis;
    uniform float initial;
    vec3 tap(float amount){
      vec3 c=texture2D(img,v+axis*amount).rgb;
      return initial>.5?min(max(c-.83,vec3(0.)),vec3(8.)):c;
    }
    void main(){
      vec3 c=tap(0.)*.227027;
      c+=(tap(1.384615)+tap(-1.384615))*.316216;
      c+=(tap(3.230769)+tap(-3.230769))*.070270;
      gl_FragColor=vec4(c,1.);
    }`);
  const final=material({img:{value:main.texture},halo:{value:b.texture},wound:{value:0}},`
    uniform sampler2D img;
    uniform sampler2D halo;
    uniform float wound;
    void main(){
      vec3 hdr=texture2D(img,v).rgb+texture2D(halo,v).rgb*.481;
      float d=length((v-.5)*vec2(.9,1.15));
      float edge=smoothstep(.25,.76,d);
      hdr*=1.-edge*.51;
      hdr+=vec3(.89,.058,.024)*wound*edge;
      gl_FragColor=vec4(hdr,1.);
      #include <tonemapping_fragment>
      gl_FragColor.rgb=clamp((gl_FragColor.rgb-.058)*1.034+.067,0.,1.);
      #include <colorspace_fragment>
    }`);
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),blur);
  plane.frustumCulled=false;scene.add(plane);
  return {
    resize(w,h){
      main.setSize(w,h); a.setSize(Math.ceil(w/4),Math.ceil(h/4)); b.setSize(a.width,a.height);
    },
    draw(world,cam,hurt) {
      renderer.setRenderTarget(main);renderer.render(world,cam);
      plane.material=blur;
      blur.uniforms.img.value=main.texture;
      blur.uniforms.axis.value.set(1/a.width,0);blur.uniforms.initial.value=1;
      renderer.setRenderTarget(a);renderer.render(scene,camera);
      blur.uniforms.img.value=a.texture;
      blur.uniforms.axis.value.set(0,1/b.height);blur.uniforms.initial.value=0;
      renderer.setRenderTarget(b);renderer.render(scene,camera);
      final.uniforms.wound.value=hurt;
      plane.material=final;
      renderer.setRenderTarget(null);renderer.render(scene,camera);
    },
    close() {for(const item of [main,a,b,blur,final,plane.geometry])item.dispose();}
  };
}
export function createScreen(canvas,quality,reduced) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  const high=quality==='high'||quality==='auto'&&Math.min(innerWidth,innerHeight)>580 &&
    (navigator.hardwareConcurrency||4)>=4;
  let post=high && renderer.extensions.has('EXT_color_buffer_float') ? bloom(renderer) : null;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.16;
  renderer.shadowMap.enabled=high;
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.info.autoReset=false;
  let w=0,h=0,scale=quality==='low'?.83:high?Math.min(1.48,devicePixelRatio||1):Math.min(devicePixelRatio||1,1.14);
  const stats={frames:0,slow:0,width:0,height:0};
  return {
    renderer, canvas, shadows:high, reduced, stats,
    resize(width,height) {
      const ratio=Math.min(scale,Math.sqrt((high?2550000:1080000)/(width*height)));
      const W=Math.max(1,Math.round(width*ratio)),H=Math.max(1,Math.round(height*ratio));
      if(W===w&&H===h) return;
      w=W;h=H;
      renderer.setSize(w,h,false);post?.resize(w,h);
      stats.width=w;stats.height=h;
    },
    draw(world,camera,hurt=0){
      renderer.info.reset();
      if(post)post.draw(world,camera,reduced?0:hurt);
      else renderer.render(world,camera);
      stats.frames++;
      stats.calls=renderer.info.render.calls;stats.triangles=renderer.info.render.triangles;
    },
    measure(ms) {
      if(quality!=='auto'||ms>200||stats.frames<32) return;
      stats.slow=Math.max(0,stats.slow+(ms>37?1:-.45));
      if(stats.slow>42) {
        stats.slow=0;
        if(scale>.85){scale=Math.max(.79,scale*.8);w=0;}
        else if(post){post.close();post=null;}
        else if(renderer.shadowMap.enabled)renderer.shadowMap.enabled=false;
      }
    },
    clear(scene) {
      scene.traverse(obj=>obj.shadow?.dispose?.());
      dispose(scene);
      renderer.renderLists.dispose();
    },
    close(){
      post?.close();renderer.dispose();renderer.forceContextLoss();
    }
  };
}

export function loadAtlas() {
  return new Promise((resolve,reject)=>{
    new T.TextureLoader().load(new URL('./art/terrain.webp',import.meta.url).href,tex=>{
      tex.colorSpace=T.SRGBColorSpace;
      tex.flipY=false;tex.anisotropy=4;tex.needsUpdate=true;
      resolve(tex);
    },undefined,()=>reject(Error('Could not load the shore textures. Check the connection and try again.')));
  });
}
