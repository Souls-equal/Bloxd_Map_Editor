import {meshHalo} from './mesher';
import type {Vec3} from './chunks';
const scope=globalThis as unknown as {onmessage:(event:MessageEvent)=>void;postMessage:(message:unknown,transfer:Transferable[])=>void};
scope.onmessage=(event:MessageEvent<{id:number;halo:Int32Array;origin:Vec3;profile?:boolean}>)=>{
  const {id,halo,origin}=event.data;
  try {
    const start=event.data.profile?performance.now():0;
    const geometry=meshHalo(halo,origin);
    const computeMs=event.data.profile?performance.now()-start:undefined;
    scope.postMessage({id,geometry,computeMs},[geometry.positions.buffer,geometry.normals.buffer,geometry.indices.buffer,geometry.blockIds.buffer]);
  } catch(error) {scope.postMessage({id,error:String(error)},[]);}
};
