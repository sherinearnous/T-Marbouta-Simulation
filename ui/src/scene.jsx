import React, {memo,useEffect,useMemo,useRef} from 'react';
import {Canvas,useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';
import CameraRig from './camera.jsx';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {chairKey,chairSpot,chairSpots,coldHandoff,tableShape} from './replay.js';
import {DisplayMeal,Dolls,StaffDoll} from './dolls.jsx';
import {CASHIER,COLD_COUNTERS,COLD_HANDOFF,HOT,HOT_STATION_X,MIDDLE_ENTRY,OUTDOOR_ENTRY,PICKUP,SIDE_ENTRY,cashierPosition} from './floor-plan.js';
import StaticMeshBatch from './static-mesh-batch.jsx';

const wood='#b97842', pale='#cf985d', dark='#594032', steel='#a0a294', teal='#45634a';
const states={free:'#d29c62',occupied:'#abbe81',dirty:'#c46e55'};
const rounded=new RoundedBoxGeometry(1,1,1,3,.12);
const ground=([x,z])=>[x,0,z];
const sceneCamera={position:[24,27,34],fov:42,near:.08,far:170};
const rendererOptions={antialias:true};
function Box({at=[0,0,0],size=[1,1,1],color=wood,rotation,opacity=1}){
  return <mesh position={at} rotation={rotation}><boxGeometry args={size}/><meshStandardMaterial color={color} transparent={opacity<1} opacity={opacity}/></mesh>;
}
function SoftBox({at=[0,0,0],size=[1,1,1],color=wood}){
  return <mesh position={at} scale={size} geometry={rounded}><meshStandardMaterial color={color} roughness={.8}/></mesh>;
}
function Cylinder({at,size,color}){
  return <mesh position={at}><cylinderGeometry args={size}/><meshStandardMaterial color={color}/></mesh>;
}
function Leaf({at,color,scale}){
  return <mesh position={at} scale={scale}><icosahedronGeometry args={[1,1]}/><meshStandardMaterial color={color} flatShading/></mesh>;
}
function Plant({at,size=1}){
  return <group position={at} scale={size}>
    <Cylinder at={[0,.28,0]} size={[.43,.31,.56,8]} color="#b57659"/>
    <Cylinder at={[0,.62,0]} size={[.055,.07,.76,7]} color={dark}/>
    <Leaf at={[.25,1.32,0]} color="#739468" scale={[.34,.64,.3]}/>
    <Leaf at={[-.24,1.15,.06]} color="#456d51" scale={[.35,.56,.28]}/>
    <Leaf at={[.1,1.6,-.12]} color="#527c55" scale={[.28,.61,.26]}/>
  </group>;
}
function Sign({text,at,color='#27483b',accent='#f1ecda',width=2}){
  const map=useMemo(()=>{
    const cn=document.createElement('canvas');cn.width=512;cn.height=128;
    const g=cn.getContext('2d');g.fillStyle=color;g.roundRect(4,10,504,106,20);g.fill();
    g.strokeStyle='#d5b17b';g.lineWidth=4;g.stroke();
    g.fillStyle=accent;g.textAlign='center';g.textBaseline='middle';g.font='bold 45px Georgia';
    g.fillText(text,256,64,471);
    const tex=new THREE.CanvasTexture(cn);tex.colorSpace=THREE.SRGBColorSpace;return tex;
  },[text,color,accent]);
  useEffect(()=>()=>map.dispose(),[map]);
  return <sprite position={at} scale={[width,width/4,1]}><spriteMaterial map={map} depthWrite={false}/></sprite>;
}
function Glazing({length=12,at=[0,0,0],turn=0}){
  return <group position={at} rotation={[0,turn,0]}>
    <Box at={[0,.28,0]} size={[length,.56,.12]} color="#53635b"/>
    <Box at={[0,1.62,0]} size={[length,2.2,.08]} color="#afc8b9" opacity={.16}/>
    {[.56,2.53].map(y=><Box key={y} at={[0,y,0]} size={[length,.07,.13]} color="#344941"/>)}
    {Array.from({length:Math.ceil(length/2)+1},(_,i)=><Box key={i} at={[-length/2+i*length/Math.ceil(length/2),1.51,0]} size={[.077,2.1,.12]} color="#344941"/>)}
  </group>;
}
function Counter({at,length=5,depth=1.3,turn=0,color=wood}){
  return <group position={at} rotation={[0,turn,0]}>
    <Box at={[0,.55,0]} size={[length,1.1,depth]} color={color}/>
    <Box at={[0,1.14,0]} size={[length+.19,.16,depth+.2]} color="#e8c89c"/>
    {Array.from({length:Math.ceil(length/.26)},(_,i)=><Box key={i} at={[-length/2+.08+i*.26,.57,depth/2+.01]} size={[.022,1,.022]} color="#76583d"/>)}
    <Box at={[0,.1,depth/2+.015]} size={[length,.16,.03]} color={dark}/>
    <Box at={[0,1.085,depth/2+.03]} size={[length+.1,.045,.06]} color="#c99953"/>
  </group>;
}
function Doorway({at,turn=0}){
  return <group position={ground(at)} rotation={[0,turn,0]}>
    <Box at={[0,.046,0]} size={[2.27,.026,.87]} color="#c49a67"/>
    {[-1.05,1.05].map(x=><Box key={x} at={[x,1.28,0]} size={[.11,2.56,.15]} color="#42594a"/>)}
    <Box at={[0,2.55,0]} size={[2.2,.12,.15]} color="#42594a"/>
    <Box at={[0,2.48,0]} size={[2.07,.035,.16]} color="#d5ad6d"/>
  </group>;
}
function Stool({at,shade='#425f57',turn=0}){
  return <group position={at} rotation={[0,turn,0]}>
    <Box at={[0,.34,0]} size={[.50,.12,.50]} color={shade}/>
    {[-.19,.19].flatMap(x=>[-.19,.19].map(z=><Box key={x+','+z} at={[x,.17,z]} size={[.055,.34,.055]} color={pale}/>))}
    <Box at={[0,.64,.23]} size={[.48,.14,.07]} color={pale}/>
    {[-.19,.19].map(x=><Box key={x} at={[x,.5,.23]} size={[.055,.36,.055]} color={pale}/>)}
  </group>;
}
function MovableChair({table,index,home,shade,replay}){
  const chair=useRef();
  useFrame(()=>{
    const mesh=chair.current,r=replay.current;
    if(!mesh)return;
    const loan=r?.chairLoans.get(chairKey(table.id,index));
    const host=loan&&r.tableMap.get(loan.target_table);
    if(!host){
      mesh.position.set(home.x,0,home.z);
      mesh.rotation.y=home.facing+Math.PI;
      return;
    }
    const spot=chairSpot(host,loan.target_seat);
    const progress=THREE.MathUtils.clamp((r.time-loan.time)/.075,0,1);
    mesh.position.set(
      THREE.MathUtils.lerp(home.x,host.position[0]-table.position[0]+spot.x,progress),
      Math.sin(progress*Math.PI)*.13,
      THREE.MathUtils.lerp(home.z,host.position[1]-table.position[1]+spot.z,progress)
    );
    mesh.rotation.y=THREE.MathUtils.lerp(home.facing+Math.PI,spot.facing+Math.PI,progress);
  });
  return <group ref={chair} position={[home.x,0,home.z]} userData={{live:true}}>
    <StaticMeshBatch><Stool at={[0,0,0]} shade={shade}/></StaticMeshBatch>
  </group>;
}
function TableMesh({t,replay}){
  const top=useRef();
  const previous=useRef(null);
  const {wide,depth,height}=tableShape(t);
  const lounge=t.style==='lounge',round=t.style==='round';
  useFrame(()=>{
    const state=replay.current?.tableStates[t.id]||'free';
    if(top.current&&previous.current!==state){
      top.current.color.set(states[state]);
      previous.current=state;
    }
  });
  return <group position={[t.position[0],0,t.position[1]]}>
    <mesh position={[0,height,0]} userData={{live:true}}>
      {round?<cylinderGeometry args={[wide*.50,wide*.50,.10,22]}/>:<boxGeometry args={[wide,.10,depth]}/>}
      <meshStandardMaterial ref={top} color={pale}/>
    </mesh>
    {[-.32,.32].map(x=><Box key={x} at={[x*wide,height*.47,0]} size={[.075,height*.94,.11]} color="#644e3d"/>)}
    {lounge?[-1,1].map(side=><Sofa key={side} side={side} depth={depth} width={wide} color={t.id%2?'#567360':'#a86556'}/>):
      chairSpots(t).map((spot,i)=>{
        const shade=i%3===0?'#a4614c':'#52684f';
        return replay.current?.movableChairs.has(chairKey(t.id,i))
          ? <MovableChair key={i} table={t} index={i} home={spot} shade={shade} replay={replay}/>
          : <Stool key={i} at={[spot.x,0,spot.z]} shade={shade} turn={spot.facing+Math.PI}/>;
      })}
    {t.style==='linen'&&<Gingham at={[0,height+.054,0]} size={Math.min(wide,depth)*.65}/>}
    <Cylinder at={[0,height+.097,0]} size={[.068,.059,.082,10]} color={lounge?'#aa6247':'#dedfbe'}/>
  </group>;
}
function Sofa({side,depth,width,color}){
  return <group position={[0,0,side*(depth/2+.45)]}>
    <SoftBox at={[0,.19,0]} size={[width+.24,.32,.61]} color="#74543e"/>
    <SoftBox at={[0,.48,side*.27]} size={[width+.26,.45,.19]} color={color}/>
    {[-1,0,1].map(i=><SoftBox key={i} at={[i*width/3,.39,0]} size={[width/3-.025,.20,.48]} color={color}/>)}
    {[-1,1].map(i=><SoftBox key={i} at={[i*(width*.5+.11),.44,0]} size={[.19,.25,.58]} color={color}/>)}
    <SoftBox at={[width*.31,.57,side*.15]} size={[.27,.22,.17]} color="#dbac65"/>
  </group>;
}
function Gingham({at,size=1}){
  const texture=useMemo(()=>{
    const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fae6ba';ctx.fillRect(0,0,64,64);
    ctx.fillStyle='#a7473e66';
    for(let i=0;i<64;i+=16){ctx.fillRect(i,0,8,64);ctx.fillRect(0,i,64,8);}
    const out=new THREE.CanvasTexture(canvas);out.colorSpace=THREE.SRGBColorSpace;return out;
  },[]);
  useEffect(()=>()=>texture.dispose(),[texture]);
  return <mesh position={at} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[size,size]}/><meshStandardMaterial map={texture} roughness={.9}/></mesh>;
}
function Lantern({at,color='#d85f48'}){
  return <group position={at}>
    <Cylinder at={[0,.34,0]} size={[.025,.025,.56,8]} color="#694634"/>
    <mesh><sphereGeometry args={[.245,14,10]}/><meshStandardMaterial color={color} emissive="#b85431" emissiveIntensity={.25}/></mesh>
    <Cylinder at={[0,-.175,0]} size={[.09,.09,.08,10]} color="#b6864c"/>
  </group>;
}
function Staff({name,at,phase,replay,jobIndex=0,visibleIndex=0,slots=1,look=0}){
  const ring=useRef(),model=useRef(),actor=useRef(),arms=useRef();
  useFrame(()=>{
    const r=replay.current;
    const job=Array.from(r?.jobs[name]?.values()||[])[jobIndex*slots];
    const pass=name==='cold'&&jobIndex===0?coldHandoff(r):null;
    const scheduled=r?.resources[name]?.staff;
    if(model.current)model.current.visible=scheduled===undefined||visibleIndex<scheduled;
    if(actor.current){
      const activity=job?Math.sin((r.time-job.start)*18):0;
      actor.current.rotation.y=activity*.19;
      actor.current.position.z=pass!==null?.34*Math.sin(pass*Math.PI):(job?.045+Math.abs(activity)*.065:0);
    }
    if(arms.current){
      arms.current.visible=pass!==null;
      if(pass!==null)arms.current.scale.z=1+pass*1.55;
    }
    if(ring.current){
      ring.current.visible=Boolean(job);
      if(job){
        const progress=THREE.MathUtils.clamp((r.time-job.start)/(job.end-job.start||1),.05,1);
        const geometry=ring.current.geometry;
        geometry.setDrawRange(0,Math.max(3,Math.floor(geometry.index.count*progress/3)*3));
      }
    }
  });
  return <group ref={model} position={at} rotation={[0,look,0]} userData={{live:true}}>
    <group ref={actor} position={[0,.19,0]}><StaticMeshBatch><StaffDoll id={phase} palette={name==='cashier'?'#a75442':'#496752'}/></StaticMeshBatch></group>
    {name==='cold'&&jobIndex===0&&<group ref={arms} position={[0,1.29,.23]} visible={false}>
      {[-.17,.17].map(x=><group key={x} position={[x,0,0]}>
        <SoftBox at={[0,0,.23]} size={[.105,.105,.43]} color="#496752"/>
        <SoftBox at={[0,0,.44]} size={[.13,.095,.10]} color="#d4a077"/>
      </group>)}
    </group>}
    <mesh ref={ring} position={[0,1.97,0]} rotation={[-Math.PI/2,0,0]} visible={false}><torusGeometry args={[.32,.033,8,32]}/><meshBasicMaterial color="#ffe491"/></mesh>
  </group>;
}
const Architecture=memo(function Architecture({replay,labels,tables,capacity,schedule,ordersPerWorker}){
  const jobs=[
    ['cashier',ground(cashierPosition(0,true)),CASHIER.turn],
    ...Object.entries(HOT_STATION_X).map(([name,x])=>[name,[x,0,-4.03],0]),
    ['cold',[15.65,0,6.66],-Math.PI/2],['drink',[-.18,0,-7.90],-Math.PI/2],
  ];
  const cashierCount=Math.max(capacity.cashier,...(schedule.cashier||[]).map(([,n])=>n));
  return <StaticMeshBatch tables={tables} capacity={capacity} schedule={schedule}>
    <Box at={[0,-.31,-2.3]} size={[37,.46,28]} color="#bdac85"/>
    <Box at={[-8.8,-.08,-4.44]} size={[18.5,.2,23.6]} color="#c6ae84"/>
    <Box at={[8.9,-.075,2.85]} size={[16.5,.22,14.9]} color="#e9ca97"/>
    <Box at={[-8.9,-.035,7.1]} size={[17,.10,2.2]} color="#bdb5a4"/>
    {Array.from({length:23},(_,i)=><Box key={'v'+i} at={[-17.7+i*.79,.023,-4.6]} size={[.013,.016,23.2]} color="#a6a891"/>)}
    {Array.from({length:30},(_,i)=><Box key={'h'+i} at={[-8.9,.023,-15.8+i*.76]} size={[18,.016,.011]} color="#a6a891"/>)}
    {Array.from({length:11},(_,i)=>Array.from({length:10},(_,j)=>
      <Box key={i+','+j} at={[1.43+i*1.48,.041,-3.8+j*1.47]} size={[1.455,.015,1.445]}
        color={(i+j)%2===0?'#d7c48d':(i*7+j)%3===0?'#77906a':'#8b9a68'}/>))}

    <Glazing length={17.6} at={[-8.9,0,-15.92]}/>
    <Glazing length={22.1} at={[-18,0,-4.9]} turn={Math.PI/2}/>
    <Glazing length={10.4} at={[.17,0,-10.7]} turn={Math.PI/2}/>
    <Glazing length={16.1} at={[8.9,0,-4.42]}/>
    <Glazing length={3.65} at={[17,0,-1.495]} turn={Math.PI/2}/>
    <Glazing length={7.25} at={[17,0,6.055]} turn={Math.PI/2}/>
    <Doorway at={SIDE_ENTRY.door} turn={Math.PI/2}/>
    <Doorway at={MIDDLE_ENTRY.door}/>
    <Doorway at={OUTDOOR_ENTRY.door} turn={Math.PI/2}/>
    <Box at={[4.53,.15,10.23]} size={[4.7,.29,.14]} color="#777d65"/>
    <Box at={[13.04,.15,10.23]} size={[8.03,.29,.14]} color="#777d65"/>
    <Box at={[-8.75,.22,6.28]} size={[11,.38,.13]} color="#777d65"/>
    <Box at={[1.1,.18,7.58]} size={[.11,.32,5.1]} color="#777d65"/>

    <Counter {...HOT} at={ground(HOT.center)} color="#9a6341"/>
    <Counter {...CASHIER} at={ground(CASHIER.center)} color="#607151"/>
    {COLD_COUNTERS.map((segment,i)=><Counter key={i} {...segment} at={ground(segment.center)} color="#657b57"/>)}
    <Counter {...PICKUP} at={ground(PICKUP.center)} color="#607151"/>
    <Counter at={[-1.35,0,-7.8]} length={5.1} depth={1.5} turn={Math.PI/2} color="#78918a"/>
    <Counter at={[1.45,0,5.8]} length={5.2} depth={.62} turn={Math.PI/2}/>
    <Gingham at={[1.47,1.231,5.3]} size={.68}/>
    <DisplayMeal at={[1.47,1.237,5.29]} menu="drinks"/>
    {[4.75,7.35,9.9,11.65].map((x,i)=><group key={x}>
      <Box at={[x,1.12,-4.02]} size={[1.78,.21,.69]} color={steel}/>
      <Box at={[x,1.81,-4.13]} size={[1.86,.22,.49]} color="#73857e"/>
      <Box at={[x,2.39,-4.22]} size={[1.95,.38,.12]} color={i===1?'#914e3a':teal}/>
      <Box at={[x,2.39,-4.14]} size={[1.40,.035,.022]} color="#d9ba8e"/>
      <Cylinder at={[x-.25,1.27,-4]} size={[.23,.22,.09,12]} color="#4b5e55"/>
    </group>)}
    {[4.0,6.7,9.2,11.7].map((x,i)=><Lantern key={x} at={[x,3.21,-3.72]} color={i%2?'#dba853':'#bd5947'}/>)}
    <Lantern at={[14.1,3.25,6.75]}/><Lantern at={[14.65,3.26,4.68]} color="#dba853"/>
    <Lantern at={[-2.14,2.98,-8.46]} color="#d09949"/>
    <Gingham at={[4.21,1.227,-2.94]} size={.92}/>
    <DisplayMeal at={[4.21,1.229,-2.94]} menu="manakish"/>
    <DisplayMeal at={[6.11,1.23,-2.89]} menu="sandwich"/>
    <DisplayMeal at={[HOT_STATION_X.fryer+.7,1.23,-2.92]} menu="fries"/>
    <DisplayMeal at={[11.36,1.23,-2.92]} menu="platter"/>
    {Object.entries({grill:'platter',fryer:'fries',assembly:'sandwich'}).map(([name,menu])=>
      <WorkItem key={name} at={[HOT_STATION_X[name],1.255,-3.18]} menu={menu} name={name} replay={replay}/>)}
    <SoftBox at={[HOT_STATION_X.fryer-.53,1.21,-3.03]} size={[.95,.13,.54]} color="#523f34"/>
    {[-.83,-.56,-.28].map(dx=><Cylinder key={dx} at={[HOT_STATION_X.fryer+dx,1.31,-3.03]} size={[.095,.07,.12,10]} color="#a26442"/>)}
    <Box at={[-1.18,1.6,-9.64]} size={[.96,2.1,1.06]} color={steel}/>
    <Box at={[-1.76,1.63,-9.64]} size={[.03,1.77,.86]} color="#a0b4ae"/>
    {Array.from({length:Math.min(3,cashierCount)},(_,i)=>{
      const [,z]=cashierPosition(i);
      return <group key={i} position={[CASHIER.center[0],0,z]} rotation={[0,CASHIER.turn,0]}>
        <Box at={[0,1.43,-.08]} size={[.55,.35,.13]} color="#253d35" rotation={[-.16,0,0]}/>
        <Box at={[0,1.25,.12]} size={[.41,.06,.39]} color="#263b32"/>
      </group>;
    })}
    <group position={ground(COLD_COUNTERS[1].center)} rotation={[0,COLD_COUNTERS[1].turn,0]}>
      <Box at={[0,1.43,0]} size={[2.5,.29,.55]} color="#c1dad3" opacity={.42}/>
      {[-.92,-.32,.32,.92].map((x,i)=><DisplayMeal key={x} at={[x,1.24,0]} menu="cold" scale={.82+i*.04}/>)}
    </group>
    <ColdPlates replay={replay}/>
    {[-8.92,-8.55,-8.16,-7.76].map((z,i)=><DisplayMeal key={z} at={[-1.38,1.24,z]} menu="drinks" scale={1.12+i*.1}/>)}
    <SoftBox at={[-1.44,1.42,-7.05]} size={[.57,.51,.61]} color="#903e31"/>
    <Cylinder at={[-1.44,1.72,-7.05]} size={[.17,.13,.16,12]} color="#bda781"/>
    <WorkItem at={[-1.66,1.27,-7.27]} menu="drinks" name="drink" replay={replay}/>
    <Plant at={[3.18,0,8.52]} size={.72}/><Plant at={[16.5,0,2.92]} size={.64}/>

    {[-17,-13.7,-10.2,-6.8,-3.3].map((x,i)=><group key={x}>
      <Plant at={[x,0,-15.22]} size={i%2?1:.82}/>
      <Box at={[x,1.18,-15.95]} size={[.10,2.4,.12]} color={teal}/>
    </group>)}
    {[-14.1,-7.9,-1.6,4.8].map(z=><Plant key={z} at={[-17.48,0,z]} size={.67}/>)}
    <Plant at={[.75,0,8.5]} size={.76}/><Plant at={[16.5,0,-1.3]} size={.82}/>
    {[-16.8,-11,-5.1].map((x,i)=><group key={x}>
      <Box at={[x,2.72,-14.86]} size={[.09,.09,0.9]} color="#47574a"/>
      <Cylinder at={[x,2.55,-14.59]} size={[.12,.16,.21,10]} color="#e4b969"/>
    </group>)}
    <Box at={[-9.05,2.85,-15.9]} size={[17.65,.09,.14]} color="#47574a"/>
    {[-16.45,-13.6,-10.8,-8,-5.18,-2.38].map((x,i)=><group key={x}>
      <Lantern at={[x,2.64,-15.26]} color={i%2?'#d88a54':'#9d6745'}/>
      <Box at={[x,2.89,-15.63]} size={[.08,.08,.77]} color="#596449"/>
    </group>)}

    {tables.map(t=><TableMesh key={t.id} t={t} replay={replay}/>)}
    {jobs.flatMap(([name,at,look],i)=>{
      const count=Math.min(12,Math.max(capacity[name],...(schedule[name]||[]).map(([,n])=>n)));
      return Array.from({length:count},(_,j)=>{
        const spread=.72;
        const offset=(look===0?[j*spread,-Math.floor(j/4)*.60]:[Math.floor(j/4)*.52,j*spread]);
        const position=name==='cashier'?ground(cashierPosition(j,true)):[at[0]+offset[0],at[1],at[2]+offset[1]];
        return <Staff key={name+j} name={name} at={position} phase={i*3+j} replay={replay}
          jobIndex={j} visibleIndex={j} slots={ordersPerWorker?.[name]||1} look={look}/>;
      });
    })}

    {labels&&[
      ['Outdoor Area',[-11,1.68,-13.6],2.62],['Drink Station',[-1.5,2.25,-8],2.1],
      ['Fryer',[HOT_STATION_X.fryer,2.64,-3.76],1.35],['Grill',[HOT_STATION_X.grill,2.64,-3.76],1.35],
      ['Assembly',[HOT_STATION_X.assembly,2.64,-3.76],1.74],['Pickup',[PICKUP.center[0],1.85,PICKUP.center[1]],1.45],
      ['Cashier',[14.18,2.33,4.68],1.74],['Cold Station',[13.14,2.15,8.17],2.07],
      ['Indoor Dining',[5,1.5,6],2.16],['Side Entrance',[17,2.82,1.38],1.75],
      ['Middle Entrance',[7.95,2.82,10.23],1.98],['To Outdoor Area',[.17,2.82,2.55],1.95],
      ['Exit',[-16.12,.75,7.5],1.26],
    ].map(([text,at,width])=><Sign key={text} text={text} at={at} width={width}/>)}
  </StaticMeshBatch>;
});
function ColdPlates({replay}){
  const group=useRef(),tray=useRef();
  useFrame(()=>{
    if(group.current)group.current.children.forEach((item,i)=>{item.visible=i<(replay.current?.coldTrays.size||0);});
    if(tray.current){
      const progress=coldHandoff(replay.current);
      tray.current.visible=progress!==null;
      if(progress!==null)tray.current.position.x=THREE.MathUtils.lerp(COLD_HANDOFF.back[0],COLD_HANDOFF.front[0],progress);
    }
  });
  return <group userData={{live:true}}>
    <group ref={group}>{[0,.33,.66].map(z=><DisplayMeal key={z} at={[14.75,1.24,6.16+z]} menu="cold" scale={.65}/>)}</group>
    <group ref={tray} position={[COLD_HANDOFF.back[0],1.27,COLD_HANDOFF.back[1]]} visible={false}>
      <DisplayMeal at={[0,0,0]} menu="cold" scale={.9}/>
    </group>
  </group>;
}
function WorkItem({at,menu,name,replay}){
  const group=useRef();
  useFrame(()=>{
    const job=replay.current?.jobs[name]?.values().next().value;
    if(group.current){
      group.current.visible=Boolean(job);
      if(job)group.current.rotation.y=Math.sin((replay.current.time-job.start)*10)*.23;
    }
  });
  return <group ref={group} position={at} userData={{live:true}} visible={false}><DisplayMeal at={[0,0,0]} menu={menu} scale={.93}/></group>;
}
function Tick({replay,playing,speed,snapshot,onSnapshot,onEnd}){
  const last=useRef(0);
  const invalidate=useThree(state=>state.invalidate);
  useEffect(()=>{if(!playing)invalidate();},[invalidate,playing,snapshot]);
  useFrame((_,delta)=>{
    const r=replay.current;
    if(!r||!playing)return;
    r.seek(r.time+delta*speed/60);
    last.current+=delta;
    if(last.current>.18 || r.time>=r.end){
      onSnapshot(r.snapshot());last.current=0;
    }
    if(r.time>=r.end)onEnd();
  });
  return null;
}
export default function Scene(props){
  return <Canvas dpr={1} frameloop={props.playing?'always':'demand'} camera={sceneCamera} gl={rendererOptions}
    fallback={<div className="empty">WebGL is unavailable in this browser. Reports and batch runs remain available.</div>}>
    <color attach="background" args={['#ead8b1']}/>
    <hemisphereLight args={['#ffeed0','#8e784d',2.15]}/>
    <directionalLight position={[3,13,8]} intensity={2.25} color="#ffeac0"/>
    <directionalLight position={[-8,5,-7]} intensity={.6} color="#fae9cf"/>
    <gridHelper args={[92,38,'#cbb68d','#dfcda6']} position={[0,-.57,0]}/>
    <Architecture replay={props.replay} tables={props.tables} capacity={props.config.capacity} schedule={props.config.schedule} ordersPerWorker={props.config.orders_per_worker}
      labels={props.labels&&!props.preset.startsWith('station:')}/>
    <Dolls replay={props.replay} playing={props.playing}/>
    <CameraRig preset={props.preset} command={props.command}/>
    <Tick {...props}/>
  </Canvas>;
}

