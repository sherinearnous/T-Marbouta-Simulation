import test from 'node:test';
import assert from 'node:assert/strict';
import {Replay,chairKey,chairSpot,chairSpots,coldHandoff,positionAt,furnished} from '../src/replay.js';
import {navigation} from '../src/navigation.js';
import {CASHIER,COLD_COUNTERS,COLD_HANDOFF,COLLECTION_POINTS,ENTRIES,HOT,HOT_STATION_X,MIDDLE_ENTRY,OUTDOOR_ENTRY,PICKUP,SIDE_ENTRY,cashierPosition} from '../src/floor-plan.js';

const tables=[
  ...Array.from({length:6},(_,i)=>({id:i+1,seats:i<2?2:4,area:'indoor'})),
  ...Array.from({length:25},(_,i)=>({id:i+7,seats:i<6?2:i<19?4:6,area:'outdoor'})),
];
test('replay moves a source chair to the assigned table and restores it on return and rewind',()=>{
  const loan={entity_id:1,source_table:2,source_seat:0,target_table:1,target_seat:2};
  const r=new Replay({end:9,tables,events:[
    {time:0,event:'arrival',entity_id:1,size:3},
    {time:1,event:'chair_borrowed',...loan},
    {time:1,event:'start',station:'seating',entity_id:1,table:1,seat_indices:[0,1,2],duration:4},
    {time:5,event:'chair_returned',...loan},
    {time:5,event:'departure',entity_id:1}
  ]});
  const key=chairKey(2,0);
  r.seek(2);
  assert.ok(r.movableChairs.has(key));
  assert.equal(r.chairLoans.get(key).target_table,1);
  const p=r.people.get(1);
  assert.ok(chairSpot(p.table,p.seatIndices[2]).borrowed);
  r.seek(6);
  assert.equal(r.chairLoans.size,0);
  r.seek(2);
  assert.equal(r.chairLoans.size,1);
});
test('fryer is to the left of the grill and replay uses their new collection positions',()=>{
  assert.ok(HOT_STATION_X.fryer<HOT_STATION_X.grill&&HOT_STATION_X.grill<HOT_STATION_X.assembly);
  assert.equal(COLLECTION_POINTS.fryer[0],HOT_STATION_X.fryer);
  assert.equal(COLLECTION_POINTS.grill[0],HOT_STATION_X.grill);
});
test('routes keep clear of counters and table footprints',()=>{
  const nav=navigation(furnished(tables));
  const cashier=cashierPosition(0);
  assert.equal(nav.clear([16.3,4.68],[12.5,4.68]),false);
  for(const [from,to] of [...ENTRIES.map(entry=>[entry.inside,cashier]),[cashier,[5.2,-.4]],
    [[5.2,-.4],[-13,-11]],[[-13,-11],[-16.25,7.35]],[cashier,OUTDOOR_ENTRY.door],[OUTDOOR_ENTRY.door,[-3,-8]]]){
    const p=nav.walk(from,to);
    assert.ok(p.length>=2);
    assert.ok(Math.hypot(p.at(-1)[0]-to[0],p.at(-1)[1]-to[1])<1);
    for(let i=1;i<p.length;i++)assert.ok(nav.clear(p[i-1],p[i]));
  }
});
test('the two arrivals use distinct doors and the cashier faces the outdoor entrance',()=>{
  assert.equal(MIDDLE_ENTRY.door[0],HOT.center[0]);
  assert.ok(SIDE_ENTRY.door[1]>HOT.center[1]&&SIDE_ENTRY.door[1]<CASHIER.center[1]);
  assert.equal(CASHIER.center[0],COLD_COUNTERS[0].center[0]);
  assert.ok(Math.sin(CASHIER.turn)*(OUTDOOR_ENTRY.door[0]-CASHIER.center[0])>0);
  const r=new Replay({end:2,tables,events:[1,2].map(entity_id=>({time:1,event:'arrival',entity_id,size:1}))});
  r.seek(1);
  ENTRIES.forEach(({inside},i)=>{
    const p=positionAt(r.people.get(i+1),r.time);
    assert.ok(Math.hypot(p[0]-inside[0],p[1]-inside[1])<.3);
  });
});
test('the cashier event, meal, seating and disposal drive replay',()=>{
  const r=new Replay({end:12,tables,events:[
    {time:0,event:'arrival',station:'entrance',entity_id:1,size:1,menu:'cold',meal:['cold']},
    {time:0,event:'queue',station:'cashier',entity_id:1},
    {time:1,event:'start',station:'cashier',entity_id:1,duration:2},
    {time:1,event:'resource',station:'cashier',staff:1,queue:0,busy:1,available:1},
    {time:3,event:'end',station:'cashier',entity_id:1},
    {time:3,event:'food_wait',station:'pickup',entity_id:1},
    {time:4,event:'cold_ready',station:'cold',entity_id:1},
    {time:5,event:'picked_up',station:'pickup',entity_id:1},
    {time:5,event:'start',station:'seating',entity_id:1,table:1,duration:3},
    {time:8,event:'departure',station:'dispose',entity_id:1}
  ]});
  r.seek(0);
  assert.equal(r.people.get(1).state,'queue');
  r.step();
  assert.equal(r.people.get(1).state,'payment');
  assert.ok(positionAt(r.people.get(1),1.1).every(Number.isFinite));
  r.seek(4);
  assert.equal(r.coldTrays.size,1);
  r.seek(5);
  assert.equal(r.people.get(1).food,true);
  assert.equal(r.people.get(1).state,'dining');
  assert.ok(r.people.get(1).motion.path.some(([x,z])=>Math.hypot(x-PICKUP.customer[0],z-PICKUP.customer[1])<.25));
  r.seek(9);
  assert.equal(r.people.size,0);
  r.seek(1);
  assert.equal(r.people.get(1).state,'payment');
});
test('the cold return stays inside the front wall and pickup follows assembly',()=>{
  assert.equal(COLD_COUNTERS.length,3);
  for(const {center,length,depth,turn} of COLD_COUNTERS){
    const front=center[1]+(length+.19)/2*Math.abs(Math.sin(turn))+(depth+.2)/2*Math.abs(Math.cos(turn));
    assert.ok(front<MIDDLE_ENTRY.door[1]);
  }
  assert.ok(PICKUP.center[0]>HOT.center[0]+HOT.length/2&&PICKUP.center[0]<SIDE_ENTRY.door[0]);
});
test('cold-only collection stays at the cold counter and assigned seats are distinct',()=>{
  const r=new Replay({end:4,tables:[{id:1,seats:6,area:'outdoor'}],events:[
    ...[1,2].map(entity_id=>({time:0,event:'arrival',entity_id,size:1,meal:['cold'],menu:'cold'})),
    ...[1,2].flatMap(entity_id=>[
      {time:1,event:'picked_up',entity_id,station:'cold',stops:['cold']},
      {time:1,event:'start',entity_id,station:'seating',table:1,seat_indices:[entity_id-1],duration:3}
    ])
  ]});
  r.seek(1);
  const [a,b]=[...r.people.values()];
  assert.deepEqual(a.collections.map(stop=>stop.station),['cold']);
  assert.ok(a.motion.path.some(([x,z])=>Math.hypot(x-COLD_HANDOFF.customer[0],z-COLD_HANDOFF.customer[1])<.25));
  const [stop]=a.collections;
  r.seek((stop.start+stop.time)/2);
  assert.notEqual(coldHandoff(r),null);
  assert.notDeepEqual(chairSpots(a.table)[a.seatIndices[0]],chairSpots(b.table)[b.seatIndices[0]]);
});

