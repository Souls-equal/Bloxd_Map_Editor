// Dedicated identical-input export benchmark. Historical core is evaluated without checkout.
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import avsc from 'avsc';
import P from '../chunk-policy.js';
import os from 'node:os';
import coverageOracle from './coverage-oracle.cjs';
const require=createRequire(import.meta.url);
const JSZip=require('../vendor/jszip.min.js');
const schema=avsc.Type.forSchema({type:'record',name:'Schematic',fields:[{name:'headers',type:{type:'fixed',name:'Headers',size:4}},{name:'name',type:'string'},...['x','y','z','sizeX','sizeY','sizeZ'].map(name=>({name,type:'int'})),{name:'chunks',type:{type:'array',items:{type:'record',name:'Chunk',fields:[...['x','y','z'].map(name=>({name,type:'int'})),{name:'blocks',type:'bytes'}]}}}]});
function verify(parts,f){
 const seen=new Set();let empty=0,duplicates=0,oversized=0,covered=0,maxCovered=0,incompleteGrids=0;
 for(const p of parts){
  const d=schema.fromBuffer(Buffer.from(p.bytes));
  const cells=Math.ceil(d.sizeX/32)*Math.ceil(d.sizeY/32)*Math.ceil(d.sizeZ/32);
  if(d.chunks.length!==cells)incompleteGrids++;
  covered+=cells;maxCovered=Math.max(maxCovered,cells);if(cells>200)oversized++;
  for(const r of d.chunks){
   assert.ok(r.x>=0&&r.y>=0&&r.z>=0&&r.x*32<d.sizeX&&r.y*32<d.sizeY&&r.z*32<d.sizeZ,'record inside header');
   const a=P.decodeRLE(r.blocks);if(!a){empty++;continue;}
   const key=[r.x+p.ox/32,r.y+(p.oy||0)/32,r.z+p.oz/32].join(',');
   assert.deepEqual(a,f.grid.chunks[key],f.name+' '+key);if(seen.has(key))duplicates++;seen.add(key);
  }
 }
 return {incompleteCoveredGrids:incompleteGrids,verifiedUniqueChunks:seen.size,verifiedEmptyRecords:empty,duplicateChunkRecords:duplicates,missingChunks:f.meaningful-seen.size,oversizedFiles:oversized,totalCoveredChunks:covered,maxCoveredChunks:maxCovered,coveredAirChunks:covered-seen.size};
}

