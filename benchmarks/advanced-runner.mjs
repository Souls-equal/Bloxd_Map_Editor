import fs from 'node:fs/promises';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {environment} from '../tools/browser-env.mjs';
const label=process.env.BENCH_LABEL||'phase2-current';
if(!/^[a-z0-9-]+$/.test(label))throw Error('BENCH_LABEL must be lowercase alphanumeric/hyphens');
const scenarios=(process.env.ADVANCED_SCENARIOS||'adjacent-materials,random-fragments,isolated-world,terrain-caves,rooms,partial-world,house001').split(',');
const tools=(process.env.ADVANCED_TOOLS||'schem,asset').split(','),scale=Number(process.env.ADVANCED_SCALE||1);
// Serve historical production files with the CURRENT identical harness. No
// checkout/reset, no duplicated benchmark, and no rewrite of existing artifacts.
const revision=process.env.BENCH_REV||null,overrides=new Map();
if(revision){
  if(!/^[0-9a-f]{7,40}$/.test(revision))throw Error('BENCH_REV must be a commit hash');
  for(const file of ['schem_placer.js','asset_placer-core.js','generated/voxel.js','generated/voxel-worker.js'])overrides.set(file,execFileSync('git',['show',`${revision}:${file}`]));
}
const fingerprint=createHash('sha256');
for(const file of ['schem_placer.js','asset_placer-core.js','generated/voxel.js','generated/voxel-worker.js','benchmarks/fixtures.js','benchmarks/advanced-page.js'])fingerprint.update(overrides.get(file)||await fs.readFile(file));
const report={date:new Date().toISOString(),label,productionRevision:revision,sourceSHA256:fingerprint.digest('hex'),node:process.version,cpu:os.cpus()[0].model,logicalCPUs:os.cpus().length,platform:`${os.platform()} ${os.arch()}`,scale,results:[]};
const env=await environment();report.browser=env.browser.version();report.conditions=env.conditions;
try {
  for(const tool of tools)for(const name of scenarios){
    const page=await env.browser.newPage({viewport:{width:1000,height:750},serviceWorkers:'block'});
    if(overrides.size)await page.route('**/*',route=>{
      const file=new URL(route.request().url()).pathname.split('/Bloxd_Map_Editor/')[1];
      return overrides.has(file)?route.fulfill({contentType:'text/javascript',body:overrides.get(file)}):route.continue();
    });page.setDefaultTimeout(120000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.lang','en');});
    const start=performance.now();
    try {
      await page.goto(env.base+(tool==='schem'?'schem_placer.html':'asset_placer.html'));
      await page.waitForFunction(tool==='schem'?()=>!!window.SchemPlacerBabylon?.state:()=>!!window.appSelectionManager);
      const navigationMs=performance.now()-start;
      for(const file of ['benchmarks/fixtures.js','benchmarks/profile-tools.js','benchmarks/advanced-page.js',...(tool==='schem'?['schem_converter-core.js']:[])])await page.addScriptTag({url:env.base+file});
      const capabilities=await page.evaluate(async()=>{
        const engine=window.appEngine||SchemPlacerBabylon.getEngine(),gl=engine._gl,ext=gl.getExtension('WEBGL_debug_renderer_info');
        let webgpuAdapter=false;try{webgpuAdapter=!!(await navigator.gpu?.requestAdapter());}catch{}
        return {userAgent:navigator.userAgent,webglVersion:engine.webGLVersion,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),webgpuAPI:!!navigator.gpu,webgpuAdapter,timerQueryAvailable:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')};
      });
      const result=await page.evaluate(async({tool,name,scale})=>await (tool==='schem'?runAdvancedPlacer:runAdvancedAsset)(name,scale),{tool,name,scale});
      if(errors.length)throw Error('Page errors: '+errors.join('; '));
      result.navigationMs=navigationMs;result.capabilities=capabilities;result.errors=errors;report.results.push(result);
      console.log(tool,name,'voxels',result.storedVoxels,'chunks',result.loadedChunks,'load ms',result.initial.totalMs.toFixed(1),'camera ms',result.movement.meanFrameMs.toFixed(1));
    }catch(error){report.results.push({tool,name,error:String(error),pageErrors:errors});console.error(tool,name,String(error));process.exitCode=1;}
    await fs.writeFile(`benchmarks/results/advanced-${label}.json`,JSON.stringify(report,null,2)+'\n');
    await page.close();
  }
} finally {await env.close();}
