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
function reconstruct(parts){const all=new Map(),boxes=[];for(const p of parts){const decoded=schema.fromBuffer(Buffer.from(p.bytes));const box={lo:[p.ox,p.oy,p.oz],hi:[p.ox+decoded.sizeX,p.oy+decoded.sizeY,p.oz+decoded.sizeZ]};assert.ok(!boxes.some(b=>b.lo.every((v,j)=>v<box.hi[j]&&b.hi[j]>box.lo[j])),'output header boxes must not overlap');boxes.push(box);assert.deepEqual([decoded.x,decoded.y,decoded.z],[0,0,0]);assert.equal(decoded.chunks.length,Math.ceil(decoded.sizeX/32)*Math.ceil(decoded.sizeY/32)*Math.ceil(decoded.sizeZ/32));assert.equal(decoded.chunks.length,p.chunks);assert.ok(p.chunks>0&&p.chunks<=200);assert.ok(Math.ceil(decoded.sizeX/32)*Math.ceil(decoded.sizeY/32)*Math.ceil(decoded.sizeZ/32)<=200,'full header coverage including air');const raw=C.parseBloxdschemChunks(p.bytes);assert.equal(Object.keys(raw.chunks).length,p.meaningfulChunks??p.chunks);for(const[k,id]of voxels(raw.chunks,{x:p.ox,y:p.oy,z:p.oz})){assert.ok(!all.has(k),'duplicate between files '+k);all.set(k,id);}}return all;}
for(const n of [0,1,199,200,201,400,401,2001])test('strict coverage packing and reconstruction: '+n,()=>{
 const chunks=fixture(n),size={x:Math.max(1,n)*32+7,y:37,z:35};
 const result=C.buildOutputs({name:'boundary',grid:{chunks,width:size.x,height:size.y,length:size.z}},{mode:'split'});
 assert.equal(result.length,Math.ceil(n/200));assert.deepEqual(reconstruct(result),voxels(chunks));
 if(P.coveredCount(size)<=200)for(const p of result)assert.deepEqual(C.parseBloxdschemChunks(p.bytes).size,size,'preserve valid source frame');
 if(P.coveredCount(size)>200)assert.throws(()=>C.buildOutputs({grid:{chunks,width:size.x,height:size.y,length:size.z}},{mode:'single'}),/including air/);
 if(n>200)assert.throws(()=>C.encodeSchem('bad',chunks,size.x,size.y,size.z),/200/);
});
test('sparse disconnected islands and huge gaps do not allocate/export the box',()=>{
 const chunks=fixture(401,i=>[i*1000,(i%3)*2000,i%5*3000]);chunks['7,0,0']=new Int32Array(32768);
 const size={x:13000000,y:130000,z:400000};const parts=P.buildOutputs(chunks,size,'sparse');
 assert.equal(parts.length,401);assert.equal(parts.reduce((n,p)=>n+p.chunks,0),401);assert.ok(parts.reduce((n,p)=>n+p.bytes.length,0)<20000);
 assert.deepEqual(reconstruct(parts),voxels(chunks));
});
test('negative coordinates including Y preserve exact placement through per-part aligned offsets',()=>{
 const chunks=fixture(201,i=>[i-100,(i%5)-3,50-i]);const parts=P.buildOutputs(chunks,{x:4000,y:100,z:2000},'negative');
 assert.deepEqual(reconstruct(parts),voxels(chunks));assert.ok(parts.every(p=>p.coveredChunks<=200));assert.ok(parts.some(p=>p.oy<0));
});
test('air allocation, empty import RLE and edits-to-air never count as meaningful chunks',()=>{
 const chunks={'0,0,0':chunk(1),'1,0,0':new Int32Array(32768)};
 assert.equal(P.count(chunks),1);assert.equal(schema.fromBuffer(Buffer.from(C.encodeSchem('air',chunks,64,32,32))).chunks.length,2);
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
 const parts=stream.finish();assert.equal(parts.length,3);assert.ok(parts.every(p=>p.coveredChunks<=200));assert.deepEqual(reconstruct(parts),voxels(chunks));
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
 const script=python+`\nimport tempfile, os, json, base64\nwith tempfile.TemporaryDirectory() as d:\n    path=os.path.join(d,'world.bloxdschem')\n    with open(path,'wb') as f:\n        w=BloxdSchemWriter(f,'test',6464,32,32)\n        for i in range(201):\n            w.add_chunk(i,0,0,_uvarint(1)+_uvarint(i+1)+_uvarint(32767)+_uvarint(0))\n        w.add_chunk(201,0,0,_uvarint(32768)+_uvarint(0))\n        w.finish()\n    files=[dict(filename=n,bytes=base64.b64encode(open(os.path.join(d,n),'rb').read()).decode()) for n in sorted(os.listdir(d))]\n    print(json.dumps(files))\n`;
 const files=JSON.parse(execFileSync('python3',['-c',script],{encoding:'utf8'}));assert.equal(files.length,2);
 const expected=new Map(Array.from({length:201},(_,i)=>[i*32+',0,0',i+1]));
 assert.deepEqual(reconstruct(files.map(f=>{const bytes=Buffer.from(f.bytes,'base64'),m=f.filename.match(/_x(-?\d+)_y(-?\d+)_z(-?\d+)/);return {bytes,chunks:C.parseBloxdschemChunks(bytes).totalBlocks,ox:m?+m[1]:0,oy:m?+m[2]:0,oz:m?+m[3]:0};})),expected);
});

