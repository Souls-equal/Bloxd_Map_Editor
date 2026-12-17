import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {instrument,initMetrics} from '../benchmarks/global-instrument.mjs';
export async function globalPreviewRegressions(env){
 for(const tool of ['splitter','converter']){
  const page=await env.browser.newPage({viewport:{width:1000,height:750},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(initMetrics);
  await page.route('**/*.js*',async route=>{const file=new URL(route.request().url()).pathname.split('/Bloxd_Map_Editor/')[1];if(file&&!file.includes('/'))return route.fulfill({contentType:'text/javascript',body:instrument(file,await fs.readFile(file,'utf8'))});return route.continue();});
  await page.goto(env.base+`schem_${tool}.html`);await page.waitForFunction(()=>!!window.__globalTool?.scene);
  for(const file of ['benchmarks/fixtures.js','benchmarks/profile-tools.js','benchmarks/global-page.js',...(tool==='splitter'?['schem_converter-core.js']:[])])await page.addScriptTag({url:env.base+file});
  const result=await page.evaluate(async tool=>{
   const A=__globalTool,G=GlobalProfile,s=A.scene;s.getEngine().setSize(256,192);
   const data=await G.fixture('solid10k');
   if(tool==='splitter'){for(const a of data.chunks.values())for(let i=0;i<a.length;i++)if(a[i])a[i]=4;data.bytes=BloxdChunkPolicy.encodeSchem('grass',data.chunks,...data.dimensions);}
   const file=new File([tool==='splitter'?data.bytes:G.legacyNBT(data)],'regression.'+(tool==='splitter'?'bloxdschem':'schematic'));
   const materials=[],geometry=[];for(let i=0;i<5;i++){
    if(tool==='splitter')await A.load([file]);else await A.load(file);
    await G.displayed(tool);materials.push(s.materials.length);geometry.push(s.geometries.length);
   }
   const preview=s.meshes.find(m=>m.name===(tool==='splitter'?'blk':'preview'));
   if(!preview?.getVerticesData('uv6')?.some((v,i)=>i%2===0&&v>0)||!preview.material.pluginManager.getPlugin('BloxdAtlas'))throw Error('Missing real preview textures '+tool);
   if(tool==='splitter'){
    const expected=(10000-18*18*23)*36,mesh=s.meshes.find(m=>m.name==='blk');if(mesh.getTotalIndices()!==expected)throw Error('Cube surface parity');
    if(mesh.getVerticesData('position').buffer.byteLength!==(expected/36)*72*4)throw Error('Enclosed staging tail retained');
    await A.detect();await G.displayed(tool);if(!A.units?.length)throw Error('Detect/split lost units');A.highlight(0);s.render();A.highlight(0);s.render();
    // Replacing a pending preview must not retain the old material/geometry.
    await A.load([file]);await A.load([file]);await G.displayed(tool);
   }
   return {materials,geometry,after:s.materials.length};
  },tool);
  assert.ok(result.materials.every(n=>n===result.materials[0]),`${tool} material ownership is stable`);
  assert.ok(result.geometry[0]>0,`${tool} imported real preview geometry`);
  assert.ok(result.geometry.every(n=>n===result.geometry[0]),`${tool} geometry ownership is stable`);
  assert.deepEqual(errors,[]);console.log('PASS global preview lifecycle/render',tool);await page.close();
 }
 return {splitterPreviewParityProgressAndDetection:true,converterMaterialLifecycle:true};
}
