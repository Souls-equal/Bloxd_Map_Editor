/* Optional global-suite adapter. Uses the existing fixtures/profile helpers. */
(function(global){
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(v,m)=>{if(!v)throw Error(m);};
 async function until(test,ms=60000){const start=performance.now();while(!test()){if(performance.now()-start>ms)throw Error('Global benchmark timeout');await sleep(10);}}
 function scene(){return global.appScene||global.map3dInstance?.scene||global.__globalTool?.scene||global.SchemPlacerBabylon?.getScene();}
 function counters(){return structuredClone(__globalMetrics);}
 function delta(a,b){return {uploadCalls:b.uploadCalls-a.uploadCalls,uploadBytes:b.uploadBytes-a.uploadBytes,stages:Object.fromEntries(Object.entries(b.stages).map(([k,v])=>[k,{calls:v.calls-(a.stages[k]?.calls||0),cpuMs:v.cpuMs-(a.stages[k]?.cpuMs||0)}]))};}
 async function idle(tool){if(tool==='schem')await until(()=>!SchemPlacerBabylon.getMeshDiagnostics().queuedChunks);else if(tool==='terrain')await until(()=>!map3dInstance._chunkBuildQueue.length);else await until(()=>!__globalTool.pending);}
 function memory(tool){let chunks=tool==='schem'?SchemPlacerBabylon.state.instances[0]?.schem.blocks:tool==='chunk'?Object.values(__globalTool.current?.chunks||{}):null;if(Array.isArray(chunks))chunks=new Map(chunks.map((v,i)=>[i,v]));return {...VoxelProfile.memory(scene(),chunks,global.appSelectionManager?.assetManager),domNodes:document.getElementsByTagName('*').length,workersCreated:__globalMetrics.workersCreated,workersTerminated:__globalMetrics.workersTerminated};}
 async function fixture(name){
   let data;
   if(name==='house001'){
     const bytes=new Uint8Array(await(await fetch('schems/house001.bloxdschem')).arrayBuffer()),p=BloxdSchemConverter.parseBloxdschemChunks(bytes);
     data={chunks:new Map(Object.entries(p.chunks)),dimensions:[p.size.x,p.size.y,p.size.z],storedVoxels:0};for(const a of data.chunks.values())for(const id of a)if(id)data.storedVoxels++;return {...data,bytes};
   }
   data=name.startsWith('solid')?BenchmarkFixtures.fixture({'solid10k':0,'solid100k':1,'solid1m':2}[name]):BenchmarkFixtures.advanced(name);
   if(data.min){const min=data.min;data.chunks=new Map([...data.chunks].map(([k,a])=>[k.split(',').map((n,d)=>Number(n)-min[d]/32).join(','),a]));}
   data.bytes=BloxdSchemConverter.singleOutput(Object.fromEntries(data.chunks),...data.dimensions,name).bytes;return data;
 }
 function legacyNBT(data){
   const enc=new TextEncoder(),out=[];const push=v=>out.push(v),short=n=>Uint8Array.of((n>>8)&255,n&255),integer=n=>Uint8Array.of(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255),str=s=>{const b=enc.encode(s);push(short(b.length));push(b);},tag=(type,name)=>{push(Uint8Array.of(type));str(name);};
   tag(10,'Schematic');const [w,h,l]=data.dimensions;for(const [key,n]of [['Width',w],['Height',h],['Length',l]]){tag(2,key);push(short(n));}
   const blocks=new Uint8Array(w*h*l);for(const[k,a]of data.chunks){const p=k.split(',').map(n=>Number(n)*32);for(let i=0;i<a.length;i++)if(a[i]){const x=p[0]+(i>>10),y=p[1]+((i>>5)&31),z=p[2]+(i&31);if(x<w&&y<h&&z<l)blocks[(y*l+z)*w+x]=1;}}
   for(const [key,a]of [['Blocks',blocks],['Data',new Uint8Array(blocks.length)]]){tag(7,key);push(integer(a.length));push(a);}push(Uint8Array.of(0));
   const bytes=new Uint8Array(out.reduce((n,a)=>n+a.length,0));let at=0;for(const a of out){bytes.set(a,at);at+=a.length;}return bytes;
 }
 async function frames(s,count=24,overview=false){
   const engine=s.getEngine(),camera=s.activeCamera,loops=engine._activeRenderLoops.slice();engine.stopRenderLoop();
   const samples=[],cpu=[],draws=[],indices=[];let previous;
   const original={position:camera.position.clone(),target:camera.getTarget?.().clone(),radius:camera.radius,alpha:camera.alpha,beta:camera.beta};
   try{
     await s.whenReadyAsync();s.render();
     for(let i=0;i<count;i++)await new Promise(resolve=>requestAnimationFrame(()=>{
       const start=performance.now();if(previous!==undefined)samples.push(start-previous);previous=start;
       if(Number.isFinite(camera.radius)){camera.alpha+=.015;camera.radius*=i%2?1.005:.995;}else{camera.position.x+=i%2?1:-1;camera.rotation.y+=.003;}
       engine._drawCalls.fetchNewFrame();s.render();cpu.push(performance.now()-start);draws.push(engine._drawCalls.current);indices.push(s.getActiveIndices());resolve();
     }));
   }finally{camera.position.copyFrom(original.position);if(Number.isFinite(original.radius)){camera.radius=original.radius;camera.alpha=original.alpha;camera.beta=original.beta;}else if(original.target)camera.setTarget(original.target);for(const loop of loops)engine.runRenderLoop(loop);}
   const sorted=samples.slice().sort((a,b)=>a-b),pct=n=>sorted[Math.ceil(sorted.length*n)-1],mean=samples.reduce((a,b)=>a+b,0)/samples.length;
   return {count:samples.length,meanMs:mean,medianMs:pct(.5),p90Ms:pct(.9),p95Ms:pct(.95),p99Ms:pct(.99),maxMs:Math.max(...samples),over50ms:samples.filter(n=>n>50).length,over100ms:samples.filter(n=>n>100).length,observedFPS:1000/mean,meanRenderSubmitMs:cpu.reduce((a,b)=>a+b,0)/cpu.length,drawCalls:[Math.min(...draws),Math.max(...draws)],activeIndices:[Math.min(...indices),Math.max(...indices)],samples};
 }
 async function displayed(tool){await idle(tool);const s=scene();await s.whenReadyAsync();await new Promise(resolve=>requestAnimationFrame(()=>{s.render();resolve();}));}
 async function sample(tool,action){const before=counters(),start=performance.now();let ready;
   const result=await VoxelProfile.sample(async()=>{await action();await idle(tool);ready=performance.now()-start;});await displayed(tool);
   return {...result,geometryReadyMs:ready,visualSubmitMs:performance.now()-start,...delta(before,counters())};
 }
 global.GlobalProfile={scene,memory,frames,fixture,legacyNBT,idle,displayed,until};
 global.runGlobalLoad=async function(tool,name,cycles=4){
   const data=await fixture(name),s=scene();s.getEngine().setSize(384,256);const bytes=tool==='converter'?legacyNBT(data):data.bytes;
   let parsed;const parse=await VoxelProfile.sample(async()=>{parsed=await __globalTool.parse(bytes.buffer,name);});parsed=null;
   const file=new File([bytes],name+(tool==='converter'?'.schematic':'.bloxdschem'));
   async function load(){if(tool==='schem'){for(const inst of [...SchemPlacerBabylon.state.instances])__globalTool.remove(inst);await __globalTool.load([file]);}else if(tool==='splitter')await __globalTool.load([file]);else await __globalTool.load(file);}
   if(tool==='schem')SchemPlacerBabylon.setMeshProfiling(true);
   const initial=await sample(tool,load);if(tool==='schem')initial.worker=SchemPlacerBabylon.getMeshDiagnostics();
   const stable=memory(tool),movement=await frames(s,12),operations=[];
   if(tool==='chunk')for(let i=0;i<3;i++)operations.push(await sample(tool,()=>{document.getElementById('btn-deselect-all').click();document.getElementById('btn-select-all').click();}));
   if(tool==='splitter'){const detect=await sample(tool,()=>__globalTool.detect());operations.push({detect});if(__globalTool.units?.length)operations.push({selection:await sample(tool,()=>__globalTool.highlight(0))});}
   if(tool==='schem'){const inst=SchemPlacerBabylon.state.instances[0];for(let i=0;i<6;i++)operations.push(await sample(tool,()=>{const dirty=BloxdVoxel.setVoxel(inst.schem.blocks,1,1,1,i%2?0:2);SchemPlacerBabylon.updateInstanceChunks(inst,dirty);}));}
   const lifecycle=[];for(let i=0;i<cycles;i++){const op=await sample(tool,load);lifecycle.push({op,memory:memory(tool)});}
   return {tool,name,storedVoxels:data.storedVoxels,dimensions:data.dimensions,fileBytes:bytes.length,parse,initial,movement,stable,operations,lifecycle,after:memory(tool),previewLimited:tool==='converter'?document.getElementById('preview-note')?.textContent:null};
 };
 global.runTerrainProfile=async function(){
   const m=map3dInstance,g=generatorInstance;document.getElementById('btn-view-3d')?.click();m.engine.setSize(384,256);const results=[];
   for(const resolution of [256]){
     Object.assign(g.config,{worldSizeX:resolution,worldSizeZ:resolution,gridResolution:resolution,flatTerrain:true,seed:1371602926});
     const processing=await VoxelProfile.sample(()=>g.generateGrid());const initial=await sample('terrain',()=>m.updateTerrain());const stable=memory('terrain'),movement=await frames(m.scene,12),edits=[];
     for(let i=0;i<8;i++)edits.push(await sample('terrain',()=>{g.applyBrush(8+i,8,'raise',1,1,'plain');m.updateTerrainRegion(6+i,10+i,6,10);}));
     const lifecycle=[];for(let i=0;i<2;i++){await sample('terrain',()=>m.updateTerrain());lifecycle.push(memory('terrain'));}
     results.push({resolution,actualGrid:[g.grid.length,g.grid[0].length],processing,initial,movement,edits,stable,lifecycle,chunkBuilds:m._dbg.chunkBuilds});
   }return results;
 };
 global.runAssetStress=async function(name,counts=[1,12,48,100,250,500,1000]){
   const s=appScene,M=appSelectionManager.assetManager,S=appSelectionManager;s.getEngine().setSize(384,256);
   // Bounded local-world view for the complete 1,000-instance capacity run.
   // Broad/default far-plane saturation is preserved in the earlier artifact.
   s.activeCamera.maxZ=350;
   const data=await fixture(name);let blocks=[];for(const[k,a]of data.chunks){const p=k.split(',').map(n=>Number(n)*32);for(let i=0;i<a.length;i++)if(a[i])blocks.push({x:p[0]+(i>>10),y:p[1]+((i>>5)&31),z:p[2]+(i&31),id:a[i]});}
   if(name==='solid10k')blocks=[{x:0,y:0,z:0,id:1},{x:1,y:0,z:0,id:2}];
   M.registerTemplate('stress',null,{blocks});let created=0;const results=[];
   for(const count of counts){const creation=await VoxelProfile.sample(()=>{while(created<count){const i=created++;M.addInstance('stress',new BABYLON.Vector3((i%32)*80,0,Math.floor(i/32)*80),i*90);}});await sleep(30);const mem=memory('asset');
     const first=M.instances[0];const operations={};operations.select=await VoxelProfile.sample(()=>{S.selectInstance(first,true);S.deselect();});operations.warmSelect=await VoxelProfile.sample(()=>{S.selectInstance(first,true);S.deselect();});
     operations.transforms=await VoxelProfile.sample(()=>{for(const [i,item]of M.instances.slice(0,48).entries()){item.setPosition(item.position.x,1,0);item.setRotation(i*90+90);item.mesh.scaling.set(1.1,1,1.1);}M._notifyChanged();});
     // Settle every edited/new transform, as a display frame would. Picking
     // before this would benchmark stale identity matrices at the origin.
     for(const item of M.instances)item.mesh.computeWorldMatrix(true);
     const target=first.mesh;target.computeWorldMatrix(true);const center=target.getBoundingInfo().boundingBox.centerWorld;
     operations.picking=await VoxelProfile.sample(()=>{for(let i=0;i<5;i++)s.pickWithRay(new BABYLON.Ray(center.add(new BABYLON.Vector3(0,1000,0)),new BABYLON.Vector3(0,-1,0),2000),m=>S._isRealAssetMesh(m));});
     s.activeCamera.position.set(0,80,-140);s.activeCamera.setTarget(new BABYLON.Vector3(40,0,40));const movement=await frames(s,12);
     let overview;if(name==='solid10k'||count<=12){const far=s.activeCamera.maxZ;s.activeCamera.maxZ=50000;s.activeCamera.position.set(1300,2500,-900);s.activeCamera.setTarget(new BABYLON.Vector3(1000,0,1000));overview=await frames(s,8);s.activeCamera.maxZ=far;}else overview={skipped:'Complex all-visible rasterization capped at 12 instances on software GPU; dispersed/culling test still runs.'};
     results.push({count,creation,operations,movement,overview,memory:mem});
     await global.__globalCheckpoint?.({name,count,result:results.at(-1)});
   }
   S.deselect();const deletion=await VoxelProfile.sample(()=>{for(const i of [...M.instances])M.removeInstance(i.id);});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const afterRemoval=memory('asset'),cycles=[];
   for(let k=0;k<12;k++){for(let i=0;i<100;i++)M.addInstance('stress');for(const i of [...M.instances])M.removeInstance(i.id);await sleep(10);cycles.push(memory('asset'));}
   return {name,localViewFarPlane:350,storedVoxels:blocks.length,results,deletion,afterRemoval,cycles};
 };
})(globalThis);
