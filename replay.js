import {EXIT,navigation} from './navigation.js';
import {COLLECTION_POINTS,ENTRIES,MIDDLE_ENTRY,cashierPosition} from './floor-plan.js';

export const colors={arriving:'#fdae61',queue:'#ffca6d',payment:'#e784b3',food:'#58c9df',
  pickup:'#77a7fd',search:'#e9ba78',dining:'#8dd4a0',leaving:'#d5c7fb'};

const places={drink:COLLECTION_POINTS.drink,seating:[-.5,3.6]};
const qspots={cashier:[12.63,3.77],seating:[-2.35,3.7],drink:[-3.15,-6.75]};

export function furnished(tables=[]){
  const areas={indoor:0,outdoor:0};
  return tables.map(t=>{
    const i=areas[t.area]++;
    if(t.area==='indoor'){
      return {...t,position:[[4.5,3.2],[6.72,3.1],[9.55,7.25],[4.5,7.5],[6.72,7.4],[10.55,4.57]][i]||
        [3+i%4*2.8,8+Math.floor(i/4)*2.7]};
    }
    const position=[-15.25+Math.floor(i/7)*3.55,-12.35+(i%7)*2.66];
    return {...t,position,style:t.seats>=6&&i>=19?'lounge':i%4===2?'round':i%4===1?'linen':'wood'};
  });
}
export function tableShape(t){
  if(t.style==='lounge')return {wide:1.65,depth:.7,height:.42};
  return {wide:t.seats>=6?1.58:t.seats>=4?1.15:.80,depth:t.seats>=4?.86:.67,height:.68};
}
export function chairSpots(t){
  const {wide,depth}=tableShape(t);
  const count=Math.max(1,Math.ceil(t.seats/2));
  return Array.from({length:t.seats},(_,i)=>{
    const side=i<count?-1:1,j=i%count;
    return {x:(j-(count-1)/2)*wide/count,z:side*(depth/2+(t.style==='lounge'?.45:.32))};
  });
}
function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1]);}