for(const [positions,coverage,files] of [
 [[0,1,2],3,1],[[0,199],200,1],[[0,200],201,2],
 [[0,50,100,150,199],200,1],[[0,50,100,150,200],201,2],[[0,500],501,2]
])test('air-inclusive 1D coverage '+positions.join('/'),()=>{
 const chunks=Object.fromEntries(positions.map(x=>[x+',0,0',chunk()])),size={x:coverage*32,y:32,z:32};
 assert.equal(P.coveredCount(size),coverage);
 if(coverage>200){assert.throws(()=>P.encodeSchem('invalid',chunks,size.x,size.y,size.z),/including air/);assert.throws(()=>P.buildOutputs(chunks,size,'forced',{mode:'single'}),/including air/);}
 else assert.equal(P.buildOutputs(chunks,size,'valid',{mode:'single'}).length,1);
 const parts=P.buildOutputs(chunks,size);assert.equal(parts.length,files);assert.deepEqual(reconstruct(parts),voxels(chunks));
});
test('multiaxis coverage rounds each partial axis; padding and explicit air count',()=>{
 assert.deepEqual(P.filenameOffset('old_x0_z0_selection_x-64_y32_z-96.bloxdschem'),{x:-64,y:32,z:-96});
 assert.deepEqual(P.filenameOffset('1_[-64,32,-96].bloxdschem'),{x:-64,y:32,z:-96});
 assert.equal(P.coveredCount({x:33,y:33,z:33}),8);
 const chunks={'0,0,0':chunk(),'9,1,9':chunk(),'4,0,4':new Int32Array(32768)};
 assert.equal(P.coveredCount({x:320,y:64,z:320}),200);
 const valid=P.buildOutputs(chunks,{x:320,y:64,z:320},'cube',{mode:'single'});assert.deepEqual(reconstruct(valid),voxels(chunks));
 for(const size of [{x:321,y:64,z:320},{x:320,y:65,z:320},{x:320,y:64,z:321}]){
  assert.throws(()=>P.buildOutputs(chunks,size,'invalid',{mode:'single'}),/including air/);
  assert.deepEqual(reconstruct(P.buildOutputs(chunks,size)),voxels(chunks));
 }
 assert.throws(()=>P.encodeSchem('all-air',{},6401,32,32),/including air/);
 assert.throws(()=>P.createStream('forced',{x:6401,y:32,z:32},{forceSingle:true}),/including air/);
});
test('compact disconnected groups beat sequential count grouping; boxes do not overlap',()=>{
 const chunks={};for(const c of [[0,0,0],[199,0,0],[0,100,0],[199,100,0]])chunks[c.join(',')]=chunk();
 const parts=P.buildOutputs(chunks,{x:6400,y:3232,z:32});assert.equal(parts.length,2);
 assert.equal(parts.reduce((n,p)=>n+p.coveredChunks,0),202);assert.deepEqual(reconstruct(parts),voxels(chunks));
 for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++)assert.ok(['x','y','z'].some(k=>parts[i]['o'+k]+parts[i].size[k]<=parts[j]['o'+k]||parts[j]['o'+k]+parts[j].size[k]<=parts[i]['o'+k]),'disjoint headers');
});
test('streamed distant XYZ chunks rebase headers and never retain oversized full-frame dimensions',()=>{
 const chunks=fixture(3,i=>[i*500,i*300,i*200]);const stream=P.createStream('gaps',{x:32032,y:19232,z:12832});
 for(const [key,a]of Object.entries(chunks))stream.add(key,a);
 const parts=stream.finish();assert.equal(parts.length,3);assert.ok(parts.every(p=>p.coveredChunks===1));assert.deepEqual(reconstruct(parts),voxels(chunks));
});

test('every serialized record, including air, exactly fills the bounded header grid',()=>{
 const parts=P.buildOutputs({'0,0,0':chunk(),'199,0,0':chunk()},{x:6400,y:32,z:32});
 const d=schema.fromBuffer(Buffer.from(parts[0].bytes));assert.equal(d.chunks.length,200);
 assert.equal(d.chunks.filter(r=>P.decodeRLE(r.blocks)===null).length,198);
 assert.deepEqual(d.chunks.map(r=>r.x),Array.from({length:200},(_,i)=>i));
 assert.equal(parts[0].coveredChunks,200);assert.equal(parts[0].meaningfulChunks,2);
 assert.deepEqual(reconstruct(parts),voxels({'0,0,0':chunk(),'199,0,0':chunk()}));
});

