import fs from 'node:fs/promises';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {environment} from '../tools/browser-env.mjs';
import {instrument,initMetrics} from './global-instrument.mjs';
const label=process.env.BENCH_LABEL||'global-before';if(!/^[a-z0-9-]+$/.test(label))throw Error('Invalid BENCH_LABEL');
const revision=process.env.BENCH_REV||null;
if(revision&&!/^[0-9a-f]{7,40}$/.test(revision))throw Error('BENCH_REV must be a commit hash');
const parts=(process.env.GLOBAL_PARTS||'startup,loads,terrain,assets,lifecycle').split(',');
const env=await environment(),report={label,baseline:'f79f223',head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),browser:env.browser.version(),conditions:env.conditions,cpu:os.cpus()[0].model,logicalCPUs:os.cpus().length,platform:os.platform(),date:new Date().toISOString(),cases:[]};
const files=['index.html','schem_placer.html','asset_placer.html','terrain_editor.html','schem_splitter.html','schem_converter.html','schem_chunk.html','shell.js','asset_placer-core.js','asset_placer-ui.js','schem_placer.js','schem_splitter.js','schem_converter.js','schem_chunk.js','terrain_editor.js','generated/voxel.js','generated/voxel-worker.js','benchmarks/global-page.js','benchmarks/global-instrument.mjs','benchmarks/profile-tools.js'];
const overrides=new Map();if(revision)for(const f of files.filter(f=>!f.startsWith('benchmarks/')))overrides.set(f,execFileSync('git',['show',`${revision}:${f}`]));
report.productionRevision=revision;
const hash=createHash('sha256');report.sourceFiles={};for(const f of files){const data=overrides.get(f)||await fs.readFile(f);report.sourceFiles[f]=createHash('sha256').update(data).digest('hex');hash.update(data);}report.sourceSHA256=hash.digest('hex');
const ready={index:()=>!!window.BloxdToolsHub,schem:()=>!!window.SchemPlacerBabylon?.state,asset:()=>!!window.appSelectionManager&&!!window.appLibraryUI,terrain:()=>!!window.map3dInstance,splitter:()=>!!window.__globalTool?.scene,converter:()=>!!window.__globalTool?.scene,chunk:()=>!!window.__globalTool?.scene};
const pages={index:'index.html',schem:'schem_placer.html',asset:'asset_placer.html',terrain:'terrain_editor.html',splitter:'schem_splitter.html',converter:'schem_converter.html',chunk:'schem_chunk.html'};
if(process.env.GLOBAL_RESUME){
 const old=JSON.parse(await fs.readFile(`benchmarks/results/${label}.json`,'utf8'));
 if(old.sourceSHA256!==report.sourceSHA256||old.productionRevision!==report.productionRevision)throw Error('Cannot resume a different source/protocol baseline');
 report.cases=old.cases;report.assetProgress=old.assetProgress||[];report.resumedFrom=old.date;
}
async function save(){await fs.writeFile(`benchmarks/results/${label}.json`,JSON.stringify(report,null,2)+'\n');}
async function open(tool){
 const p=await env.browser.newPage({viewport:{width:1000,height:750},serviceWorkers:'block'});p.setDefaultTimeout(90000);const errors=[];p.on('pageerror',e=>errors.push(e.message));p.__errors=errors;
 await p.addInitScript(initMetrics);
 await p.route('**/*',async route=>{const u=route.request().url();if(!u.startsWith(env.base)&&!u.startsWith('blob:')&&!u.startsWith('data:'))return route.abort();const file=new URL(u).pathname.split('/Bloxd_Map_Editor/')[1];if(file?.endsWith('.js')&&!file.includes('/')&&file!=='block_colors.js'){const data=overrides.has(file)?overrides.get(file).toString():await fs.readFile(file,'utf8');return route.fulfill({contentType:'text/javascript',body:instrument(file,data)});}return route.continue();});
 const start=performance.now();await p.goto(env.base+pages[tool]);await p.waitForFunction(ready[tool]);p.__readyMs=performance.now()-start;p.__navStarted=start;
 return p;
}
async function helpers(p){for(const f of ['benchmarks/fixtures.js','benchmarks/profile-tools.js','generated/voxel.js','schem_converter-core.js','benchmarks/global-page.js'])if(f!=='schem_converter-core.js'||!await p.evaluate(()=>!!window.BloxdSchemConverter))await p.addScriptTag({url:env.base+f});}
async function run(kind,name,fn){if(report.cases.some(c=>c.kind===kind&&c.name===name&&!c.error))return;let p,timer;const start=performance.now();try{const value=await Promise.race([fn(q=>p=q),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Case exceeded 180-second safety budget')),180000);})]);if(p?.__errors.length)throw Error(p.__errors.join('; '));report.cases.push({kind,name,elapsedMs:performance.now()-start,...value});console.log('PASS',kind,name,Math.round(performance.now()-start)+'ms');}catch(e){report.cases.push({kind,name,error:String(e),pageErrors:p?.__errors||[]});console.error('FAIL',kind,name,String(e));process.exitCode=1;}finally{clearTimeout(timer);if(p)await p.close();await save();}}
try{
 if(parts.includes('startup'))for(const tool of (process.env.GLOBAL_STARTUP_TOOLS||Object.keys(pages).join(',')).split(','))await run('startup',tool,async own=>{
   const p=await open(tool);own(p);let libraryReadyProxyMs=null;if(tool==='asset'){await p.evaluate(()=>window.appSchematicLoadDone);libraryReadyProxyMs=performance.now()-p.__navStarted;}
   const data=await p.evaluate(()=>({navigation:performance.getEntriesByType('navigation')[0].toJSON(),resources:performance.getEntriesByType('resource').filter(e=>/\.js(?:\?|$)/.test(e.name)).map(e=>({file:new URL(e.name).pathname.split('/').at(-1),encodedBytes:e.encodedBodySize,decodedBytes:e.decodedBodySize,durationMs:e.duration})),metrics:__globalMetrics,heapEstimateBytes:performance.memory?.usedJSHeapSize??null,domNodes:document.getElementsByTagName('*').length,libraryEntries:window.appSelectionManager?.assetManager.getTemplateNames().length??null}));
   if(tool!=='index'){await helpers(p);data.memory=await p.evaluate(()=>GlobalProfile.memory());data.capabilities=await p.evaluate(()=>{const e=GlobalProfile.scene().getEngine(),g=e._gl,x=g.getExtension('WEBGL_debug_renderer_info');return{webgl:e.webGLVersion,renderer:x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER)};});await p.evaluate(()=>{const s=GlobalProfile.scene();s.getEngine().setSize(384,256);});data.idleFrames=await p.evaluate(async()=>{const s=GlobalProfile.scene();let n=0;const o=s.onAfterRenderObservable.add(()=>n++);await new Promise(r=>setTimeout(r,500));s.onAfterRenderObservable.remove(o);return n;});}
   return {...data,controlsReadyProxyMs:p.__readyMs,libraryReadyProxyMs};
 });
 if(parts.includes('loads'))for(const tool of ['schem','chunk','converter','splitter'])for(const name of (process.env.GLOBAL_SCENARIOS||'house001,solid10k,solid100k,random-fragments,isolated-world,rooms,partial-world,solid1m').split(',')){
   if(tool==='splitter'&&name==='solid1m'){if(!report.cases.some(c=>c.kind==='load'&&c.name===tool+'/'+name))report.cases.push({kind:'load',name:tool+'/'+name,skipped:'Baseline allocates ~1.2 GB of preview staging buffers plus string voxel map. Safe cap: 100k dense voxels in software-browser run.'});continue;}
   await run('load',tool+'/'+name,async own=>{const p=await open(tool);own(p);await helpers(p);return {result:await p.evaluate(({tool,name})=>runGlobalLoad(tool,name,3),{tool,name})};});
 }
 if(parts.includes('terrain'))await run('terrain','grid-and-brush',async own=>{const p=await open('terrain');own(p);await helpers(p);return {result:await p.evaluate(()=>runTerrainProfile())};});
 if(parts.includes('assets'))for(const name of (process.env.GLOBAL_ASSETS||'solid10k,random-fragments').split(','))await run('assetStress',name,async own=>{const p=await open('asset');own(p);await helpers(p);await p.exposeFunction('__globalCheckpoint',async data=>{report.assetProgress??=[];report.assetProgress.push(data);await save();console.log('checkpoint asset',data.name,data.count);});return {result:await p.evaluate(name=>runAssetStress(name),name)};});
 if(parts.includes('lifecycle'))await run('lifecycle','tool-switch-and-contexts',async own=>{
   const p=await open('index');own(p);const cdp=await p.context().newCDPSession(p);const samples=[];let workers=0,closedWorkers=0;p.on('worker',w=>{workers++;w.on('close',()=>closedWorkers++);});
   for(let round=0;round<3;round++){
     for(const tool of ['schem','asset','terrain','splitter','converter','chunk']){await p.evaluate(tool=>BloxdToolsHub.activateView(tool),tool);const frame=p.frame({url:env.base+pages[tool]})||await p.waitForEvent('framenavigated',f=>f.url()===env.base+pages[tool]);await frame.waitForFunction(ready[tool]);}
     await p.evaluate(()=>BloxdToolsHub.goHome());await cdp.send('HeapProfiler.collectGarbage');samples.push({round,dom:await cdp.send('Memory.getDOMCounters'),heap:await cdp.send('Runtime.getHeapUsage'),workers,closedWorkers,frames:p.frames().length});
   }
   for(let round=0;round<3;round++){await p.goto(env.base+'index.html?home');await p.waitForFunction(ready.index);await cdp.send('HeapProfiler.collectGarbage');samples.push({recreate:round,dom:await cdp.send('Memory.getDOMCounters'),heap:await cdp.send('Runtime.getHeapUsage'),workers,closedWorkers,frames:p.frames().length});}
   return {samples};
 });
}finally{await save();await env.close();}
