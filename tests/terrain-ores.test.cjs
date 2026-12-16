const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const vm=require('node:vm');
const O=require('../terrain-ores.js');
const ids=require('../nameToId.json');
const P=require('../chunk-policy.js');

test('ore catalog uses real block IDs; settings default off and reject non-ore choices',()=>{
 for(const o of O.CATALOG)assert.equal(o.id,ids[o.name]);
 assert.equal(O.createSampler(undefined,1),null);
 assert.equal(O.createSampler({enabled:true,blocks:[]},1),null);
 assert.equal(O.createSampler({enabled:true,blocks:['Diamond Ore'],abundance:0},1),null);
 assert.deepEqual(O.normalize({enabled:true,blocks:['Air','Diamond Ore','Diamond Ore','Water'],abundance:200}),{enabled:true,blocks:['Diamond Ore'],abundance:100});
 assert.equal(O.normalize({abundance:NaN}).abundance,15);
});

test('ores are deterministic compact veins of selected IDs, only in deep stone',()=>{
 const sample=O.createSampler({enabled:true,blocks:['Diamond Ore','Moonstone Ore'],abundance:100},1234);
 const repeat=O.createSampler({enabled:true,blocks:['Moonstone Ore','Diamond Ore'],abundance:100},1234);
 const changed=O.createSampler({enabled:true,blocks:['Diamond Ore','Moonstone Ore'],abundance:100},1235);
 let found=0,different=0;
 for(let x=-8;x<16;x++)for(let y=0;y<16;y++)for(let z=-8;z<16;z++){
  const id=sample(x,y,z,24,28);assert.equal(id,repeat(x,y,z,24,28));
  if(id!==28){assert.ok(id===45||id===465);found++;}
  if(id!==changed(x,y,z,24,28))different++;
  for(const other of [0,2,4,40,126,147])assert.equal(sample(x,y,z,24,other),other);
  assert.equal(sample(x,y,z,y+5,28),28,'protect topsoil/surface');
 }
 assert.ok(found>100&&different>100);
 const count=abundance=>{const f=O.createSampler({enabled:true,blocks:['Coal Ore'],abundance},2);let n=0;for(let x=0;x<16;x++)for(let y=0;y<16;y++)for(let z=0;z<16;z++)if(f(x,y,z,32,28)!==28)n++;return n;};
 assert.ok(count(20)<count(80));
});

test('Python scalar ore sampler exactly matches JavaScript, including negative XYZ and signed seeds',()=>{
 for(const seed of [-2147483648,-1,0,42,4294967295]){
  const settings={enabled:true,blocks:['Coal Ore','Gold Ore','Emerald Ore'],abundance:73};
  const samples=Array.from({length:600},(_,i)=>[i%31-15,(i*7)%41-20,(i*13)%53-26,30,i%7?28:126]);
  const python=O.pythonSource(settings,seed)+`\nimport json\nsamples=json.loads('${JSON.stringify(samples)}')\nprint(json.dumps([ore_id(*s) for s in samples]))\n`;
  const got=JSON.parse(execFileSync('python3',['-c',python],{encoding:'utf8'}));const f=O.createSampler(settings,seed);
  assert.deepEqual(got,samples.map(p=>f(...p)));
 }
});

function generator(){
 const source=fs.readFileSync('terrain_editor.js','utf8'),start=source.indexOf('class TerrainGenerator {'),end=source.indexOf('window.TerrainGenerator = TerrainGenerator;',start)+'window.TerrainGenerator = TerrainGenerator;'.length;
 const context={window:{},BloxdTerrainOres:O,BloxdChunkPolicy:P,TextEncoder,TextDecoder,console};vm.runInNewContext(source.slice(start,end),context);
 const g=new context.window.TerrainGenerator();g.generateGrid=()=>{};g.syncGridToCustomEdits=()=>{};return g;
}

test('ore settings survive project, preset and undo snapshots; old projects reset safely to off',()=>{
 const g=generator(),settings={enabled:true,blocks:['Moonstone Ore'],abundance:34};g.config.oreSettings=settings;
 const data=g.exportProjectData();g.config.oreSettings=O.normalize();g.importProjectData(data);assert.deepEqual(g.config.oreSettings,settings);
 g.saveStateForUndo();g.config.oreSettings={enabled:true,blocks:[],abundance:1};assert.equal(g.undo(),true);assert.deepEqual(g.config.oreSettings,settings);
 g.presets.oreTest={config:{oreSettings:settings}};g.loadPreset('oreTest');assert.deepEqual(g.config.oreSettings,settings);
 g.importProjectData({type:'bloxd-terrain-project',config:{seed:3}});assert.equal(g.config.oreSettings.enabled,false);
 g.config.oreSettings=settings;g.loadPreset('no-such-preset'); // unknown preset must not mutate selection
 assert.deepEqual(g.config.oreSettings,settings);
});
