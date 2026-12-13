/** Existing Bloxd layout: signed Int32 IDs, 0 air, x-major / z-fast. No codec changes. */
export const CHUNK_SIZE = 32;
export const CHUNK_VOLUME = 32768;
export const HALO_SIZE = 34;
export type ChunkMap = ReadonlyMap<string, Int32Array>;
export type Vec3 = readonly [number, number, number];
export function chunkKey(x: number, y: number, z: number): string { return `${x},${y},${z}`; }
export function localIndex(x: number, y: number, z: number): number { return x * 1024 + y * 32 + z; }
export function splitCoordinate(value: number): readonly [number, number] {
  const chunk = Math.floor(value / 32);
  return [chunk, value - chunk * 32];
}
export function getVoxel(chunks: ChunkMap, x: number, y: number, z: number): number {
  const [cx,lx]=splitCoordinate(x), [cy,ly]=splitCoordinate(y), [cz,lz]=splitCoordinate(z);
  return chunks.get(chunkKey(cx,cy,cz))?.[localIndex(lx,ly,lz)] ?? 0;
}
/** Mutates the authoritative array; returns exactly the chunk keys invalidated by an edit. */
export function setVoxel(chunks: Map<string, Int32Array>, x: number, y: number, z: number, id: number): string[] {
  if (![x,y,z,id].every(Number.isInteger) || id < -2147483648 || id > 2147483647) throw new RangeError('Integer voxel coordinates and Int32 ID required');
  const [cx,lx]=splitCoordinate(x), [cy,ly]=splitCoordinate(y), [cz,lz]=splitCoordinate(z);
  const key=chunkKey(cx,cy,cz); let arr=chunks.get(key);
  if (!arr && !id) return [];
  if (!arr) chunks.set(key,arr=new Int32Array(CHUNK_VOLUME));
  const index=localIndex(lx,ly,lz); if(arr[index]===id) return [];
  const wasSolid=arr[index]!==0;
  arr[index]=id;
  const dirty=[key];
  for(const [local,axis] of [[lx,0],[ly,1],[lz,2]]) if(local===0 || local===31) {
    // All nonzero IDs are opaque. A material-only change cannot expose a
    // neighboring face; air on the opposite side has no geometry to invalidate.
    const direction=local===0?-1:1, neighbor=[x,y,z];neighbor[axis]+=direction;
    if(wasSolid===(id!==0) || !getVoxel(chunks,neighbor[0],neighbor[1],neighbor[2])) continue;
    const p=[cx,cy,cz];p[axis]+=direction;dirty.push(chunkKey(p[0],p[1],p[2]));
  }
  return dirty;
}
/** One center chunk plus six one-cell boundary slabs. Corners/edges are not needed for face visibility. */
export function createHalo(chunks: ChunkMap, key: string): Int32Array {
  const arr=chunks.get(key); const halo=new Int32Array(34**3); if(!arr) return halo;
  if(arr.length!==CHUNK_VOLUME) throw new RangeError('Expected 32³ chunk');
  const [cx,cy,cz]=key.split(',').map(Number);
  for(let x=0;x<32;x++) for(let y=0;y<32;y++) halo.set(arr.subarray(x*1024+y*32,x*1024+y*32+32),(x+1)*1156+(y+1)*34+1);
  const nx=chunks.get(chunkKey(cx-1,cy,cz)), px=chunks.get(chunkKey(cx+1,cy,cz));
  const ny=chunks.get(chunkKey(cx,cy-1,cz)), py=chunks.get(chunkKey(cx,cy+1,cz));
  const nz=chunks.get(chunkKey(cx,cy,cz-1)), pz=chunks.get(chunkKey(cx,cy,cz+1));
  for(let a=0;a<32;a++) for(let b=0;b<32;b++) {
    halo[(a+1)*34+b+1]=nx?.[31*1024+a*32+b]??0;
    halo[33*1156+(a+1)*34+b+1]=px?.[a*32+b]??0;
    halo[(a+1)*1156+b+1]=ny?.[a*1024+31*32+b]??0;
    halo[(a+1)*1156+33*34+b+1]=py?.[a*1024+b]??0;
    halo[(a+1)*1156+(b+1)*34]=nz?.[a*1024+b*32+31]??0;
    halo[(a+1)*1156+(b+1)*34+33]=pz?.[a*1024+b*32]??0;
  }
  return halo;
}
export interface Block {x:number;y:number;z:number;id:number}
/** Legacy asset adapter; avoids edit-notification arrays while bulk importing. */
export function chunksFromBlocks(blocks:ReadonlyArray<Block|null>):Map<string,Int32Array> {
  const chunks=new Map<string,Int32Array>();
  let lastKey='',lastChunk:Int32Array|undefined;
  for(const b of blocks) {
    if(!b || b.id===0) continue;
    const x=b.x|0,y=b.y|0,z=b.z|0,cx=Math.floor(x/32),cy=Math.floor(y/32),cz=Math.floor(z/32);
    const key=chunkKey(cx,cy,cz);
    if(key!==lastKey || !lastChunk) {
      lastKey=key;lastChunk=chunks.get(key);
      if(!lastChunk) chunks.set(key,lastChunk=new Int32Array(CHUNK_VOLUME));
    }
    lastChunk[localIndex(x-cx*32,y-cy*32,z-cz*32)]=b.id;
  }
  return chunks;
}
