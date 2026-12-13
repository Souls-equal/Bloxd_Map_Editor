const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const P=require('../chunk-policy.js'),C=require('../schem_converter-core.js');
const avsc=require('avsc');
// Independent codec/schema: published M2B schema0, explicit coordinate-bearing
// array. Not our decoder, and no implicit dense box enumeration.
const schema=avsc.Type.forSchema({type:'record',name:'Schematic',fields:[
 {name:'headers',type:{type:'fixed',name:'Headers',size:4}},
 {name:'name',type:'string'},...['x','y','z','sizeX','sizeY','sizeZ'].map(name=>({name,type:'int'})),
 {name:'chunks',type:{type:'array',items:{type:'record',name:'Chunk',fields:[...['x','y','z'].map(name=>({name,type:'int'})),{name:'blocks',type:'bytes'}]}}}
]});
function chunk(id=2){const a=new Int32Array(32768);a[0]=id;a[32767]=id+1;return a;}
function fixture(n,coords=i=>[i,0,0]){const chunks={};for(let i=0;i<n;i++)chunks[coords(i).join(',')]=chunk(i%50+1);return chunks;}
function voxels(chunks,offset={x:0,y:0,z:0}){const map=new Map();for(const[key,a]of chunks instanceof Map?chunks:Object.entries(chunks)){const c=key.split(',').map(Number);for(let i=0;i<a.length;i++)if(a[i]!==0){const k=[c[0]*32+(i>>10)+offset.x,c[1]*32+((i>>5)&31)+offset.y,c[2]*32+(i&31)+offset.z].join(',');assert.ok(!map.has(k),'duplicate '+k);map.set(k,a[i]);}}return map;}
function reconstruct(parts){const all=new Map();for(const p of parts){const decoded=schema.fromBuffer(Buffer.from(p.bytes));assert.deepEqual([decoded.x,decoded.y,decoded.z],[0,0,0]);assert.equal(decoded.chunks.length,p.chunks);assert.ok(p.chunks>0&&p.chunks<=200);const raw=C.parseBloxdschemChunks(p.bytes);assert.equal(Object.keys(raw.chunks).length,p.chunks);for(const[k,id]of voxels(raw.chunks,{x:p.ox,y:p.oy,z:p.oz})){assert.ok(!all.has(k),'duplicate between files '+k);all.set(k,id);}}return all;}
for(const n of [0,1,199,200,201,400,401,2001])test('optimal strict packing and reconstruction: '+n,()=>{
 const chunks=fixture(n),size={x:Math.max(1,n)*32+7,y:37,z:35};
 const result=C.buildOutputs({name:'boundary',grid:{chunks,width:size.x,height:size.y,length:size.z}},{mode:'single'});
 assert.equal(result.length,Math.ceil(n/200));assert.deepEqual(reconstruct(result),voxels(chunks));
 for(const p of result)assert.deepEqual(C.parseBloxdschemChunks(p.bytes).size,size,'preserve trailing dimensions');
 if(n>200)assert.throws(()=>C.encodeSchem('bad',chunks,size.x,size.y,size.z),/200/);
});
test('sparse disconnected islands and huge gaps do not allocate/export the box',()=>{
 const chunks=fixture(401,i=>[i*1000,(i%3)*2000,i%5*3000]);chunks['7,0,0']=new Int32Array(32768);
 const size={x:13000000,y:130000,z:400000};const parts=P.buildOutputs(chunks,size,'sparse');
 assert.equal(parts.length,3);assert.equal(parts.reduce((n,p)=>n+p.chunks,0),401);assert.ok(parts.reduce((n,p)=>n+p.bytes.length,0)<20000);
 assert.deepEqual(reconstruct(parts),voxels(chunks));
});
test('negative coordinates including Y preserve exact placement through common aligned offset',()=>{
 const chunks=fixture(201,i=>[i-100,(i%5)-3,50-i]);const parts=P.buildOutputs(chunks,{x:4000,y:100,z:2000},'negative');
 assert.deepEqual(reconstruct(parts),voxels(chunks));assert.ok(parts.every(p=>p.oy===-96));assert.match(parts[0].filename,/_x-3200_y-96_z-4800/);
});
test('air allocation, empty import RLE and edits-to-air never count as meaningful chunks',()=>{
 const chunks={'0,0,0':chunk(1),'1,0,0':new Int32Array(32768)};
 assert.equal(P.count(chunks),1);assert.equal(schema.fromBuffer(Buffer.from(C.encodeSchem('air',chunks,64,32,32))).chunks.length,1);
 const airRecord={headers:Buffer.alloc(4),name:'air',x:0,y:0,z:0,sizeX:64,sizeY:32,sizeZ:32,chunks:[{x:0,y:0,z:0,blocks:Buffer.from([128,128,2,0])}]};
 // 32768 as unsigned varint is 80 80 02. Empty chunks decoded before allocation.
 assert.equal(P.decodeRLE(airRecord.chunks[0].blocks),null);
 assert.deepEqual(C.parseBloxdschemChunks(schema.toBuffer(airRecord)).chunks,{});
 const g=new C.BloxdGrid(64,32,32);g.setBlock(0,0,0,1);g.setBlock(1,0,0,126);g.setBlock(0,0,0,0);assert.equal(g.total,1);assert.equal(P.count(g.chunks),1);g.setBlock(1,0,0,0);assert.equal(g.total,0);assert.deepEqual(g.chunks,{});g.setBlock(33,0,0,0);assert.deepEqual(g.chunks,{});
});
test('unknown/high IDs survive; mutable data cannot be served from a stale encoding cache',()=>{
 const chunks={'0,0,0':chunk(1000000)};chunks['0,0,0'][42]=2147483647;
 const first=P.buildOutputs(chunks,{x:32,y:32,z:32});chunks['0,0,0'][42]=126;
 const second=P.buildOutputs(chunks,{x:32,y:32,z:32});assert.notDeepEqual(first[0].bytes,second[0].bytes);assert.deepEqual(reconstruct(second),voxels(chunks));
});
test('translation, chunk-boundary rebucketing and overlapping imports do not mutate source arrays',()=>{
 const source=fixture(3,i=>[i-1,0,0]),snapshot=Object.values(source).map(a=>a.slice());
 for(const offset of [{x:0,y:0,z:0},{x:32,y:-32,z:32000},{x:-33,y:17,z:31}]){
  const dest=P.translateInto(new Map(),source,offset);assert.deepEqual(voxels(dest),voxels(source,offset));
  P.translateInto(dest,source,offset);assert.deepEqual(voxels(dest),voxels(source,offset));
 }
 Object.values(source).forEach((a,i)=>assert.deepEqual(a,snapshot[i]));
});
test('streamed terrain records produce the same exact map with at most 200 per file',()=>{
 const chunks=fixture(401,i=>[i%20,Math.floor(i/20),0]);chunks['1,30,0']=new Int32Array(32768);
 const stream=P.createStream('terrain',{x:640,y:1024,z:32});for(const[key,a]of Object.entries(chunks))stream.add(key,a);
 const parts=stream.finish();assert.deepEqual(parts.map(p=>p.chunks),[200,200,1]);assert.deepEqual(reconstruct(parts),voxels(chunks));
});
test('corrupt inputs are rejected rather than silently losing meaningful data',()=>{
 assert.throws(()=>P.buildOutputs({'0,0,0':new Int32Array(3)},{x:32,y:32,z:32}));
 assert.throws(()=>P.plan({}, {x:32,y:32,z:32},201));
 assert.throws(()=>P.decodeRLE(Uint8Array.from([0,1])),/run length/);
 assert.throws(()=>P.decodeRLE(Uint8Array.from([1])),/Truncated/);
});
module.exports={schema,voxels,reconstruct};

