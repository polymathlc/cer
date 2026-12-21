// Local steering only. The log contains the same five-bit directions as
// keyboard play, and the authoritative replay still resolves every collision.
import {coast,heading} from './engine.mjs';

const length=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const cell=.49,extent=44,side=extent*2+1;
const index=(x,z)=>(x+extent)+(z+extent)*side;
const steps=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,1],[-1,1],[1,-1]];
export function navigation(map) {
  let grid,route=[],goal=null,checked=-1;
  function free(x,z,pad=.55){
    if(Math.hypot(x,z)>coast(map,Math.atan2(z,x))-pad)return false;
    return map.rocks.every(r=>(x-r.x)**2+(z-r.z)**2>(r.radius+pad)**2);
  }
  function clear(a,b){
    const n=Math.ceil(length(a,b)/.24);
    for(let i=1;i<n;i++){
      const t=i/n;
      if(!free(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t,.449))return false;
    }
    return true;
  }
  function build(){
    if(grid)return;
    grid=new Array(side*side);
    for(let x=-extent;x<=extent;x++)for(let z=-extent;z<=extent;z++){
      const X=x*cell,Z=z*cell;
      if(free(X,Z))grid[index(x,z)]={x:X,z:Z,col:x,row:z,id:index(x,z)};
    }
  }
  function nearest(p) {
    let best,dist=Infinity;
    for(const q of grid)if(q){
      const d=(q.x-p.x)**2+(q.z-p.z)**2;
      if(d<dist){best=q;dist=d;}
    }
    return best;
  }
  function destination(p){
    if(free(p.x,p.z,.46))return p;
    build();return nearest(p);
  }
  // A* with a diagonal distance heuristic. Don't cut a blocked corner.
  function plan(a,b) {
    build();
    const start=nearest(a),end=nearest(b);
    if(!end||!start)return [];
    const cost=new Float64Array(grid.length).fill(Infinity);
    const via=new Int32Array(grid.length).fill(-1);
    const queue=[{node:start,score:0,dist:0}];
    cost[start.id]=0;
    while(queue.length){
      let cursor=0;
      for(let i=1;i<queue.length;i++)if(queue[i].score<queue[cursor].score)cursor=i;
      const {node,dist}=queue[cursor];
      queue[cursor]=queue.at(-1);queue.pop();
      if(node===end){
        const reverse=[];
        for(let k=node.id;k!==-1;k=via[k])reverse.push(grid[k]);
        return reverse.reverse();
      }
      if(dist>cost[node.id])continue;
      for(const [x,z] of steps){
        const next=grid[index(node.col+x,node.row+z)];
        if(!next)continue;
        if(x&&z&&(!grid[index(node.col+x,node.row)]||!grid[index(node.col,node.row+z)]))continue;
        const d=dist+(x&&z?Math.SQRT2:1);
        if(cost[next.id]<=d)continue;
        const dx=Math.abs(end.col-next.col),dz=Math.abs(end.row-next.row);
        const heuristic=Math.max(dx,dz)+(Math.SQRT2-1)*Math.min(dx,dz);
        via[next.id]=node.id;cost[next.id]=d;
        queue.push({node:next,score:d+heuristic,dist:d});
      }
    }
    return [];
  }
  function steer(p,t,tick){
    if(clear(p,t)){
      goal=null;route.length=0;return heading(t.x-p.x,t.z-p.z);
    }
    if(!goal||length(t,goal)>.89||tick-checked>24){
      route=plan(p,t);goal={x:t.x,z:t.z};checked=tick;
    }
    while(route.length&&length(route[0],p)<.33)route.shift();
    for(let j=route.length-1;j>0;j--)if(clear(p,route[j])){
      route.splice(0,j);break;
    }
    const q=route[0]||t;
    return heading(q.x-p.x,q.z-p.z);
  }
  return {steer,destination};
}
