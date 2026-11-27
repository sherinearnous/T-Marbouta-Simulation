import React,{useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {colors,positionAt,tableShape,chairSpots} from './replay.js';

const skin=['#e8af83','#f5c89d','#bd7c53','#d59268','#a9664b','#edb995'];
const hair=['#322522','#663c28','#432c2b','#a06636','#221f26','#894831'];
const clothes=['#9b433c','#3b6860','#d7984d','#8c6084','#4c6691','#bb6540','#637445','#ca8584'];
const cream='#fff1ce';
const dummy=new THREE.Object3D();
const shades=new Map();
const color=c=>{
  if(!shades.has(c))shades.set(c,new THREE.Color(c));
  return shades.get(c);
};
const MAX=420;
const shapeNames=['head','hair','torso','arms','hands','legs','shoes','eyes','cheeks','nose','mouth','tufts','badges','dish','main','topping','greens','cup','drink','fries'];
const partsCounts={arms:2,hands:2,legs:2,shoes:2,eyes:2,cheeks:2,tufts:3,topping:4,greens:3,fries:4};
const cylinder=new Set(['dish','main','cup','drink','badges']);
function anatomy({id,phase,seated,moving,carrying,staff,palette},part){
  const complexion=skin[id%skin.length],locks=hair[(id*3+Math.floor(id/4))%hair.length];
  const shirt=staff?(palette||'#446652'):clothes[(id*5)%clothes.length], denim=id%3===0?'#425e6b':'#5b4d45';
  const foot=side=>moving?Math.cos(phase)*side*.18:0;
  const stride=side=>moving?Math.sin(phase)*side*.14:0;
  const headY=seated?.86:1.06;
  part('head',0,headY,.018,.312,.29,.275,complexion);
  part('hair',0,headY+.127,-.044,.328,.232,.285,locks);
  part('tufts',-.175,headY+.097,.206,.14,.103,.075,locks,.1);
  part('tufts',.138,headY+.123,.205,.143,.092,.073,locks,-.26);
  if(id%3===0 || staff)part('tufts',.18,headY+.191,-.19,.175,.15,.136,locks);
  if(id%3===1)part('tufts',.228,headY-.02,-.11,.154,.235,.15,locks);
  for(const side of [-1,1]){
    part('eyes',side*.102,headY+.015,.269,.022,.043,.017,'#332823');
    part('cheeks',side*.159,headY-.063,.249,.047,.023,.017,'#da8473');
  }
  part('nose',0,headY-.04,.288,.034,.033,.037,'#cf8465');
  part('mouth',0,headY-.103,.267,.049,.012,.011,'#785039');
  part('torso',0,seated?.47:.54,0,.234,.28,.148,shirt);
  part('badges',0,seated?.624:.78,.118,.039,.018,.039,staff?cream:'#d6ac50',0,Math.PI/2);
  for(const side of [-1,1]){
    const reach=carrying?.22:stride(side);
    part('arms',side*.229,seated?.505:.576,reach*.46,.091,.168,.085,shirt,side*.2);
    part('hands',side*(carrying?.198:.254),carrying?(seated?.6:.55):(seated?.44:.403),reach+.046,.072,.075,.07,complexion);
    part('legs',side*.107,seated?.248:.241,seated?.14:foot(side),.095,seated?.116:.183,.102,denim);
    part('shoes',side*.119,seated?.12:.068,seated?.25:foot(side)+.045,.117,.073,.141,'#4a352e');
  }
}
function foodParts(menu,meal,part,at){
  const [x,y,z]=at;
  if(!meal?.includes('hot') && !meal?.includes('cold') && (menu==='drinks'||meal?.includes('drink'))){
    part('cup',x,y+.07,z,.105,.145,.105,'#efdfb9');
    part('drink',x,y+.144,z,.087,.012,.087,'#936234');
    return;
  }
  part('dish',x,y,z,.251,.042,.221,'#f7ecd2');
  if(menu==='fries'){
    for(let j=0;j<4;j++)part('fries',x+(j-1.5)*.075,y+.05,z+((j%2)*.07-.04),.031,.046,.125,'#e9ae45',j*.26);
  }else if(menu==='manakish'){
    part('main',x,y+.044,z,.173,.046,.153,'#d49650');
    for(let j=0;j<4;j++)part('topping',x+Math.cos(j*1.8)*.088,y+.072,z+Math.sin(j*1.8)*.075,.046,.022,.037,'#617440');
  }else if(menu==='cold'||(meal?.includes('cold')&&!meal?.includes('hot'))){
    part('main',x,y+.044,z,.175,.065,.153,'#dcc38a');
    for(let j=0;j<4;j++)part('topping',x+Math.cos(j*1.8)*.089,y+.088,z+Math.sin(j*1.8)*.082,.047,.035,.038,j%2?'#6f8443':'#bc6942');
  }else{
    part('main',x-.051,y+.068,z-.023,.145,.093,.08,menu==='platter'?'#9a5938':'#d39a57');
    for(let j=0;j<3;j++)part('greens',x+(j-1)*.065,y+.046,z+.117,.042,.038,.046,j%2?'#9a933e':'#5f894d');
  }
  if(meal?.includes('cold') && meal.includes('hot')){
    part('cup',x+.21,y+.055,z-.14,.083,.083,.083,'#b0c1a3');
    part('drink',x+.21,y+.10,z-.14,.068,.013,.068,'#c7a565');
  }
  if(meal?.includes('drink')){
    part('cup',x-.215,y+.082,z-.09,.069,.137,.069,'#e5bd75');
    part('drink',x-.215,y+.15,z-.09,.053,.012,.053,'#8c603c');
  }
}
function batchPart(refs,counts,name,x,y,z,a,b,c,tint,roll=0,tilt=0,yaw=0){
  const mesh=refs[name],i=counts[name]++;
  if(!mesh||i>=mesh.instanceMatrix.count)return;
  dummy.position.set(x,y,z);dummy.rotation.set(tilt,yaw,roll);dummy.scale.set(a,b,c);
  dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,color(tint));
}
export function Dolls({replay,playing}){
  const refs=useRef({});
  const painted=useRef(null);
  useFrame(({clock})=>{
    const r=replay.current;
    if(!r){
      for(const mesh of Object.values(refs.current))if(mesh)mesh.count=0;
      painted.current=null;
      return;
    }
    const last=painted.current;
    if(!playing&&last?.r===r&&last.time===r.time&&last.index===r.index&&!last.playing)return;
    painted.current={r,time:r.time,index:r.index,playing};
    const counts=Object.fromEntries(shapeNames.map(k=>[k,0]));
    let total=0;
    for(const p of r.people.values()){
      const [x,z]=positionAt(p,r.time);
      const sitting=p.state==='dining'&&p.table&&r.time>=p.motion.start+p.motion.duration;
      const moving=Boolean(p.motion?.duration && r.time<p.motion.start+p.motion.duration);
      const tail=positionAt(p,r.time+.025);
      let angle=moving?Math.atan2(tail[0]-x,tail[1]-z):(p.facing??.32);
      if(moving&&Math.abs(tail[0]-x)+Math.abs(tail[1]-z)>1e-4)p.facing=angle;
      if(!Number.isFinite(angle))angle=.32;
      const shapes=p.table?tableShape(p.table):null;
      const spots=p.table?chairSpots(p.table):null;
      const meal=p.collections?.length?p.collections.filter(item=>item.time<=r.time)
        .map(item=>['cold','drink'].includes(item.station)?item.station:'hot'):p.meal;
      const hasFood=p.food&&(!p.collections?.length||meal.length>0);
      for(let k=0;k<p.size&&total<MAX;k++,total++){
        const spot=sitting?spots[p.seatIndices?.[k]??k%spots.length]:null;
        const s=.82+(p.id%4)*.025;
        const row=Math.floor(k/2),offset=(k%2-(Math.min(2,p.size-row*2)-1)/2)*.43;
        const px=spot?p.table.position[0]+spot.x:x+offset*Math.cos(angle)-row*.41*Math.sin(angle);
        const pz=spot?p.table.position[1]+spot.z-Math.sign(spot.z)*.075:z-offset*Math.sin(angle)-row*.41*Math.cos(angle);
        const phase=playing?clock.elapsedTime*10+k:0;
        const bob=moving&&playing?Math.abs(Math.sin(phase))*.036:0;
        const facing=spot?(spot.z<0?0:Math.PI):angle;
        const sn=Math.sin(facing),cs=Math.cos(facing);
        const seatHeight=spot?(p.table.style==='lounge'?.19:.14):0;
        const local=(name,x,y,z,a,b,c,tint,roll=0,tilt=0)=>batchPart(refs.current,counts,name,px+(x*cs+z*sn)*s,(y+bob)*s+seatHeight,pz+(z*cs-x*sn)*s,a*s,b*s,c*s,tint,roll,tilt,facing);
        anatomy({id:p.id*3+k,phase,seated:!!spot,moving,carrying:hasFood&&(!spot||Math.sin(phase*.25)>0),staff:false},local);
        batchPart(refs.current,counts,'badges',px,.044,pz,.19,.012,.19,colors[p.state]);
        if(hasFood && spot){
          const dishZ=p.table.position[1]+Math.sign(spot.z)*shapes.depth*.23;
          foodParts(p.menu,meal,(name,a,y,b,...args)=>batchPart(refs.current,counts,name,px+a,(y+shapes.height+.025),dishZ+b,...args),[0,0,0]);
        }else if(hasFood && k===0) foodParts(p.menu,meal,local,[0,.57,.36]);
      }
      if(total>=MAX)break;
    }
    for(const name of shapeNames){
      const m=refs.current[name];
      if(!m)continue;
      m.count=Math.min(counts[name],m.instanceMatrix.count);m.instanceMatrix.needsUpdate=true;
      if(m.instanceColor)m.instanceColor.needsUpdate=true;
    }
  });
  return shapeNames.map(n=><instancedMesh key={n} ref={mesh=>{refs.current[n]=mesh;}} args={[null,null,MAX*(partsCounts[n]|| (n==='badges'||n==='cup'||n==='drink'?2:1))]} frustumCulled={false}>
    {cylinder.has(n)?<cylinderGeometry args={[1,.93,1,14]}/>:<sphereGeometry args={[1,12,8]}/>}
    <meshStandardMaterial roughness={.64}/>
  </instancedMesh>);
}
export function StaffDoll({id,palette}){
  const pieces=[];
  anatomy({id,phase:0,seated:false,moving:false,carrying:false,staff:true,palette},
    (name,x,y,z,a,b,c,tint,roll=0,tilt=0)=>pieces.push([name,x,y,z,a,b,c,tint,roll,tilt]));
  return <group scale={1.21}>{pieces.map(([name,x,y,z,a,b,c,tint,roll,tilt],i)=><mesh key={i} position={[x,y,z]} scale={[a,b,c]} rotation={[tilt,0,roll]}>
    {cylinder.has(name)?<cylinderGeometry args={[1,.93,1,13]}/>:<sphereGeometry args={[1,11,8]}/>}<meshStandardMaterial color={tint} roughness={.7}/>
  </mesh>)}</group>;
}
export function DisplayMeal({at,menu,scale=1.15}){
  const parts=[];
  foodParts(menu,menu==='cold'?['cold']:menu==='drinks'?['drink']:['hot'],(...p)=>parts.push(p),[0,0,0]);
  return <group position={at} scale={scale}>{parts.map(([n,x,y,z,a,b,c,tint,roll=0],i)=><mesh key={i} position={[x,y,z]} scale={[a,b,c]} rotation={[0,roll,0]}>
    {cylinder.has(n)?<cylinderGeometry args={[1,.93,1,16]}/>:<sphereGeometry args={[1,12,8]}/>}<meshStandardMaterial color={tint}/>
  </mesh>)}</group>;
}

