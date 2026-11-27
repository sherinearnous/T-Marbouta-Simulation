import React,{useLayoutEffect,useRef} from 'react';
import {useThree} from '@react-three/fiber';
import {Float32BufferAttribute,Mesh,MeshStandardMaterial} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** Combine opaque furniture meshes while leaving animated and transparent objects independent. */
export default function StaticMeshBatch({children,tables,capacity,schedule}){
  const source=useRef(),rendered=useRef();
  const invalidate=useThree(state=>state.invalidate);
  useLayoutEffect(()=>{
    const root=source.current,output=rendered.current;
    const buckets=new Map(),merged=[];
    root.updateWorldMatrix(true,true);
    const inverse=root.matrixWorld.clone().invert();
    function visit(object){
      if(object.userData.live||!object.visible)return;
      const material=object.material;
      if(object.isMesh&&material?.isMeshStandardMaterial&&!material.transparent&&!material.map){
        const matrix=inverse.clone().multiply(object.matrixWorld);
        const [x]=matrix.elements.slice(12,13);
        const shading={roughness:material.roughness,metalness:material.metalness,flatShading:material.flatShading,
          emissive:material.emissive.getHex(),emissiveIntensity:material.emissiveIntensity};
        const key=JSON.stringify([x<0,shading]);
        if(!buckets.has(key))buckets.set(key,{shading,meshes:[],geometries:[]});
        const bucket=buckets.get(key);
        const geometry=object.geometry.index?object.geometry.toNonIndexed():object.geometry.clone();
        geometry.applyMatrix4(matrix);
        for(const attr of Object.keys(geometry.attributes))if(attr!=='position'&&attr!=='normal')geometry.deleteAttribute(attr);
        const buffer=new Float32BufferAttribute(geometry.attributes.position.count*3,3);
        for(let i=0;i<buffer.count;i++)buffer.setXYZ(i,material.color.r,material.color.g,material.color.b);
        geometry.setAttribute('color',buffer);
        bucket.meshes.push(object);
        bucket.geometries.push(geometry);
      }
      object.children.forEach(visit);
    }
    visit(root);
    for(const {shading,meshes,geometries} of buckets.values()){
      const geometry=mergeGeometries(geometries);
      geometries.forEach(part=>part.dispose());
      if(!geometry)continue;
      const mesh=new Mesh(geometry,new MeshStandardMaterial({...shading,vertexColors:true}));
      meshes.forEach(part=>{part.visible=false;});
      output.add(mesh);
      merged.push({mesh,meshes});
    }
    invalidate();
    return ()=>{
      for(const {mesh,meshes} of merged){
        output.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        meshes.forEach(part=>{part.visible=true;});
      }
    };
  },[invalidate,tables,capacity,schedule]);
  return <><group ref={source}>{children}</group><group ref={rendered}/></>;
}
