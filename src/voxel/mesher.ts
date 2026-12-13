import {createHalo, type ChunkMap, type Vec3} from './chunks';
export interface SurfaceGeometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** One material/block ID per vertex; colors remain a renderer responsibility. */
  blockIds: Int32Array;
  quads: number;
  /** Actual unit faces represented by merged rectangles, not stored voxel count. */
  exposedFaces: number;
}
export function meshChunk(chunks: ChunkMap, key: string): SurfaceGeometry {
  return meshHalo(createHalo(chunks,key),key.split(',').map(n=>Number(n)*32) as unknown as Vec3);
}
/** O(6*32³ + output) directional greedy meshing, no per-voxel objects or global neighbor lookups.
 * Opaque cubes match existing preview semantics: every nonzero ID occludes every other ID.
 * Rectangles never cross chunk boundaries or different IDs. Babylon LH winding (negative cross).
 */
export function meshHalo(halo: Int32Array, origin: Vec3 = [0,0,0]): SurfaceGeometry {
  if(halo.length!==34**3) throw new RangeError('Expected a 34³ halo');
  const strides=[1156,34,1]; const mask=new Int32Array(1024);
  // Compact growable rectangle records: d, sign, slice, u, v, width, height, ID.
  let records=new Int32Array(2048), used=0, exposedFaces=0;
  for(let d=0;d<3;d++) {
    const u=(d+1)%3,v=(d+2)%3;
    for(const sign of [-1,1]) for(let slice=0;slice<32;slice++) {
      let occupied=false;
      const offset=(slice+1)*strides[d]+strides[u]+strides[v];
      for(let j=0;j<32;j++) for(let i=0;i<32;i++) {
        const index=offset+i*strides[u]+j*strides[v],id=halo[index];
        const face=id!==0 && halo[index+sign*strides[d]]===0 ? id : 0;
        mask[j*32+i]=face; if(face) {occupied=true;exposedFaces++;}
      }
      if(!occupied) continue;
      for(let j=0;j<32;j++) for(let i=0;i<32;) {
        const id=mask[j*32+i]; if(!id) {i++;continue;}
        let w=1;while(i+w<32 && mask[j*32+i+w]===id) w++;
        let h=1;
        outer: while(j+h<32) {for(let k=0;k<w;k++) if(mask[(j+h)*32+i+k]!==id) break outer;h++;}
        if(used+8>records.length) {const next=new Int32Array(records.length*2);next.set(records);records=next;}
        records.set([d,sign,slice,i,j,w,h,id],used);used+=8;
        for(let row=0;row<h;row++) mask.fill(0,(j+row)*32+i,(j+row)*32+i+w);
        i+=w;
      }
    }
  }
  const quads=used/8, vertices=quads*4;
  const positions=new Float32Array(vertices*3), normals=new Float32Array(vertices*3), blockIds=new Int32Array(vertices);
  const indices=vertices>65535?new Uint32Array(quads*6):new Uint16Array(quads*6);
  for(let q=0;q<quads;q++) {
    const r=q*8,d=records[r],sign=records[r+1],u=(d+1)%3,v=(d+2)%3;
    for(let corner=0;corner<4;corner++) {
      const p=(q*4+corner)*3;
      positions[p+d]=origin[d]+records[r+2]+(sign>0?1:0);
      positions[p+u]=origin[u]+records[r+3]+((corner===1||corner===2)?records[r+5]:0);
      positions[p+v]=origin[v]+records[r+4]+(corner>=2?records[r+6]:0);
      normals[p+d]=sign;blockIds[q*4+corner]=records[r+7];
    }
    const b=q*4;
    if(sign>0) indices.set([b,b+2,b+1,b,b+3,b+2],q*6);
    else indices.set([b,b+1,b+2,b,b+2,b+3],q*6);
  }
  return {positions,normals,indices,blockIds,quads,exposedFaces};
}
export interface Color {r:number;g:number;b:number}
export function colorize(ids: Int32Array, color: (id:number)=>Color): Float32Array {
  const output=new Float32Array(ids.length*4), cache=new Map<number,Color>();
  for(let i=0;i<ids.length;i++) {
    let c=cache.get(ids[i]);if(!c) cache.set(ids[i],c=color(ids[i]));
    output[i*4]=c.r;output[i*4+1]=c.g;output[i*4+2]=c.b;output[i*4+3]=1;
  }
  return output;
}