test('downloadable Python writer inherits the shared cap, omits air and reconstructs 201 chunks',()=>{
 const source=fs.readFileSync('terrain_editor.js','utf8'),start=source.indexOf('        return `',source.indexOf('    getBloxdFormatPyContent()'))+'        return '.length,end=source.indexOf('`;\n    }',start)+1;
 const python=vm.runInNewContext(source.slice(start,end),{BloxdChunkPolicy:P});
 const script=python+`\nimport tempfile, os, json, base64\nwith tempfile.TemporaryDirectory() as d:\n    path=os.path.join(d,'world.bloxdschem')\n    with open(path,'wb') as f:\n        w=BloxdSchemWriter(f,'test',6432,32,32)\n        for i in range(201):\n            w.add_chunk(i,0,0,_uvarint(1)+_uvarint(i+1)+_uvarint(32767)+_uvarint(0))\n        w.add_chunk(201,0,0,_uvarint(32768)+_uvarint(0))\n        w.finish()\n    files=[base64.b64encode(open(os.path.join(d,n),'rb').read()).decode() for n in sorted(os.listdir(d))]\n    print(json.dumps(files))\n`;
 const files=JSON.parse(execFileSync('python3',['-c',script],{encoding:'utf8'}));assert.equal(files.length,2);
 const expected=new Map(Array.from({length:201},(_,i)=>[i*32+',0,0',i+1]));
 assert.deepEqual(reconstruct(files.map(b=>{const bytes=Buffer.from(b,'base64');return {bytes,chunks:C.parseBloxdschemChunks(bytes).totalBlocks,ox:0,oy:0,oz:0};})),expected);
});