test('downloadable Python writer counts air gaps, uses local headers/XYZ offsets and refuses forced single',()=>{
 const source=fs.readFileSync('terrain_editor.js','utf8'),start=source.indexOf('        return `',source.indexOf('    getBloxdFormatPyContent()'))+'        return '.length,end=source.indexOf('`;\n    }',start)+1;
 const python=vm.runInNewContext(source.slice(start,end),{BloxdChunkPolicy:P});
 const cases=[[[0,0,0],[1,0,0],[2,0,0]],[[0,0,0],[199,0,0]],[[0,0,0],[200,0,0]],[[0,0,0],[50,0,0],[100,0,0],[150,0,0],[199,0,0]],[[0,0,0],[50,0,0],[100,0,0],[150,0,0],[200,0,0]],[[0,0,0],[500,0,0]],[[0,0,0],[9,1,9]],[[0,0,0],[10,1,9]],[[0,0,0],[0,500,0]]];
 cases.push(Array.from({length:201},(_,i)=>[i%15*3,0,Math.floor(i/15)*3]));
 const script=python+`\nimport tempfile, os, json, base64\ncases=json.loads('${JSON.stringify(cases)}')\nresults=[]\nfor coords in cases:\n    size=tuple((max(p[j] for p in coords)+1)*32 for j in range(3))\n    with tempfile.TemporaryDirectory() as d:\n        path=os.path.join(d,'map.bloxdschem')\n        with open(path,'wb') as f:\n            w=BloxdSchemWriter(f,'map',*size,pos=(-64,32,-96))\n            for p in coords: w.add_chunk(*p,_uvarint(1)+_uvarint(2)+_uvarint(32767)+_uvarint(0))\n            w.finish()\n        parts=[]\n        for part in w.parts:\n            part['bytes']=base64.b64encode(open(part['filename'],'rb').read()).decode()\n            parts.append(part)\n        refused=False\n        with open(os.path.join(d,'forced.bloxdschem'),'wb') as f:\n            try: BloxdSchemWriter(f,'forced',*size,force_single=True)\n            except ValueError: refused=True\n        results.append(dict(parts=parts,refused=refused))\nprint(json.dumps(results))\n`;
 const result=JSON.parse(execFileSync('python3',['-c',script],{encoding:'utf8'}));
 assert.equal(result.at(-1).parts.length,7,'Python adaptive sparse grouping');
 result.forEach((r,i)=>{
  const size=[0,1,2].map(j=>(Math.max(...cases[i].map(p=>p[j]))+1)*32);
  assert.equal(r.refused,size.reduce((n,v)=>n*Math.ceil(v/32),1)>200);
  for(const p of r.parts){const d=schema.fromBuffer(Buffer.from(p.bytes,'base64'));assert.equal(d.chunks.length,Math.ceil(d.sizeX/32)*Math.ceil(d.sizeY/32)*Math.ceil(d.sizeZ/32));assert.ok(d.chunks.length<=200);}
  const got=new Map();for(const p of r.parts){const raw=C.parseBloxdschem(Buffer.from(p.bytes,'base64'));for(const [key,id]of raw.blocks){const c=key.split(',').map(Number);const k=c.map((v,j)=>v+p.offset[j]).join(',');assert.ok(!got.has(k));got.set(k,id);}}
  assert.deepEqual(got,new Map(cases[i].map(c=>[c.map((v,j)=>v*32+[-64,32,-96][j]).join(','),2])));
 });
});

test('distant islands with different aspect ratios choose independent spatial shapes',()=>{
 const chunks=fixture(201,i=>[i,0,0]);Object.assign(chunks,fixture(201,i=>[1000,i,0]));
 const parts=P.buildOutputs(chunks,{x:32032,y:6432,z:32});assert.equal(parts.length,4);assert.deepEqual(reconstruct(parts),voxels(chunks));
});

for(const [name,n,coordinates,capacity] of [
 ['sparse 201',201,i=>[i%15*3,0,Math.floor(i/15)*3],30],
 ['islands 401',401,i=>[i%21*2,0,Math.floor(i/21)*2],60]
])test('adaptive planar packing reaches independent spatial file-count lower bound: '+name,()=>{
 const {maxBoxOccupancy}=require('../benchmarks/coverage-oracle.cjs');
 const points=Array.from({length:n},(_,i)=>coordinates(i)),common=chunk(),chunks=Object.fromEntries(points.map(p=>[p.join(','),common]));
 const max=maxBoxOccupancy(points);assert.equal(max,capacity);
 const parts=P.buildOutputs(chunks,{x:2000,y:32,z:2000});assert.equal(parts.length,Math.ceil(n/max));assert.equal(parts.length,7);
 assert.deepEqual(reconstruct(parts),voxels(chunks));
});
