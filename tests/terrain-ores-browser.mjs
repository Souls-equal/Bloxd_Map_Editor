import assert from 'node:assert/strict';
import C from '../schem_converter-core.js';
export async function terrainOreBrowserTests(env){
 const page=await env.browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.setItem('bloxdTools.lang','en');localStorage.setItem('bloxdTools.settingsHintSeen','1');});
 await page.goto(env.base+'terrain_editor.html');await page.waitForFunction(()=>window.generatorInstance&&window.uiManagerInstance);
 assert.equal(await page.locator('#cfg-ore-blocks input').count(),7);
 assert.equal(await page.locator('#cfg-ores-enabled').isChecked(),false);
 assert.equal(await page.locator('#cfg-ore-blocks input').first().isDisabled(),true);
 await page.locator('#cfg-ores-enabled').check();
 await page.locator('#cfg-ore-blocks input[value="Coal Ore"]').uncheck();
 await page.locator('#cfg-ore-blocks input[value="Iron Ore"]').uncheck();
 await page.locator('#cfg-ore-blocks input[value="Diamond Ore"]').check();
 await page.locator('#cfg-ore-blocks input[value="Moonstone Ore"]').check();
 await page.locator('#cfg-ore-abundance').evaluate(el=>{el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
 const result=await page.evaluate(async()=>{
  const settings=JSON.parse(JSON.stringify(generatorInstance.config.oreSettings));
  const g=new TerrainGenerator();Object.assign(g.config,{worldSizeX:16,worldSizeZ:16,baseY:0,seaLevel:44,minHeight:40,maxHeight:40,showWater:true,seed:1234});
  g.grid=null;g.fbmTerrain=()=>40;g.assignBiomeProcedural=()=> 'plain';g.getCustomEdit=()=>null;g.biomes.plain.blocks=['Stone'];
  const encode=()=>g.exportSchematicBinary().splitFiles.map(f=>({bytes:Array.from(f.bytes),ox:f.offsetX||0,oy:f.offsetY||0,oz:f.offsetZ||0}));
  const baseline=encode();g.config.oreSettings=settings;const ores=encode(),repeat=encode();
  g.config.oreSettings={...settings,blocks:[]};const none=encode();g.config.oreSettings={...settings,enabled:false};const disabled=encode();
  const oldManager=window.zoneManager,makeURL=URL.createObjectURL;let captured;
  const state=blocks=>({config:{...g.config,oreSettings:{...settings,blocks}}});
  window.zoneManager={activeIdx:0,saveCurrent(){},zones:[{state:state(['Diamond Ore']),offsetX:-16,offsetZ:0},{state:state(['Moonstone Ore']),offsetX:0,offsetZ:0}]};
  g.generateGrid=()=>{};
  try {
   URL.createObjectURL=blob=>{captured=blob;return makeURL(blob);};
   await UIManager.prototype._exportAllZones.call({generator:g},{},(a,b)=>a||b,null,null,null,null,null);
  } finally {URL.createObjectURL=makeURL;window.zoneManager=oldManager;}
  if(!captured)throw Error('missing multi-zone export');
  const zones=[{bytes:Array.from(new Uint8Array(await captured.arrayBuffer())),ox:-32,oy:0,oz:0}];
  return {settings,baseline,ores,repeat,none,disabled,zones};
 });
 assert.deepEqual(result.settings,{enabled:true,blocks:['Diamond Ore','Moonstone Ore'],abundance:100});
 assert.deepEqual(result.ores,result.repeat,'same seed/settings are byte-identical');
 assert.deepEqual(result.baseline,result.disabled,'disabled has no effect');assert.deepEqual(result.baseline,result.none,'empty selection has no effect');
 function blocks(parts){const all=new Map();for(const p of parts){const raw=C.parseBloxdschem(p.bytes);assert.ok(Math.ceil(raw.size.x/32)*Math.ceil(raw.size.y/32)*Math.ceil(raw.size.z/32)<=200);for(const [k,id]of raw.blocks){const c=k.split(',').map(Number),key=[c[0]+p.ox,c[1]+p.oy,c[2]+p.oz].join(',');assert.ok(!all.has(key));all.set(key,id);}}return all;}
 const before=blocks(result.baseline),after=blocks(result.ores);assert.equal(before.size,after.size);let changed=0;const used=new Set();
 for(const [key,id]of after){assert.ok(before.has(key));if(id!==before.get(key)){changed++;used.add(id);assert.equal(before.get(key),28);assert.ok(Number(key.split(',')[1])<=34);assert.ok(id===45||id===465);}}
 assert.ok(changed>100);assert.deepEqual([...used].sort((a,b)=>a-b),[45,465]);
 const zones=blocks(result.zones);assert.equal(zones.size,before.size*2);let zoneOres=0;
 for(const [key,id]of zones){const [x,y,z]=key.split(',').map(Number);assert.ok(x>=-16&&x<16);if(id===45||id===465){assert.equal(id,x<0?45:465);zoneOres++;}else assert.equal(id,before.get([x<0?x+16:x,y,z].join(',')));}
 assert.ok(zoneOres>100);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS Terrain ore controls, selected-only underground export, surface/water preservation and determinism');
 return {choices:7,selectedIds:[45,465],changedBlocks:changed,surfaceAndWaterPreserved:true,deterministic:true,multiZoneSelections:true};
}
