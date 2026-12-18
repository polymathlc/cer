// All coordinates are fractions of the uncropped photograph, clockwise from top left.
export const whole = [[0,0],[1,0],[1,1],[0,1]];
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
export function valid(q) {
  return q.length === 4 && q.every((p,i) => p.every(v => v>=0 && v<=1) &&
    cross(p,q[(i+1)%4],q[(i+2)%4]) > .006);
}

export function canvas(w,h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1,Math.round(w));
  c.height = Math.max(1,Math.round(h));
  return c;
}

export function resize(source, limit) {
  const w = source.videoWidth || source.width, h = source.videoHeight || source.height;
  if (Math.min(w,h)<64) throw Error('Image too small. Take a closer picture.');
  const s = Math.min(1,limit/Math.max(w,h));
  const c = canvas(w*s,h*s), ctx = c.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0,0,c.width,c.height);
  ctx.drawImage(source,0,0,c.width,c.height);
  return c;
}

// Estimate a paper/background threshold by maximizing between-class variance.
function threshold(gray) {
  const counts = new Uint32Array(256);
  let sum=0, score=0, cut=0, left=0, n=0;
  for (const v of gray) { counts[v]++; sum+=v; }
  for (let i=0;i<255;i++) {
    n+=counts[i]; left+=counts[i]*i;
    const rest=gray.length-n;
    if (!n || !rest) continue;
    const delta=(sum-left)/rest-left/n;
    const variance=n*rest*delta*delta;
    if (variance>score) { score=variance; cut=(left/n+(sum-left)/rest)/2; }
  }
  return Math.max(100,cut);
}

