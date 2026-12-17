const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const vm=require('node:vm');
const B=require('../block_colors.js');
const ids=require('../nameToId.json');
const manifest=require('../assets/block-colors/manifest.json');
const source=fs.readFileSync('block_colors.js','utf8');
const table=JSON.parse(source.match(/const BC_SAMPLED = Object.freeze\(([^\n]+)\);/)[1]);

test('every catalog ID has a measured 1x1 color, including metadata and item variants',()=>{
 assert.equal(Object.keys(ids).length,2091);
 assert.deepEqual(Object.keys(table).sort(),Object.values(ids).map(String).sort());
 assert.deepEqual(Object.keys(manifest.blocks).sort(),Object.keys(table).sort());
 for(const [name,id]of Object.entries(ids)){
  assert.equal(manifest.blocks[id].name,name);
  assert.equal(B.hex(id),table[id],name+' before init');
  assert.ok(Number.isInteger(table[id])&&table[id]>=0&&table[id]<=0xffffff);
  assert.deepEqual(B.rgb(id),[(table[id]>>16&255)/255,(table[id]>>8&255)/255,(table[id]&255)/255]);
 }
 B.init(ids);
 for(const [name,id]of Object.entries(ids)){
  assert.equal(B.nameForId(id),name);
  assert.equal(B.hex(id),table[id],name+' after init (wood heuristics must not override samples)');
 }
 B.init({});
 for(const id of Object.values(ids))assert.equal(B.hex(id),table[id]);
 B.init(ids);
 assert.ok(Number.isInteger(B.hex(999999)),'unknown future IDs retain a safe fallback');
});

test('all artwork and sampling recipes are pinned, with only explicit invisible/internal exceptions',()=>{
 const names=new Set();
 for(const t of manifest.textures){
  assert.ok(!names.has(t.name));names.add(t.name);
  const data=fs.readFileSync(t.path);assert.equal(data.length,t.bytes);
  assert.equal(crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex'),t.gitBlobSHA1,t.name);
 }
 const noArt=[];
 for(const b of Object.values(manifest.blocks)){
  assert.notEqual(b.kind,'fallback',b.name);
  if(b.samples){
   assert.ok(b.samples.length>0,b.name);
   for(const [name,w]of b.samples){assert.ok(names.has(name),name);assert.ok(Number.isFinite(w)&&w>0,b.name);}
  }else if(b.kind==='no-art'){noArt.push(b.name);assert.ok(b.reason);}
  else{assert.equal(b.kind,'definition-color');assert.equal(b.name,'Water');}
 }
 assert.deepEqual(noArt.sort(),['Air','INTERNAL_MESH_Kart','Invisible Solid','temp','worldedit-ghost'].sort());
});

test('known textures match visible pixel means, not the old family guesses',()=>{
 const expected={'Dirt':0x865d49,'Stone':0x969393,'Sand':0xe0d4a8,'Grass Block':0x73824a,'Overgrown Grass Block':0x68a34e,'White Wool':0xeff0f1,'Blue Concrete':0x2d2f90,'Maple Wood Planks':0xaa8952,'Water':0x8080cc};
 for(const [name,color]of Object.entries(expected))assert.equal(B.hex(ids[name]),color,name);
 const recipes=name=>manifest.blocks[ids[name]].samples;
 assert.deepEqual(recipes('Grass Block'),[['dirt',1],['grass_block_side',4],['grass_top',1]]);
 assert.notEqual(B.hex(ids['Tall Grass']),B.hex(ids['Tall Grass|Top']));
 assert.notDeepEqual(recipes('Rice'),recipes('Rice|FreshlyGrown'));
 assert.notDeepEqual(recipes('Melting Ice'),recipes('Melting Ice|Breaking'));
 assert.equal(B.hex(ids['White Ceramic']),B.hex(ids['White Ceramic|meta|rot4']));
 assert.equal(B.hex(ids['Elm Door']),B.hex(ids['Elm Door|meta|rot2|open']));
 assert.notDeepEqual(recipes('Chili Pepper Plant_stage5'),recipes('Chili Pepper Plant_stage5|Lava'));
});

test('standalone browser API and every tool load the same self-contained sampled palette',()=>{
 const context={window:{}};vm.runInNewContext(source,context);
 for(const id of Object.values(ids))assert.equal(context.window.BloxdBlockColors.hex(id),B.hex(id));
 for(const tool of ['schem_converter','schem_chunk','schem_splitter','schem_placer','asset_placer','terrain_editor']){
  const html=fs.readFileSync(tool+'.html','utf8');
  assert.match(html,/src="block_colors\.js\?v=texture-averages-1"/);
 }
});

test('new terrain biome colors use block averages; custom/imported palettes and resets are preserved',()=>{
 const src=fs.readFileSync('terrain_editor.js','utf8'),start=src.indexOf('class TerrainGenerator {'),end=src.indexOf('window.TerrainGenerator = TerrainGenerator;',start)+'window.TerrainGenerator = TerrainGenerator;'.length;
 const window={BloxdBlockColors:B};
 vm.runInNewContext(src.slice(start,end),{window,BloxdTerrainOres:require('../terrain-ores.js'),BloxdChunkPolicy:require('../chunk-policy.js'),console,TextEncoder,TextDecoder});
 const g=new window.TerrainGenerator();
 for(const [key,biome]of Object.entries(g.biomes)){
  const colors=biome.blocks.map(n=>B.hex(g.getBlockId(n)));
  const hex='#'+[16,8,0].map(shift=>Math.round(colors.reduce((sum,h)=>sum+(h>>shift&255),0)/colors.length).toString(16).padStart(2,'0')).join('');
  assert.equal(biome.color,hex,key);assert.equal(g.builtinBiomes[key].color,hex);
 }
 g.saveCustomBiomes=()=>{};g.invalidateDetailChunks=()=>{};
 const original=g.biomes.plain.color;
 g.updateBiome('plain','My plain','#123456',['Grass Block']);assert.equal(g.biomes.plain.color,'#123456');assert.equal(g.biomes.plain.blocks[0],'Grass Block');
 g.addCustomBiome('mine','Custom','#abcdef',['Stone']);assert.equal(g.biomes.mine.color,'#abcdef');
 g.setBiomesCatalog({...g.biomes,plain:{...g.biomes.plain,color:'#654321'}});assert.equal(g.biomes.plain.color,'#654321');
 g.resetBiome('plain');assert.equal(g.biomes.plain.color,original);assert.equal(g.biomes.mine.color,'#abcdef');
});
