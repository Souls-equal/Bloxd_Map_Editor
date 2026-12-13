// Test-only source hooks: no production entry point imports this module.
export const hooks={
 'schem_placer.js':`window.__globalTool={load:loadFiles,parse:parseSchemAsync,remove:removeInstance,get state(){return state}};`,
 'schem_chunk.js':`window.__globalTool={load:loadFile,parse:BloxdSchemConverter.parseBloxdschemChunks,get scene(){return scene},get pending(){return !!buildJob},get current(){return current},rebuild:renderAll,clear:clearPreview};`,
 'schem_splitter.js':`window.__globalTool={load:handleImport,parse:parseSchem,get scene(){return scene},get pending(){return !!_previewJob},get current(){return currentSchem},get voxels(){return currentVoxels},get units(){return currentUnits},detect:handleDetect,highlight:selectUnit,rebuild(){renderPreview(currentVoxels,currentUnits,highlightedUnit)}};`,
 'schem_converter.js':`window.__globalTool={load:convertFile,parse(buf,name){return BloxdSchemConverter.convertBytes(new Uint8Array(buf),name)},get scene(){return scene},get pending(){return !!buildJob},get current(){return currentPreviewResult},get results(){return RESULTS},clear:clearPreview,rebuild(){showPreview(currentPreviewResult)}};`,
};
const timed={
 'schem_chunk.js':"buildChunk=window.__globalTrace(buildChunk,'chunkGeometry');",
 'schem_converter.js':"processBuildJob=window.__globalTrace(processBuildJob,'previewGeometry');",
 'schem_splitter.js':"parseSchem=window.__globalTrace(parseSchem,'parse');flattenVoxels=window.__globalTrace(flattenVoxels,'flatten');_processPreviewQueue=window.__globalTrace(_processPreviewQueue,'previewGeometry');",
};
export function instrument(file,source){
 if(file==='terrain_editor_babylon.min.js')return source+`;\nwindow.__ProfileEngine=class extends BABYLON.Engine{constructor(...a){const start=performance.now();super(...a);window.__globalMetrics.engineInit.push({at:start,ms:performance.now()-start});}};\n(function(){const proto=BABYLON.VertexData.prototype,apply=proto.applyToMesh;proto.applyToMesh=function(...args){const m=window.__globalMetrics;let bytes=0;for(const k of ['positions','normals','colors','indices']){const d=this[k];bytes+=d?.byteLength??((d?.length||0)*4);}m.uploadCalls++;m.uploadBytes+=bytes;return apply.apply(this,args);};})();`;
 let code=source.replaceAll('new BABYLON.Engine(', 'new window.__ProfileEngine(');
 if(hooks[file]){const pos=code.lastIndexOf('})();');if(pos<0)throw Error('Missing IIFE '+file);code=code.slice(0,pos)+(timed[file]||'')+hooks[file]+'\n'+code.slice(pos);}
 return code;
}
export function initMetrics(){
 localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.lang','en');localStorage.setItem('bloxdTools.lastView','home');
 window.__globalMetrics={engineInit:[],uploadCalls:0,uploadBytes:0,longTasks:[],workersCreated:0,workersTerminated:0,stages:{}};
 window.__globalTrace=(fn,key)=>function(...args){const start=performance.now();try{return fn.apply(this,args);}finally{const m=__globalMetrics.stages[key]??={calls:0,cpuMs:0};m.calls++;m.cpuMs+=performance.now()-start;}};
 const NativeWorker=window.Worker;if(NativeWorker)window.Worker=class extends NativeWorker{constructor(...a){super(...a);__globalMetrics.workersCreated++;}terminate(){__globalMetrics.workersTerminated++;return super.terminate();}};
 try{new PerformanceObserver(list=>{for(const e of list.getEntries())__globalMetrics.longTasks.push(e.duration);}).observe({entryTypes:['longtask']});}catch{}
}
