const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const P=require('../chunk-policy.js'),O=require('../terrain-ores.js'),C=require('../schem_converter-core.js');
function generator(){
 const source=fs.readFileSync('terrain_editor.js','utf8'),start=source.indexOf('class TerrainGenerator {'),end=source.indexOf('window.TerrainGenerator = TerrainGenerator;',start)+'window.TerrainGenerator = TerrainGenerator;'.length;
 const ctx={window:{},BloxdTerrainOres:O,BloxdChunkPolicy:P,TextEncoder,TextDecoder,console};vm.runInNewContext(source.slice(start,end),ctx);
 const g=new ctx.window.TerrainGenerator();g.generateGrid=()=>{};g.syncGridToCustomEdits=()=>{};return g;
}
test('new terrain grass defaults to real Overgrown ID, without renaming legacy Grass Block',()=>{
 const g=generator(),ids=require('../nameToId.json'),map=require('../block-texture-map.js');
 assert.equal(ids['Overgrown Grass Block'],3071);assert.equal(ids['Grass Block'],4);
 assert.ok(g.biomes.plain.blocks.includes('Overgrown Grass Block'));assert.ok(!g.biomes.plain.blocks.includes('Grass Block'));
 assert.equal(g.getBlockId('Overgrown Grass Block'),3071);assert.equal(g.getBlockId('Grass Block'),4);assert.equal(g.getBlockId('unknown-block-for-test'),3071);
 assert.equal(map.blocks[3071][0],map.blocks[4][1]);assert.equal(map.blocks[3071][1],map.blocks[4][1]);assert.equal(map.blocks[3071][2],map.blocks[4][1]);
 // Explicit older palettes remain intentional data when loading saved projects.
 g.biomes.plain.blocks=['Grass Block'];const project=g.exportProjectData();g.biomes.plain.blocks=['Overgrown Grass Block'];g.importProjectData(project);
 assert.deepEqual(Array.from(g.biomes.plain.blocks),['Grass Block']);assert.equal(g.getBlockId(g.biomes.plain.blocks[0]),4);
});
test('JavaScript export writes Overgrown 3071, including empty-palette fallback, with bounded full header coverage',()=>{
 for(const palette of [['Overgrown Grass Block'],[]]){
  const g=generator();Object.assign(g.config,{worldSizeX:16,worldSizeZ:16,minHeight:0,maxHeight:0,baseY:0,seaLevel:0,showWater:false});g.grid=null;g.fbmTerrain=()=>0;g.assignBiomeProcedural=()=> 'plain';g.getCustomEdit=()=>null;g.biomes.plain.blocks=palette;
  const parts=g.exportSchematicBinary().splitFiles;let count=0;
  for(const part of parts){const raw=C.parseBloxdschem(part.bytes);assert.ok(P.coveredCount(raw.size)<=200);for(const [key,id]of raw.blocks){assert.equal(id,3071,key);count++;}}
  assert.equal(count,256);
 }
});
test('generated Python name resolver supports old tables and missing-table fallback without substituting ID 4',()=>{
 const script=generator().exportPythonScript(),start=script.indexOf('_SUBSTITUTIONS ='),end=script.indexOf('\nbiomes =',start),resolver=script.slice(start,end);
 const result=execFileSync('python3',['-c',`import json\n${resolver}\nresults=[]\nfor NAME_TO_ID in [{"Grass Block":4}, {"Grass Block":4,"Overgrown Grass Block":3071}]:\n    results.append([block_id("Overgrown Grass Block"),block_id("Grass Block"),block_id("unknown")])\nprint(json.dumps(results))\n`],{encoding:'utf8'});
 assert.deepEqual(JSON.parse(result),[[3071,4,3071],[3071,4,3071]]);
});
