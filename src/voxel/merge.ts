import {type ChunkMap} from './chunks';
import {meshChunk,type SurfaceGeometry} from './mesher';
/** Preserve legacy single-mesh clone/pivot contracts. Chunk hierarchy is preferable where supported. */
export function meshCombined(chunks:ChunkMap):SurfaceGeometry {
  const parts:SurfaceGeometry[]=[];let vertices=0,indexCount=0,quads=0,exposedFaces=0;
  for(const key of chunks.keys()) {
    const g=meshChunk(chunks,key);if(!g.indices.length) continue;
    parts.push(g);vertices+=g.blockIds.length;indexCount+=g.indices.length;quads+=g.quads;exposedFaces+=g.exposedFaces;
  }
  if(parts.length===1) return parts[0];
  const positions=new Float32Array(vertices*3),normals=new Float32Array(vertices*3),blockIds=new Int32Array(vertices);
  const indices=vertices>65535?new Uint32Array(indexCount):new Uint16Array(indexCount);
  let vo=0,io=0;
  for(const part of parts) {
    positions.set(part.positions,vo*3);normals.set(part.normals,vo*3);blockIds.set(part.blockIds,vo);
    for(let i=0;i<part.indices.length;i++) indices[io+i]=part.indices[i]+vo;
    io+=part.indices.length;vo+=part.blockIds.length;
  }
  return {positions,normals,indices,blockIds,quads,exposedFaces};
}
