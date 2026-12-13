import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import C from '../schem_converter-core.js';
const hooks={
 'schem_converter.js':`window.__packing={load:convertFile,export:doExport,get ready(){return mapsReady},get results(){return RESULTS}};downloadBlob=(blob,name)=>window.__downloads.push({blob,name});`,
 'schem_placer.js':`window.__packing={build:buildMergedSchem,load:loadFiles,parse:parseSchem,save:schemToJSON,restore:schemFromJSON,get state(){return state}};`,
 'schem_splitter.js':`window.__packing={load:handleImport,pack:packFullMap,unit:encodeUnitParts,detect:handleDetect};`,
 'schem_chunk.js':`window.__packing={load:loadFile,export:doExport,selected:buildSelectedMap,toggle:toggleColumn,all:selectAllChunks,none:deselectAllChunks,invert:invertSelection,get current(){return current}};downloadBlob=(blob,name)=>window.__downloads.push({blob,name});`
};
function compareParts(parts,expected){
 const got=new Map();let chunks=0;
 for(const p of parts){const raw=C.parseBloxdschem(p.bytes);chunks+=Object.keys(C.parseBloxdschemChunks(p.bytes).chunks).length;assert.ok(Object.keys(C.parseBloxdschemChunks(p.bytes).chunks).length<=200);for(const[k,id]of raw.blocks){const v=k.split(',').map(Number),key=[v[0]+(p.ox||0),v[1]+(p.oy||0),v[2]+(p.oz||0)].join(',');assert.ok(!got.has(key),'duplicate '+key);got.set(key,id);}}
 assert.deepEqual(got,new Map(expected));return chunks;
}
export async function chunkPackingBrowserTests(env){
 const reports=[];
 async function pageFor(tool){const p=await env.browser.newPage();p.__errors=[];p.on('pageerror',e=>p.__errors.push(e.message));await p.addInitScript(()=>{localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.lang','en');window.__downloads=[];});const file=tool+'.js';if(hooks[file])await p.route('**/'+file,async r=>{let source=await fs.readFile(file,'utf8'),at=source.lastIndexOf('})();');await r.fulfill({contentType:'text/javascript',body:source.slice(0,at)+hooks[file]+source.slice(at)});});await p.goto(env.base+tool+'.html');await p.waitForLoadState('load');return p;}
 // Schem Placer exports transformed world chunk coordinates incl. negative Y;
 // real ZIP import must restore each normalized part's rawMin before placement.
 {
 const p=await pageFor('schem_placer');await p.waitForFunction(()=>window.__packing?.state);const result=await p.evaluate(async()=>{
  const chunks=new Map(),expected=[];for(let i=0;i<201;i++){const a=new Int32Array(32768);a[0]=i%40+1;chunks.set(i+',0,0',a);expected.push([(i*32-65)+',-33,31',a[0]]);}
  const schem={blocks:chunks,size:{x:201*32,y:1,z:1},aabb:{minX:0,minY:0,minZ:0,maxX:201*32-1,maxY:0,maxZ:0}};
  const r=__packing.build([{schem,pos:{x:-65,y:-33,z:31}}],'negative');
  const files=r.outputs.map(o=>new File([o.bytes],o.filename));await __packing.load(files);
  const imported=[];for(const inst of __packing.state.instances)for(const[key,a]of inst.schem.blocks){const c=key.split(',').map(Number);for(let i=0;i<a.length;i++)if(a[i])imported.push([[c[0]*32+(i>>10)+inst.pos.x,c[1]*32+((i>>5)&31)+inst.pos.y,c[2]*32+(i&31)+inst.pos.z].join(','),a[i]]);}
  const padding=new Map(),a=new Int32Array(32768);a[5*1024+7*32+9]=650;padding.set('1,0,0',a);
  const parsed=__packing.parse(BloxdChunkPolicy.encodeSchem('padding',padding,100,90,80)),saved=__packing.restore(__packing.save(parsed));
  const padded=__packing.build([{schem:saved,pos:{...parsed.rawMin}}],'padding').outputs[0];
  return {parts:r.outputs.map(o=>({...o,bytes:Array.from(o.bytes)})),expected,imported,padded:{...padded,bytes:Array.from(padded.bytes)}};
 });assert.equal(result.parts.length,2);compareParts(result.parts,result.expected);assert.deepEqual(C.parseBloxdschem(result.padded.bytes).size,{x:100,y:90,z:80});compareParts([result.padded],[['37,7,9',650]]);assert.deepEqual(new Map(result.imported),new Map(result.expected));assert.deepEqual(p.__errors,[]);await p.close();reports.push('Schem Placer negative XYZ export/reimport, 201 chunks');console.log('PASS chunk packing Schem Placer');
 }
 // Splitter full-map packing does NOT use destructive platform detection.
 {
 const p=await pageFor('schem_splitter');const result=await p.evaluate(async()=>{
  const chunks=new Map(),expected=[];for(let i=0;i<201;i++){const a=new Int32Array(32768);a[0]=i%50+1;chunks.set((i*2)+',0,0',a);expected.push([i*64+',0,0',a[0]]);}
  // Deliberate floor rectangle: detection normally removes this. Full-map pack must retain it.
  for(let x=0;x<3;x++)for(let z=1;z<4;z++){chunks.get('0,0,0')[x*1024+z]=2;expected.push([x+',0,'+z,2]);}
  const outputs=BloxdChunkPolicy.buildOutputs(chunks,{x:201*64+7,y:33,z:37},'islands');await __packing.load(outputs.map(o=>new File([o.bytes],o.filename)));
  const parts=__packing.pack().map(p=>({...p,bytes:Array.from(p.bytes)}));
  // A single giant component cannot bypass the cap in the original unit workflow.
  const unit={blocks:Array.from({length:201},(_,i)=>({x:i*32,y:0,z:0,id:2})),aabb:{minX:0,minY:0,minZ:0,maxX:6400,maxY:0,maxZ:0}};
  const unitCounts=__packing.unit(unit,'unit').map(p=>p.chunks);
  return {parts,expected,unitCounts};
 });assert.equal(result.parts.length,2);assert.deepEqual(result.unitCounts,[200,1]);compareParts(result.parts,result.expected);assert.deepEqual(p.__errors,[]);await p.close();reports.push('Splitter sparse lossless full map + oversized component safety');console.log('PASS chunk packing Splitter');
 }
 // Chunk Editor: huge sparse bounds use no bounding-box selection allocation;
 // deselect/select/invert/column controls and real forced-single download obey policy.
 {
 const p=await pageFor('schem_chunk');const result=await p.evaluate(async()=>{
  const chunks=new Map();for(let i=0;i<3;i++){const a=new Int32Array(32768);a[0]=i+1;chunks.set((i*10000)+',0,0',a);}
  const bytes=BloxdChunkPolicy.encodeSchem('gaps',chunks,640032,32,32);await __packing.load(new File([bytes],'gaps.bloxdschem'));
  if(!__packing.current?.sparseUI)throw Error('sparse UI not active');
  __packing.none();if(__packing.selected())throw Error('deselect');__packing.invert();if(Object.keys(__packing.selected().chunks).length!==3)throw Error('invert');
  __packing.toggle(10000,0);if(Object.keys(__packing.selected().chunks).length!==2)throw Error('column');__packing.all();await __packing.export('single');
  return {bytes:Array.from(new Uint8Array(await __downloads.at(-1).blob.arrayBuffer())),size:__packing.current.size};
 });const decoded=C.parseBloxdschem(result.bytes);assert.deepEqual(decoded.size,result.size);assert.equal(decoded.totalBlocks,3);assert.deepEqual([...decoded.blocks.keys()],['0,0,0','320000,0,0','640000,0,0']);assert.deepEqual(p.__errors,[]);await p.close();reports.push('Chunk Editor sparse bounds, selection and forced-single download');console.log('PASS chunk packing Chunk Editor');
 }
 // Converter real MCEdit import + forced-single UI export yields a valid ZIP.
 {
 const p=await pageFor('schem_converter');await p.waitForFunction(()=>window.__packing?.ready);await p.addScriptTag({url:env.base+'benchmarks/global-page.js'});
 const result=await p.evaluate(async()=>{
  const chunks=new Map();for(let i=0;i<201;i++){const a=new Int32Array(32768);a[0]=1;chunks.set(i+',0,0',a);}
  const bytes=GlobalProfile.legacyNBT({chunks,dimensions:[6432,1,1]});await __packing.load(new File([bytes],'wide.schematic'));await __packing.export('single');
  const zip=await JSZip.loadAsync(__downloads.at(-1).blob),parts=[];
  for(const name of Object.keys(zip.files))if(name.endsWith('.bloxdschem'))parts.push({filename:name,bytes:Array.from(await zip.files[name].async('uint8array'))});
  return parts;
 });assert.equal(result.length,2);compareParts(result,Array.from({length:201},(_,i)=>[i*32+',0,0',28]));assert.deepEqual(p.__errors,[]);await p.close();reports.push('Converter real MCEdit -> forced-single 200+1 ZIP');console.log('PASS chunk packing Converter');
 }
 // Terrain real sampler has exactly one layer of meaningful chunks at topY=0.
 // 201 chunks -> two files, not bounds*extra-Y chunks, even forceSingle=true.
 {
 const p=await pageFor('terrain_editor');await p.waitForFunction(()=>window.generatorInstance);const result=await p.evaluate(async()=>{
  const g=new TerrainGenerator();Object.assign(g.config,{worldSizeX:32,worldSizeZ:201*32,baseY:0,seaLevel:0,minHeight:0,maxHeight:0,showWater:false,forceSingleSchem:true});
  // export UI normally caps axes at 2048. Use 15x15=225 meaningful chunks instead.
  Object.assign(g.config,{worldSizeX:480,worldSizeZ:480});g.grid=null;g.fbmTerrain=()=>0;g.assignBiomeProcedural=()=> 'plain';g.getCustomEdit=()=>null;g.biomes.plain.blocks=['Stone'];
  const out=g.exportSchematicBinary();
  // Partial edge chunks, shapes, and the old 2048 clamp must not lose columns.
  Object.assign(g.config,{worldSizeX:32,worldSizeZ:32});g.shapeMask=[[1]];g.currentGridMeta={startWorldX:-16,startWorldZ:-16,stepX:1,stepZ:1};g.isInShape=(x,z)=>x===0&&z===0;const masked=g.exportSchematicBinary();g.shapeMask=null;
  Object.assign(g.config,{worldSizeX:2081,worldSizeZ:1});const edge=g.exportSchematicBinary();
  Object.assign(g.config,{worldSizeX:33,worldSizeZ:33});
  const oldManager=window.zoneManager;let restored=0;
  const state={config:{...g.config}};g.restoreSnapshot=s=>{Object.assign(g.config,s.config);restored++;};
  window.zoneManager={activeIdx:0,saveCurrent(){},zones:[{state,offsetX:-33,offsetZ:0,name:'left'},{state,offsetX:0,offsetZ:0,name:'right'}]};
  const makeURL=URL.createObjectURL;let captured;URL.createObjectURL=blob=>{captured=blob;return makeURL(blob);};
  await UIManager.prototype._exportAllZones.call({generator:g},{},(a,b)=>a||b,null,null,null,null,null);
  URL.createObjectURL=makeURL;window.zoneManager=oldManager;
  return {files:out.splitFiles.map(p=>({filename:p.name,bytes:Array.from(p.bytes)})),edge:edge.splitFiles.map(p=>({bytes:Array.from(p.bytes)})),zones:Array.from(new Uint8Array(await captured.arrayBuffer())),masked:Array.from(masked),restored};
 });assert.equal(result.files.length,2);let total=0;for(const f of result.files){const decoded=C.parseBloxdschemChunks(f.bytes);assert.ok(Object.keys(decoded.chunks).length<=200);assert.equal(decoded.totalBlocks,Object.keys(decoded.chunks).length*1024);total+=Object.keys(decoded.chunks).length;for(const a of Object.values(decoded.chunks))for(let i=0;i<a.length;i++)assert.equal(a[i],((i>>5)&31)===0?28:0); }assert.equal(total,225);
 assert.equal(C.parseBloxdschem(result.masked).totalBlocks,1);
 compareParts(result.edge,Array.from({length:2081},(_,x)=>[x+',0,0',28]));
 const zones=C.parseBloxdschem(result.zones);assert.equal(zones.totalBlocks,66*33);assert.equal(result.restored,3);
 const expectedZones=new Map();for(let x=-33;x<33;x++)for(let z=0;z<33;z++)expectedZones.set(x+',0,'+z,28);
 compareParts([{bytes:result.zones,ox:-64}],expectedZones);assert.deepEqual(p.__errors,[]);await p.close();reports.push('Terrain actual sampler 225 occupied chunks -> 200+25; forceSingle enforced');console.log('PASS chunk packing Terrain');
 }
 // Actual Asset world matrix path: all four supported rotations, translations,
 // positive/non-unit/mirrored scale, center offset and anchor metadata.
 {
 const p=await pageFor('asset_placer');await p.waitForFunction(()=>window.Exporter&&window.appScene);const result=await p.evaluate(async()=>{
  const source={size:{x:40,y:4,z:3},blocks:[{x:0,y:0,z:0,id:1},{x:39,y:3,z:2,id:126},{x:11,y:2,z:1,id:1222}]};
  const tests=[];
  for(const rotation of [0,90,180,270])for(const scale of [1,2,-1]){
   const mesh=new BABYLON.Mesh('export-test',appScene);mesh.position.set(-71,23,45);mesh.rotation.y=rotation*Math.PI/180;mesh.scaling.set(scale,Math.abs(scale),Math.abs(scale));mesh.computeWorldMatrix(true);
   const inst={name:'test',mesh,position:mesh.position,rotationY:rotation,_centerOffset:{x:19.5,z:1},autoTerraform:false};
   const manager={instances:[inst],getTemplateSchem:()=>source};const exporter=new Exporter(manager);const anchor={x:100,y:20,z:-300};
   const bound=exporter._instanceWorldAABB(inst),origin={x:Math.floor(bound.minX/32)*32,y:Math.round(bound.minY),z:Math.floor(bound.minZ/32)*32};
   const expected=source.blocks.map(b=>{const v=BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(b.x-inst._centerOffset.x,b.y,b.z-inst._centerOffset.z),mesh.getWorldMatrix());return [[Math.round(v.x)-origin.x,Math.round(v.y)-origin.y,Math.round(v.z)-origin.z].join(','),b.id];});
   const out=await exporter._generateExport({anchor,forceSingle:true});if(!out)throw Error('missing asset export');tests.push({parts:out.files.map(f=>({bytes:Array.from(f.bytes)})),expected,positions:out.files.map(f=>[f.posX,f.posY,f.posZ])});mesh.dispose();
  }
  const exporter=new Exporter({instances:[],getTemplateSchem:()=>source});exporter.HARD_MAX_BLOCKS=1;
  // Low-level writer cannot bypass the cap either.
  const chunks=new Map();for(let i=0;i<201;i++){const a=new Int32Array(32768);a[0]=2;chunks.set(i+',0,0',a);}let refused=false;try{exporter._writeBinaryFromChunks(chunks,6432,32,32);}catch{refused=true;}
  return {tests,refused};
 });assert.equal(result.tests.length,12);for(const r of result.tests){compareParts(r.parts,r.expected);assert.deepEqual(r.positions,[[100,20,-300]]);}assert.equal(result.refused,true);assert.deepEqual(p.__errors,[]);await p.close();reports.push('Asset 12 matrix/rotation/scale cases and low-level strict cap');console.log('PASS chunk packing Asset transforms');
 }
 return reports;
}