const revision=process.env.BENCH_REV;
const source=revision?execFileSync('git',['show',`${revision}:schem_converter-core.js`],{encoding:'utf8'}):await fs.readFile('schem_converter-core.js','utf8');
const ctx={module:{exports:{}},require: p=>{if(revision&&p==='./chunk-policy.js'){const pc={module:{exports:{}},TextEncoder,Uint8Array,Int32Array,Map};vm.runInNewContext(execFileSync('git',['show',`${revision}:chunk-policy.js`],{encoding:'utf8'}),pc);return pc.module.exports;}return require('../'+p.replace(/^\.\//,''));},TextEncoder,TextDecoder,Uint8Array,Int32Array,Map,console};
vm.runInNewContext(source,ctx);const C=ctx.module.exports;
const solid=new Int32Array(32768).fill(2), single=new Int32Array(32768),air=new Int32Array(32768);single[1025]=12345;
const cases=[];
function fixture(name,n,coords,dense=false,empty=0){const chunks={};let max=[0,0,0];for(let i=0;i<n;i++){const p=coords(i);chunks[p.join(',')]=dense?solid:single;max=max.map((x,j)=>Math.max(x,p[j]));}for(let i=0;i<empty;i++){const p=[max[0]+1+i,0,0];chunks[p.join(',')]=air;}max[0]+=empty;return {name,grid:{width:(max[0]+1)*32,height:(max[1]+1)*32,length:(max[2]+1)*32,chunks},meaningful:n,allocated:n+empty};}
for(const n of [199,200,201])cases.push(fixture('boundary-'+n,n,i=>[i,0,0]));
cases.push(fixture('dense-600',600,i=>[i%20,Math.floor(i/200),Math.floor(i/20)%10],true));
cases.push(fixture('sparse-201',201,i=>[(i%15)*3,0,Math.floor(i/15)*3]));
cases.push(fixture('islands-401',401,i=>[i%21*2,0,Math.floor(i/21)*2]));
cases.push(fixture('allocated-air',3,i=>[i,0,0],false,997));
cases.push(fixture('tall-201',201,i=>[0,i,0]));
cases.push(fixture('large-5000',5000,i=>[i%100,0,Math.floor(i/100)]));
cases.push(fixture('empty',0,()=>[0,0,0],false,100));
if(process.argv.includes('--isolated')){
 await fs.mkdir('.cache',{recursive:true});const runs=[];
 for(const f of cases){const output='.cache/chunk-packing-'+f.name+'.json';execFileSync(process.execPath,['--expose-gc','benchmarks/chunk-packing.mjs'],{env:{...process.env,CHUNK_CASE:f.name,OUTPUT_FILE:output},stdio:'inherit'});runs.push(JSON.parse(await fs.readFile(output,'utf8')));}
 const combined={...runs[0],notes:runs[0].notes+' Each case runs in a fresh child process; maxRSS is observed immediately after export, before verification/ZIP, and includes startup/fixtures/hashing. All fixture dictionaries exist but equal arrays are shared.',results:runs.flatMap(r=>r.results)};
 await fs.writeFile('benchmarks/results/chunk-packing-'+(process.env.BENCH_LABEL||'after')+'.json',JSON.stringify(combined,null,2)+'\n');process.exit(0);
}
const results=[];
for(const f of cases.filter(f=>!process.env.CHUNK_CASE||f.name===process.env.CHUNK_CASE)){
 const hash=createHash('sha256').update(JSON.stringify([f.name,f.grid.width,f.grid.height,f.grid.length]));for(const[k,a]of Object.entries(f.grid.chunks))hash.update(k).update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength));
 global.gc?.();const mem0=process.memoryUsage(),t=performance.now();const parts=C.buildOutputs(f,{mode:'auto'}),ms=performance.now()-t,mem1=process.memoryUsage(),rss=process.resourceUsage().maxRSS;
 const stored=parts.reduce((n,p)=>n+p.chunks,0),oracle=verify(parts,f),zip=new JSZip(),zipStart=performance.now();for(const p of parts)zip.file(p.filename,p.bytes);const zipped=parts.length?await zip.generateAsync({type:'uint8array',compression:'DEFLATE'}):new Uint8Array(0);
 const capacity=coverageOracle.maxBoxOccupancy(Object.entries(f.grid.chunks).filter(([,a])=>P.meaningful(a)).map(([key])=>key.split(',').map(Number))),lowerBound=capacity?Math.ceil(f.meaningful/capacity):0;
 results.push({maxOccupiedPerLegalBoxUpperBound:capacity,fileCountLowerBound:lowerBound,name:f.name,inputSHA256:hash.digest('hex'),boundingChunks:f.grid.width/32*f.grid.height/32*f.grid.length/32,originalAllocatedChunks:f.allocated,meaningfulChunks:f.meaningful,emptyAllocatedChunks:f.allocated-f.meaningful,outputFiles:parts.length,outputChunks:stored,outputEmptyChunks:oracle.verifiedEmptyRecords,averageChunksPerFile:parts.length?stored/parts.length:0,bytes:parts.reduce((n,p)=>n+p.bytes.byteLength,0),zipBytes:zipped.length,zipPackagingMs:performance.now()-zipStart,processingMs:ms,heapDeltaBytes:mem1.heapUsed-mem0.heapUsed,arrayBufferDeltaBytes:mem1.arrayBuffers-mem0.arrayBuffers,processMaxRSSKiB:rss,downloadedBytes:null,...oracle});
 if(!revision){assert.equal(parts.length,lowerBound);assert.equal(oracle.oversizedFiles,0);assert.equal(oracle.missingChunks,0);assert.equal(oracle.duplicateChunkRecords,0);assert.equal(oracle.verifiedEmptyRecords,oracle.coveredAirChunks);assert.equal(oracle.incompleteCoveredGrids,0);}
 console.log(f.name,parts.length,ms.toFixed(1)+'ms');
}
const label=process.env.BENCH_LABEL||'after';await fs.writeFile(process.env.OUTPUT_FILE||`benchmarks/results/chunk-packing-${label}.json`,JSON.stringify({revision:revision||execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),dirty:!revision,node:process.version,platform:process.platform,cpu:os.cpus()[0].model,logicalCPUs:os.availableParallelism(),policySHA256:createHash('sha256').update(revision?execFileSync('git',['show',`${revision}:chunk-policy.js`]):await fs.readFile('chunk-policy.js')).digest('hex'),sourceSHA256:createHash('sha256').update(source).digest('hex'),notes:'No network I/O during export. ZIP totals use identical DEFLATE packaging of schematic files only, excluding guides. Timing excludes fixtures, hashing, independent Avro reconstruction checks and ZIP packaging. Deltas are synchronous before/after, not true peak; maxRSS is process high-water up to the end of export (before independent decoding or ZIP packaging). Arrays deliberately shared between equal synthetic chunks to bound fixture memory, not production cache.',results},null,2)+'\n');
