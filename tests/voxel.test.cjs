const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx={console,setTimeout,clearTimeout};vm.createContext(ctx);
vm.runInContext(fs.readFileSync('generated/voxel.js','utf8'),ctx);
const V=ctx.BloxdVoxel;
function faces(chunks) {
  const expected=new Set();
  for(const [key,arr] of chunks) {
    const origin=key.split(',').map(n=>Number(n)*32);
    for(let i=0;i<32768;i++) if(arr[i]) {
      const p=[origin[0]+(i>>10),origin[1]+((i>>5)&31),origin[2]+(i&31)];
      for(let d=0;d<3;d++) for(const sign of [-1,1]) {
        const n=p.slice();n[d]+=sign;
        if(!V.getVoxel(chunks,...n)) expected.add(`${p},${d},${sign},${arr[i]}`);
      }
    }
  }
  return expected;
}
function emitted(chunks) {
  const actual=new Set();
  for(const key of chunks.keys()) {
    const g=V.meshChunk(chunks,key);
    assert.equal(g.positions.length/3,g.blockIds.length);
    for(const index of g.indices) assert.ok(index<g.blockIds.length);
    for(let q=0;q<g.quads;q++) {
      const at=q*12,normal=Array.from(g.normals.slice(at,at+3));const d=normal.findIndex(n=>n!==0),sign=normal[d],u=(d+1)%3,v=(d+2)%3;
      const p=Array.from(g.positions.slice(at,at+3));if(sign>0)p[d]--;
      const w=g.positions[at+3+u]-p[u],h=g.positions[at+9+v]-p[v];
      // Babylon left-handed winding: computed face cross is opposite to stored normal.
      const ia=g.indices[q*6]*3,ib=g.indices[q*6+1]*3,ic=g.indices[q*6+2]*3;
      const a=[0,1,2].map(k=>g.positions[ib+k]-g.positions[ia+k]),b=[0,1,2].map(k=>g.positions[ic+k]-g.positions[ia+k]);
      const cross=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      assert.ok(cross[d]*sign<0);
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
        const f=p.slice();f[u]+=i;f[v]+=j;
        const s=`${f},${d},${sign},${g.blockIds[q*4]}`;
        assert.ok(!actual.has(s),'no duplicate face '+s);actual.add(s);
      }
    }
  }
  return actual;
}
test('coordinate split/index and edit invalidation, including negative chunk boundaries',()=>{
  for(const n of [-100000,-33,-32,-31,-1,0,31,32,33,100000]) {
    const [c,l]=V.splitCoordinate(n);assert.equal(c*32+l,n);assert.ok(l>=0&&l<32);
  }
  assert.equal(V.localIndex(31,31,31),32767);
  const chunks=new Map();const dirty=V.setVoxel(chunks,-32,31,0,1234567);
  assert.deepEqual(Array.from(dirty),['-1,0,0']); // absent/air neighbors have no faces to change
  assert.equal(V.getVoxel(chunks,-32,31,0),1234567);
  assert.equal(V.setVoxel(chunks,-32,31,0,1234567).length,0);
  assert.throws(()=>V.setVoxel(chunks,0.5,0,0,1));
});
test('solid cube greedy merges to six quads and seam culling removes internal chunk planes',()=>{
  const chunks=new Map([['0,0,0',new Int32Array(32768).fill(1)]]);
  assert.equal(V.meshChunk(chunks,'0,0,0').quads,6);
  chunks.set('1,0,0',new Int32Array(32768).fill(2));
  assert.equal(V.meshChunk(chunks,'0,0,0').quads,5);
  assert.equal(V.meshChunk(chunks,'1,0,0').quads,5);
  assert.deepEqual(emitted(chunks),faces(chunks));
});
test('isolated, mixed ID, negative coordinate, corner and cavity surfaces match brute-force faces',()=>{
  const chunks=new Map();
  let state=73;const random=()=>{state=(Math.imul(state,1664525)+1013904223)|0;return state>>>0;};
  for(let i=0;i<700;i++) V.setVoxel(chunks,29+random()%7,-3+random()%7,29+random()%7,1+random()%5);
  V.setVoxel(chunks,-1000,-1000,-1000,-7);
  const before=[...chunks].map(([k,a])=>[k,a.slice()]);
  assert.deepEqual(emitted(chunks),faces(chunks));
  for(const [k,a] of before) assert.deepEqual(chunks.get(k),a,'meshing is read-only');
});
test('large fragmented output promotes indices and retains material boundaries',()=>{
  const arr=new Int32Array(32768);
  for(let x=0;x<32;x++)for(let y=0;y<32;y++)for(let z=0;z<32;z++)if((x+y+z)%2===0)arr[x*1024+y*32+z]=1;
  const g=V.meshChunk(new Map([['0,0,0',arr]]),'0,0,0');
  assert.equal(g.quads,16384*6);assert.equal(g.indices.BYTES_PER_ELEMENT,4);
  const colors=V.colorize(g.blockIds,()=>({r:0.5,g:0.25,b:1}));
  assert.equal(colors.length,g.blockIds.length*4);assert.equal(colors[3],1);
});
test('empty chunks and invalid buffers',()=>{
  const g=V.meshChunk(new Map(),'0,0,0');assert.equal(g.indices.length,0);
  assert.throws(()=>V.meshHalo(new Int32Array(10)));
});
test('worker unavailable fallback, busy backpressure, cancellation and failure retry',()=>{
  const chunks=new Map([['0,0,0',new Int32Array(32768)]]);V.setVoxel(chunks,0,0,0,1);
  let count=0;const sync=new V.MesherClient(null);assert.equal(sync.usesWorker,false);
  sync.mesh(chunks,'0,0,0',g=>{assert.equal(g.quads,6);count++;});assert.equal(count,1);
  let worker;
  ctx.Worker=class {constructor(){worker=this;}postMessage(msg){this.msg=msg;}terminate(){this.terminated=true;}};
  const client=new V.MesherClient('worker.js');
  assert.equal(client.mesh(chunks,'0,0,0',()=>count++),true);
  assert.equal(client.mesh(chunks,'0,0,0',()=>count++),false);
  const oldID=worker.msg.id,cancelledWorker=worker;client.cancel();
  assert.equal(cancelledWorker.terminated,true,'cancellation stops actual worker computation');
  worker.onmessage({data:{id:oldID,geometry:{}}});assert.equal(count,1);
  client.mesh(chunks,'0,0,0',g=>{assert.equal(g.quads,6);count++;});
  worker.onerror({preventDefault(){}});assert.equal(client.usesWorker,false);assert.equal(count,2);
  client.dispose();sync.dispose();
});
test('grid adapter leaves the legacy fallback available without derivative support',()=>{
  assert.equal(V.createReferenceGrid({}, {getEngine:()=>({getCaps:()=>({standardDerivatives:false})})}),null);
});
test('single-mesh asset adapter preserves negative coordinates, IDs and index offsets',()=>{
  const blocks=[{x:-1,y:0,z:0,id:2},{x:32,y:2,z:4,id:100000},{x:0,y:0,z:0,id:0}];
  const chunks=V.chunksFromBlocks(blocks);
  assert.equal(V.getVoxel(chunks,-1,0,0),2);assert.equal(V.getVoxel(chunks,32,2,4),100000);
  const g=V.meshCombined(chunks);assert.equal(g.quads,12);
  assert.equal(Math.min(...g.positions),-1);assert.equal(Math.max(...g.indices),47);
  assert.deepEqual(emitted(chunks),faces(chunks));
});
test('dirty notifications are exact for negative boundaries, material changes and air neighbors',()=>{
  const chunks=new Map();
  // Three occupied face neighbors of a negative chunk corner; no diagonals needed.
  for(const p of [[-33,-32,-32],[-32,-33,-32],[-32,-32,-33]])V.setVoxel(chunks,...p,1);
  assert.deepEqual(Array.from(V.setVoxel(chunks,-32,-32,-32,2)).sort(),['-1,-1,-1','-2,-1,-1','-1,-2,-1','-1,-1,-2'].sort());
  assert.deepEqual(Array.from(V.setVoxel(chunks,-32,-32,-32,3)),['-1,-1,-1']);
  const changed=V.setVoxel(chunks,-32,-32,-32,0);assert.equal(changed.length,4);
  // Only announced chunks can differ after an edit (full rebuild is the oracle).
  for(const [p,id]of [[[-32,-32,-32],5],[[-32,-32,-32],7],[[-32,-32,-32],0],[[-1,-1,-1],1]]){
    const before=new Map([...chunks.keys()].map(k=>[k,JSON.stringify(Array.from(V.meshChunk(chunks,k).positions))]));
    const dirty=new Set(V.setVoxel(chunks,...p,id));
    for(const [key,positions]of before)if(!dirty.has(key))assert.equal(JSON.stringify(Array.from(V.meshChunk(chunks,key).positions)),positions);
  }
});