export class Replay {
  constructor(result){
    this.events=result?.events||[];
    this.end=result?.end||0;
    this.ordersPerWorker=result?.config?.orders_per_worker||{};
    this.tables=furnished(result?.tables);
    this.tableMap=new Map(this.tables.map(t=>[t.id,t]));
    this.nav=navigation(this.tables);
    this.reset();
  }
  reset(){
    this.index=0;this.time=0;this.people=new Map();this.resources={};this.jobs={};
    this.coldTrays=new Set();this.tableStates={};this.occupiedSeats={};this.queues={};
    this.system={wip:0,persons:0,occupied:0,seats:0,throughput:0,average_wait:null};
    this.chart=[{time:0,cashier:0,seating:0}];this.lastChart=-1;
  }
  target(p,to,e,budget=.24){
    const stops=p.pickupAt===e.time?p.pickupStops:[];
    if(!stops.length&&distance(p.motion.requested||p.motion.target,to)<.03)return;
    const from=stops.length?p.pickupOrigin:positionAt(p,e.time);
    const markers=[];
    const path=[from];
    const handoffs=new Set();
    for(const station of stops){
      const route=this.nav.walk(path.at(-1),COLLECTION_POINTS[station]);
      // A pathfinder may snap an endpoint when starting next to furniture.
      path.push(...route.slice(1));
      const begin=path.length-1;
      if(station==='cold'){
        handoffs.add(path.length);
        path.push(path.at(-1));
      }
      markers.push({station,begin,index:path.length-1});
    }
    const tail=this.nav.walk(path.at(-1),to);
    path.push(...tail.slice(1));
    const distanceAt=[0];
    for(let i=1;i<path.length;i++)distanceAt.push(distanceAt[i-1]+(handoffs.has(i)?12:distance(path[i-1],path[i])));
    const length=distanceAt.at(-1);
    const duration=Math.min(budget+(handoffs.size?.16:0),length*.013);
    p.motion={path,distanceAt,length,requested:to,target:path.at(-1),start:e.time,duration};
    if(stops.length){
      const at=index=>e.time+(length?distanceAt[index]/length*duration:0);
      p.collections=markers.map(({station,begin,index})=>({station,start:at(begin),time:at(index)}));
    }
  }
  removeFrom(p,e) {
    if(!p.queue)return;
    const name=p.queue;
    const q=this.queues[name], index=q.indexOf(p.id);
    if(index>=0)q.splice(index,1);
    delete p.queue;
    this.arrange(name,e);
  }
  arrange(name,e){
    const q=this.queues[name],point=qspots[name],used=new Set();
    q.sort((a,b)=>this.people.get(a).priority-this.people.get(b).priority||
                   this.people.get(a).entered-this.people.get(b).entered||a-b);
    q.forEach((id,i)=>{
      const target=this.nav.free(name==='cashier'
        ? [point[0]-.58*Math.floor(i/5),point[1]-.68*(i%5)]
        : [point[0]+Math.floor(i/5)*.68,point[1]+i%5*.68],used);
      this.target(this.people.get(id),target,e,.25);
    });
  }
  apply(e){
    const {event,station:name,entity_id:id}=e;
    if(event==='system'){this.system=e;return;}
    if(event==='resource'||event==='seating_state'){this.resources[name]=e;return;}
    if(event==='start'||event==='end'){
      const jobs=(this.jobs[name] ||= new Map());
      if(event==='start')jobs.set(id,{start:e.time,end:e.time+e.duration});
      else jobs.delete(id);
    }
    if(event==='table'){
      this.tableStates[e.table]=e.state;this.occupiedSeats[e.table]=e.occupied_seats??Number(e.state==='occupied');
      return;
    }
    if(event==='arrival'){
      const entry=ENTRIES[(id-1)%ENTRIES.length]||MIDDLE_ENTRY;
      this.people.set(id,{id,size:e.size,menu:e.menu,meal:e.meal,food:false,state:'arriving',motion:{target:this.nav.free(entry.inside)},entered:e.time});
      return;
    }
    const p=this.people.get(id);
    if(!p)return;
    if(event==='departure'){
      this.removeFrom(p,e);this.coldTrays.delete(id);
      if(e.reason==='capacity'){this.people.delete(id);return;}
      p.state='leaving';p.food=p.food&&p.pickupAt===e.time;delete p.table;
      this.target(p,EXIT,e,.43);
      p.leaveAt=e.time+(p.motion.duration||0);
      return;
    }
    if(event==='cold_ready'){this.coldTrays.add(id);return;}
    if(event==='picked_up'){
      p.food=true;this.coldTrays.delete(id);p.state='pickup';
      p.pickupStops=e.stops?.filter(station=>COLLECTION_POINTS[station])||[COLLECTION_POINTS[name]?name:'pickup'];
      if(!p.pickupStops.length)p.pickupStops=['pickup'];
      p.pickupOrigin=positionAt(p,e.time);
      p.pickupAt=e.time;
      this.target(p,COLLECTION_POINTS[p.pickupStops.at(-1)],e,.28);return;
    }
    if(event==='food_wait'){
      this.removeFrom(p,e);p.state='food';
      const lane=(id*7)%13;
      this.target(p,[4+lane*.71,-.76+(Math.floor(id/13)%3)*.57],e,.34);return;
    }
    if(event==='queue'&&qspots[name]){
      this.removeFrom(p,e);
      p.queue=name;p.priority=e.priority||0;p.entered=e.time;
      p.state=name==='seating'?'search':name==='drink'?'pickup':'queue';
      (this.queues[name] ||= []).push(id);this.arrange(name,e);return;
    }
    if(event==='start'&&(qspots[name]||name==='seating')){
      this.removeFrom(p,e);
      const table=this.tableMap.get(e.table);
      p.state=name==='seating'?'dining':name==='cashier'?'payment':'pickup';
      if(name==='seating'&&table){
        p.table=table;
        p.seatIndices=e.seat_indices||[0];
        const [x,z]=table.position,spot=chairSpots(table)[p.seatIndices[0]];
        this.target(p,[x+spot.x,z+Math.sign(spot.z)*1.7],e,Math.min(.43,e.duration));
      }else{
        delete p.table;
        const occupied=Array.from(this.jobs[name].keys()).indexOf(id);
        const to=name==='cashier'?cashierPosition(Math.floor(Math.max(0,occupied)/(this.ordersPerWorker[name]||1))):places[name];
        this.target(p,to,e,Math.min(.34,e.duration));
      }
      return;
    }
    if(event==='renege')this.removeFrom(p,e);
  }
  trim(t){for(const [id,p] of this.people)if(p.leaveAt!==undefined&&(p.leaveAt<=t||t>=this.end))this.people.delete(id);}
  record(t){
    if(t-this.lastChart<.75)return;
    this.lastChart=t;
    this.chart.push({time:t,...Object.fromEntries(Object.entries(this.resources).map(([k,r])=>[k,r.queue]))});
    if(this.chart.length>600)this.chart.shift();
  }
  seek(t){
    t=Math.max(0,Math.min(t,this.end));
    if(t<this.time)this.reset();
    while(this.index<this.events.length&&this.events[this.index].time<=t){
      const e=this.events[this.index++];
      this.apply(e);this.record(e.time);
    }
    this.time=t;this.trim(t);this.record(t);
  }
  step(){
    if(this.index>=this.events.length){this.seek(this.end);return;}
    const e=this.events[this.index++];
    this.apply(e);this.record(e.time);this.time=e.time;this.trim(e.time);
  }
  snapshot(){
    const byArea={indoor:{total:0,occupied:0,seats:0,seated:0},outdoor:{total:0,occupied:0,seats:0,seated:0}};
    for(const t of this.tables){
      byArea[t.area].total++;
      byArea[t.area].seats+=t.seats;
      byArea[t.area].seated+=this.occupiedSeats[t.id]||0;
      if(this.tableStates[t.id]==='occupied')byArea[t.area].occupied++;
    }
    return {time:this.time,end:this.end,system:{...this.system},resources:{...this.resources},chart:[...this.chart],byArea};
  }
}
export function coldHandoff(replay){
  if(!replay)return null;
  for(const person of replay.people.values()){
    const stop=person.collections?.find(item=>item.station==='cold'&&replay.time>=item.start&&replay.time<item.time);
    if(stop)return (replay.time-stop.start)/(stop.time-stop.start);
  }
  return null;
}
export function positionAt(p,t){
  const m=p.motion;
  if(!m?.duration||!m.length)return m?.target||MIDDLE_ENTRY.inside;
  const traveled=Math.min(1,Math.max(0,(t-m.start)/m.duration))*m.length;
  const index=m.distanceAt.findIndex(d=>d>=traveled);
  if(index<=0)return m.path[0];
  const a=m.path[index-1],b=m.path[index],part=(traveled-m.distanceAt[index-1])/(m.distanceAt[index]-m.distanceAt[index-1]||1);
  return a.map((v,i)=>v+(b[i]-v)*part);
}