// Keep the outer edges of the largest bright connected component. Simplify its convex
// hull to four corners, rejecting partial, high-distortion or low-contrast guesses.
export function detect(image) {
  const c=resize(image,480), w=c.width, h=c.height;
  const rgba=c.getContext('2d').getImageData(0,0,w,h).data;
  const gray=Uint8Array.from({length:w*h},(_,i)=> (rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4);
  const cut=threshold(gray), seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
  let largest=0, edges=[];
  for (let i=0;i<gray.length;i++) {
    if (seen[i] || gray[i]<cut) continue;
    let end=1;
    queue[0]=i; seen[i]=1;
    for (let k=0;k<end;k++) {
      const j=queue[k];
      for (const v of [j-1,j+1,j-w,j+w]) {
        if (v<0 || v>=gray.length || seen[v] || gray[v]<cut || Math.abs(j%w-v%w)>1) continue;
        seen[v]=1; queue[end++]=v;
      }
    }
    if (end<=largest || end<w*h*.12) continue;
    largest=end;
    const left=new Int32Array(h).fill(w),right=new Int32Array(h).fill(-1);
    for(let k=0;k<end;k++){
      const x=queue[k]%w,y=Math.floor(queue[k]/w);
      left[y]=Math.min(x,left[y]); right[y]=Math.max(x,right[y]);
    }
    edges=[];
    for(let y=0;y<h;y++) if (right[y]>=left[y]) edges.push([left[y],y],[right[y],y]);
  }
  if (!edges.length || largest>w*h*.94) return null;
  function chain(points) {
    const a=[];
    for(const p of points) {
      while(a.length>1 && cross(a.at(-2),a.at(-1),p)<=0) a.pop();
      a.push(p);
    }
    a.pop();
    return a;
  }
  edges.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const hull=chain(edges).concat(chain(edges.reverse()));
  while(hull.length>4) {
    const n=hull.length;
    const loss=hull.map((p,i)=>cross(hull[(i+n-1)%n],p,hull[(i+1)%n]));
    hull.splice(loss.indexOf(Math.min(...loss)),1);
  }
  if (hull.length!==4 || hull.some(([x,y])=>x<2||y<2||x>=w-2||y>=h-2)) return null;
  const start=hull.reduce((k,[x,y],i)=>x+y<hull[k][0]+hull[k][1]?i:k,0);
  const q=hull.map((_,i)=>{
    const [x,y]=hull[(start+i)%4];
    return [(x+.5)/w,(y+.5)/h];
  });
  const area=(cross(q[0],q[1],q[2])+cross(q[0],q[2],q[3]))/2;
  const fill=largest/(w*h*area);
  const contrast=hull.map(([x,y])=>gray[y*w+x]-gray[(y+(y<h/2?-2:2))*w+x]);
  return valid(q) && fill>.62 && fill<1.16 && contrast.filter(d=>d>22).length>=2 ? q : null;
}

// Inverse projective mapping from a unit rectangle to the quadrilateral. Bilinear
// sampling retains colour, faint pencil lines and handwriting. No AI redraw.
export function flatten(src,q) {
  if (!valid(q)) throw Error('Corners must outline one page without crossing.');
  const W=src.width,H=src.height;
  const [a,b,c,d]=q.map(([x,y])=>[x*(W-1),y*(H-1)]);
  const dist=(p,r)=>Math.hypot(p[0]-r[0],p[1]-r[1]);
  const out=canvas((dist(a,b)+dist(c,d))/2+1,(dist(b,c)+dist(d,a))/2+1);
  const {width:w,height:h}=out;
  if (Math.min(w,h)<32) throw Error('The crop is too narrow. Move the corners apart.');
  const u=b[0]-c[0],v=d[0]-c[0],s=b[1]-c[1],t=d[1]-c[1];
  const dx=a[0]-b[0]+c[0]-d[0],dy=a[1]-b[1]+c[1]-d[1];
  const det=u*t-v*s, g=(dx*t-dy*v)/det, k=(dy*u-dx*s)/det;
  const coeff=i=>[(b[i]*(1+g)-a[i])/(w-1),(d[i]*(1+k)-a[i])/(h-1)];
  const [xx,xy]=coeff(0),[yx,yy]=coeff(1);
  const input=src.getContext('2d').getImageData(0,0,W,H).data;
  const ctx=out.getContext('2d'), pixels=ctx.createImageData(w,h), data=pixels.data;
  for(let y=0,j=0;y<h;y++) for(let x=0;x<w;x++,j+=4) {
    const z=1+g*x/(w-1)+k*y/(h-1);
    const X=Math.max(0,Math.min(W-1,(xx*x+xy*y+a[0])/z));
    const Y=Math.max(0,Math.min(H-1,(yx*x+yy*y+a[1])/z));
    const ix=Math.min(W-2,Math.floor(X)),iy=Math.min(H-2,Math.floor(Y));
    const fx=X-ix,fy=Y-iy;
    for(let i=0;i<3;i++) {
      const p=(iy*W+ix)*4+i,r=p+4*W;
      data[j+i]=(1-fy)*((1-fx)*input[p]+fx*input[p+4])+fy*((1-fx)*input[r]+fx*input[r+4]);
    }
    data[j+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  return out;
}

export function rotate(image,turns) {
  const {width:w,height:h}=image;
  const c=turns%2 ? canvas(h,w) : canvas(w,h), ctx=c.getContext('2d');
  ctx.translate(c.width/2,c.height/2);
  ctx.rotate(turns*Math.PI/2);
  ctx.drawImage(image,-w/2,-h/2);
  return c;
}

// Single-page PDF with the image contained inside A4. Offsets are byte lengths.
export function pdf(image) {
  const {width:w,height:h}=image;
  const [W,H]=w>h?[841.8898,595.2756]:[595.2756,841.8898];
  const scale=Math.min(W/w,H/h), x=w*scale,y=h*scale;
  const jpeg=Uint8Array.from(atob(image.toDataURL('image/jpeg',.96).split(',')[1]),c=>c.charCodeAt(0));
  const draw='q '+[x,0,0,y,(W-x)/2,(H-y)/2].map(n=>n.toFixed(5)).join(' ')+' cm /Scan Do Q\n';
  const parts=[], offsets=[];
  let length=0;
  function write(chunk){parts.push(chunk); length+=chunk.length;}
  function obj(n,body){offsets.push(length);write(n+' 0 obj\n'+body+'\nendobj\n');}
  write('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>');
  obj(4,'<< /Length '+draw.length+' >>\nstream\n'+draw+'endstream');
  offsets.push(length);
  write('5 0 obj\n<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');
  write(jpeg); write('\nendstream\nendobj\n');
  const xref=length;
  write('xref\n0 6\n0000000000 65535 f \n');
  offsets.forEach(n=>write(String(n).padStart(10,'0')+' 00000 n \n'));
  write('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
}
