/** Find walking routes around the rendered counter and furniture footprints. */
import {CASHIER,COLD_COUNTERS,HOT,PICKUP} from './floor-plan.js';

const STEP=.28, X=-18, Z=-16, COLS=126, ROWS=95;
const KEY=(c,r)=>r*COLS+c;
const EXIT=[-16.25,7.35];
const counterFootprint=({center,length,depth,turn})=>[center,length+.19,depth+.2,turn];
const obstacles=[
  ...[HOT,CASHIER,...COLD_COUNTERS,PICKUP].map(counterFootprint),
  [[-1.35,-7.8],5.29,1.7,Math.PI/2], [[1.45,5.8],5.39,.82,Math.PI/2],
  [[-8.75,6.28],11,.2,0], [[1.1,7.58],5.1,.17,Math.PI/2],
  [[16.5,-1.3],.76,.76,0], [[3.18,8.52],.60,.60,0], [[16.5,2.92],.56,.56,0],
];
const PAD=.34;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
const locate=(c,r)=>[X+c*STEP,Z+r*STEP];
const cell=k=>[k%COLS,Math.floor(k/COLS)];

export {EXIT};
export function navigation(tables){
  const blocks=[...obstacles,...tables.map(t=>{
    const wide=t.style==='lounge'?1.89:t.seats>=6?1.58:t.seats>=4?1.15:.80;
    const depth=t.style==='lounge'?2.45:t.seats>=4?2.09:1.90;
    return [t.position,wide,depth,0];
  })].map(([[x,z],width,depth,turn])=>({x,z,w:width/2+PAD,d:depth/2+PAD,c:Math.cos(turn),s:Math.sin(turn)}));
  const open=new Uint8Array(COLS*ROWS);
  const nearby=new Array(open.length);
  function blocked(x,z,rects){
    return rects?.some(rect=>{
      const dx=x-rect.x,dz=z-rect.z;
      return Math.abs(dx*rect.c-dz*rect.s)<rect.w && Math.abs(dx*rect.s+dz*rect.c)<rect.d;
    });
  }
  for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
    const [x,z]=locate(c,r);
    const floor=x>=-17.62&&x<=16.63&&((x<.42&&z>=-15.44&&z<=7.85)||(x>-.45&&z>=-4.03&&z<=10.0));
    if(!floor)continue;
    const k=KEY(c,r);
    const rects=blocks.filter(rect=>Math.abs(x-rect.x)<=rect.w*Math.abs(rect.c)+rect.d*Math.abs(rect.s)+STEP/2
      && Math.abs(z-rect.z)<=rect.w*Math.abs(rect.s)+rect.d*Math.abs(rect.c)+STEP/2);
    if(rects.length)nearby[k]=rects;
    if(!blocked(x,z,nearby[k]))open[k]=1;
  }
  function nearest(pt,excluded){
    const col=Math.round((pt[0]-X)/STEP),row=Math.round((pt[1]-Z)/STEP);
    let best=-1,min=Infinity;
    for(let radius=0;radius<=12;radius++){
      for(let c=col-radius;c<=col+radius;c++)for(let r=row-radius;r<=row+radius;r++){
        if(c<0||c>=COLS||r<0||r>=ROWS||Math.max(Math.abs(c-col),Math.abs(r-row))!==radius)continue;
        const k=KEY(c,r);
        if(!open[k]||excluded?.has(k))continue;
        const d=distance(pt,locate(c,r));
        if(d<min){min=d;best=k;}
      }
      if(best!==-1&&radius*STEP>=min+STEP)break;
    }
    return best;
  }
  function clear(a,b) {
    const count=Math.max(1,Math.ceil(distance(a,b)/(STEP/3)));
    for(let i=0;i<=count;i++){
      const t=i/count,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
      const c=Math.round((x-X)/STEP),r=Math.round((z-Z)/STEP);
      if(c<0||c>=COLS||r<0||r>=ROWS||!open[KEY(c,r)]||blocked(x,z,nearby[KEY(c,r)]))return false;
    }
    return true;
  }
  const paths=new Map(), seen=new Int32Array(open.length), parents=new Int32Array(open.length), candidates=new Int32Array(open.length);
  let serial=0;
  function walk(from,to){
    const start=nearest(from),end=nearest(to);
    if(start<0||end<0)return [from];
    const begin=locate(...cell(start)),target=locate(...cell(end));
    const origin=clear(from,begin)?from:begin;
    if(clear(origin,target))return [origin,target];
    const key=start+':'+end;
    if(paths.has(key))return [origin,...paths.get(key)];
    serial++;
    let head=0,tail=1;
    candidates[0]=start;seen[start]=serial;parents[start]=-1;
    while(head<tail&&seen[end]!==serial){
      const at=candidates[head++],[c,r]=cell(at);
      for(const [dc,dr] of dirs){
        const x=c+dc,y=r+dr,k=KEY(x,y);
        if(x<0||x>=COLS||y<0||y>=ROWS||!open[k]||seen[k]===serial)continue;
        if(dc&&dr&&(!open[KEY(x,r)]||!open[KEY(c,y)]))continue;
        seen[k]=serial;parents[k]=at;candidates[tail++]=k;
      }
    }
    if(seen[end]!==serial)return [origin];
    const raw=[];
    for(let at=end;at!==-1;at=parents[at])raw.push(locate(...cell(at)));
    raw.reverse();
    const smoothed=[raw[0]];
    for(let i=0;i<raw.length-1;){
      let j=i+1;
      while(j+1<raw.length&&j<i+18&&clear(raw[i],raw[j+1]))j++;
      smoothed.push(raw[j]);i=j;
    }
    if(paths.size>2500)paths.clear();
    paths.set(key,smoothed);
    return [origin,...smoothed];
  }
  function free(pt,used){
    const k=nearest(pt,used);
    if(k<0)return pt;
    used?.add(k);
    return locate(...cell(k));
  }
  return {walk,free,clear};
}

