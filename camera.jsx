import {useEffect,useMemo,useRef} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import {MathUtils,Spherical,Vector3} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CASHIER,COLD_HANDOFF,HOT_STATION_X,SIDE_ENTRY} from './floor-plan.js';

const viewByStation={
  cashier:[[10.7,2.15,4.52],[CASHIER.center[0],1.4,CASHIER.center[1]]],
  ...Object.fromEntries(Object.entries(HOT_STATION_X).map(([name,x])=>[name,[[x-.25,1.87,1.15],[x,1.38,-3.85]]])),
  cold:[[12.1,1.97,5.82],[COLD_HANDOFF.front[0],1.38,COLD_HANDOFF.front[1]]],drink:[[-4.71,1.89,-6.36],[-1.12,1.39,-7.8]],
  seating:[[3.2,2.32,9.55],[7.57,.84,4.66]],
  outdoor:[[-1.65,3.55,3.32],[-11.1,.87,-5.55]],
};

export default function CameraRig({preset,command}){
  const {camera,gl,invalidate}=useThree();
  const orbit=useMemo(()=>new OrbitControls(camera,gl.domElement),[camera,gl]);
  const pivot=useRef(new Vector3());
  const last=useRef(null);
  const locked=preset.startsWith('station:');
  function reset(){
    orbit.enableDamping=false;
    orbit.enablePan=!locked;
    orbit.minDistance=locked?1.5:preset==='First person'?.8:8;
    orbit.maxDistance=locked?22:85;
    orbit.minPolarAngle=.001;orbit.maxPolarAngle=Math.PI*.495;
    orbit.minAzimuthAngle=-Infinity;orbit.maxAzimuthAngle=Infinity;
    if(locked){
      const view=viewByStation[preset.split(':')[1]];
      camera.position.set(...view[0]);orbit.target.set(...view[1]);
      const angle=Math.atan2(view[0][0]-view[1][0],view[0][2]-view[1][2]);
      if(Math.abs(angle)<2.5){orbit.minAzimuthAngle=angle-.52;orbit.maxAzimuthAngle=angle+.52;}
    }else if(preset==='Top view'){
      camera.position.set(0,51,-1.97);orbit.target.set(0,0,-2);
    }else if(preset==='First person'){
      camera.position.set(SIDE_ENTRY.inside[0],1.65,SIDE_ENTRY.inside[1]);orbit.target.set(8.6,1.45,-.9);
    }else{
      const fit=gl.domElement.clientWidth<490?1.14:1;
      camera.position.set(19.5*fit,23*fit,27.8*fit);orbit.target.set(.3,-.55,-.5);
    }
    orbit.update();
    orbit.enableDamping=true;orbit.dampingFactor=.25;
    orbit.rotateSpeed=.64;orbit.zoomSpeed=.85;orbit.panSpeed=.75;
    pivot.current.copy(orbit.target);
    invalidate();
  }
  useEffect(()=>{
    const requestFrame=()=>invalidate();
    orbit.addEventListener('change',requestFrame);
    return ()=>{
      orbit.removeEventListener('change',requestFrame);
      orbit.dispose();
    };
  },[orbit,invalidate]);
  useEffect(()=>{reset();},[preset,orbit]);
  useEffect(()=>{
    if(!command||last.current===command.stamp)return;
    last.current=command.stamp;
    const a=command.action;
    if(a==='reset'){reset();return;}
    const direction=camera.position.clone().sub(orbit.target);
    if(a==='in'||a==='out'){
      const distance=MathUtils.clamp(direction.length()*(a==='in'?.79:1.26),orbit.minDistance,orbit.maxDistance);
      camera.position.copy(orbit.target).add(direction.setLength(distance));
    }else{
      const spherical=new Spherical().setFromVector3(direction);
      spherical.theta+=(a==='ArrowLeft'?-.12:a==='ArrowRight'?.12:0);
      spherical.phi=MathUtils.clamp(spherical.phi+(a==='ArrowUp'?-.09:a==='ArrowDown'?.09:0),.01,orbit.maxPolarAngle);
      camera.position.copy(orbit.target).add(direction.setFromSpherical(spherical));
    }
    orbit.update();
    invalidate();
  },[command,orbit]);
  useFrame(()=>{if(locked)orbit.target.copy(pivot.current);orbit.update();});
  return null;
}

