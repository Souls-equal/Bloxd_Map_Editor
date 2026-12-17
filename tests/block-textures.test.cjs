const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const T=require('../block-textures.js'),map=require('../block-texture-map.js');
const manifest=require('../assets/bloxd-textures/manifest.json');
test('Bloxd originals, atlas and canonical face mappings are pinned and internally consistent',()=>{
 const ids=require('../nameToId.json');
 assert.deepEqual(fs.readdirSync('assets/bloxd-textures/source').sort(),manifest.textures.map(t=>t.file).sort());
 assert.deepEqual(map.atlas,manifest.atlas);
 for(const t of manifest.textures){
  const bytes=fs.readFileSync('assets/bloxd-textures/source/'+t.file);
  assert.equal(crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),t.gitBlobSHA1);
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 }
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync('assets/bloxd-textures/atlas.png')).digest('hex'),map.atlas.sha256);
 for(const [id,b] of Object.entries(manifest.blocks)){
  assert.equal(ids[b.name],+id,b.name);
  if(b.aliasOf)assert.deepEqual(map.blocks[id],map.blocks[b.aliasOf]);
  for(const [i,face]of ['side','top','bottom'].entries())assert.equal(map.blocks[id][i],manifest.textures.findIndex(t=>t.name===b[face])+1);
 }
 assert.equal(Object.keys(map.blocks).length,380);
 assert.equal(T.faceTile(4,0,1,0),map.blocks[4][1]);
 assert.equal(T.faceTile(4,0,-1,0),map.blocks[4][2]);
 assert.equal(T.faceTile(4,1,0,0),map.blocks[4][0]);
 assert.equal(T.faceTile(999999,0,1,0),0);
 for(const id of [948,667,668,721,722,618,619])assert.ok(T.faceTile(id,0,1,0)>0,'real house block '+id);
 assert.deepEqual(map.blocks[668],map.blocks[667]);
});
test('projected repeat coordinates retain negative/integer boundaries and do not subdivide greedy quads',()=>{
 for(const n of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){
  const a=new Float32Array(4),b=new Float32Array(4);
  T.vertex(a,0,-33,-2,-17,...n,4,.4,.6,.8);
  T.vertex(b,0,-1,30,15,...n,4,.4,.6,.8);
  assert.equal(Math.abs(b[0]-a[0]),32);assert.equal(Math.abs(b[1]-a[1]),32);
  assert.equal(a[2],T.faceTile(4,...n));assert.equal(a[3],b[3]);
 }
 const p=[-32,0,-32,-32,0,0,0,0,0,0,0,-32],n=Array.from({length:4},()=>[0,1,0]).flat();
 const result=T.coordinates(p,n,new Int32Array(4).fill(4));
 assert.equal(result.length,16);assert.equal(result[4+1]-result[1],32);
 assert.equal(T.coordinates(p,n,()=>999999)[2],0);
});
