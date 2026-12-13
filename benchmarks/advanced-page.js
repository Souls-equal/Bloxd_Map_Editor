/* Loaded only by the optional advanced harness, never by application entry points. */
(function(global){
  const pause=()=>new Promise(r=>setTimeout(r,10));
  async function idle(){const start=performance.now();while(SchemPlacerBabylon.getMeshDiagnostics().queuedChunks){if(performance.now()-start>90000)throw Error('Meshing timeout');await pause();}}
  function normalized(data){
    const min=data.min||[0,0,0],chunks=new Map();
    for(const [key,arr]of data.chunks){const p=key.split(',').map(Number);chunks.set(p.map((n,d)=>n-min[d]/32).join(','),arr);}
    return chunks;
  }
  function fixture(name,scale){
    if(name==='house001')return null;
    return BenchmarkFixtures.advanced(name,scale);
  }
  function bounds(inst){const b=inst.schem.aabb;return{center:[(b.minX+b.maxX)/2,(b.minY+b.maxY)/2,(b.minZ+b.maxZ)/2],radius:Math.max(inst.size.x,inst.size.y,inst.size.z)*1.2};}
  async function camera(scene,camera,b){
    const engine=scene.getEngine(),loops=engine._activeRenderLoops.slice();engine.stopRenderLoop();
    try{return await VoxelProfile.frames(scene,camera,b,12);}finally{for(const loop of loops)engine.runRenderLoop(loop);}
  }
  function summarize(stats){
    const sums={workerJobs:0,fallbackJobs:0,haloMs:0,computeMs:0,roundTripMs:0,communicationAndSchedulingMs:0,inputBytes:0,outputBytes:0,maxOutputBytes:0,maxInputBytes:0,workerWorkspaceBytes:null};
    for(const s of stats.worker){sums[s.worker?'workerJobs':'fallbackJobs']++;for(const k of ['haloMs','computeMs','roundTripMs','inputBytes','outputBytes'])sums[k]+=s[k];sums.communicationAndSchedulingMs+=Math.max(0,s.roundTripMs-s.computeMs);sums.maxOutputBytes=Math.max(sums.maxOutputBytes,s.outputBytes);sums.maxInputBytes=Math.max(sums.maxInputBytes,s.inputBytes);}
    // Workspace heap is not instrumented; null is unknown, never measured zero.
    return {...stats,worker:sums};
  }
  global.runAdvancedPlacer=async function(name,scale=1){
    const A=SchemPlacerBabylon;A.getEngine().setSize(384,256);
    const data=fixture(name,scale);let bytes;
    const preparation=await VoxelProfile.sample(async()=>{
      bytes=data?BloxdSchemConverter.singleOutput(Object.fromEntries(normalized(data)),...data.dimensions,'profile_'+name).bytes:new Uint8Array(await(await fetch('schems/house001.bloxdschem')).arrayBuffer());
    });
    A.setMeshProfiling(true);
    const initial=await VoxelProfile.sample(async()=>{
      const dt=new DataTransfer();dt.items.add(new File([bytes],name+'.bloxdschem'));const input=document.getElementById('file-input');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      while(!A.state.instances.length)await pause();await idle();
    });
    initial.render=summarize(A.getMeshDiagnostics());
    const inst=A.state.instances[0],scene=A.getScene(),chunks=inst.schem.blocks;
    const storedVoxels=inst.schem.totalBlocks,loadedChunks=chunks.size;
    const stable=VoxelProfile.memory(scene,chunks);
    const movement=await camera(scene,A.getCamera(),bounds(inst));
    const operations={};
    async function op(label,action){
      A.setMeshProfiling(true);const start=performance.now();let geometryReadyMs;
      const sample=await VoxelProfile.sample(async()=>{action();await idle();geometryReadyMs=performance.now()-start;});
      sample.geometryReadyMs=geometryReadyMs;
      // CPU-observable submission, NOT GPU completion or physical display latency.
      await new Promise(resolve=>requestAnimationFrame(()=>{scene.render();resolve();}));
      sample.visualSubmitMs=performance.now()-start;
      sample.render=summarize(A.getMeshDiagnostics());(operations[label]??=[]).push(sample);return sample;
    }
    function update(keys){if(A.updateInstanceChunks)A.updateInstanceChunks(inst,keys);else A.rebuildInstanceMesh(inst);}
    function edit(x,y,z,id){const dirty=BloxdVoxel.setVoxel(inst.schem.blocks,x,y,z,id);if(dirty.length)update(dirty);}
    for(let repeat=0;repeat<3;repeat++){
      await op('selection',()=>document.querySelector('.schem-item .schem-info').click());
      await op('placement',()=>edit(1,1,1,2));
      await op('removal',()=>edit(1,1,1,0));
      await op('boundaryPlacement',()=>edit(31,1,1,2));
      await op('burstBoundary',()=>{for(let i=0;i<8;i++)edit(31,1,1,i%2?2:3);});
    }
    // Exercise existing UI cut/extract, including its real normalization/data path.
    await op('uiCut',()=>{
      A.state.cutBoxData={inst,x0:31,x1:31,y0:1,y1:1,z0:1,z1:1};
      document.getElementById('btn-cut-extract').click();
    });
    const streamKey='1,0,0',saved=inst.schem.blocks.get(streamKey);
    await op('chunkUnload',()=>{inst.schem.blocks.delete(streamKey);update(['1,0,0','0,0,0','2,0,0','1,-1,0','1,1,0','1,0,-1','1,0,1']);});
    await op('chunkLoad',()=>{inst.schem.blocks.set(streamKey,saved||new Int32Array(32768).fill(1));update(['1,0,0','0,0,0','2,0,0','1,-1,0','1,1,0','1,0,-1','1,0,1']);});
    const disposal=[];
    for(let i=0;i<3;i++){await op('fullRebuild',()=>A.rebuildInstanceMesh(inst));disposal.push(VoxelProfile.memory(scene,inst.schem.blocks));}
    const after=VoxelProfile.memory(scene,inst.schem.blocks);
    const result={tool:'schem',name,scale,hash:data?.hash||null,seed:data?.seed||null,storedVoxels,loadedChunks,preparation,initial,movement,operations,memory:{stable,after,disposal},localizedAPI:!!A.updateInstanceChunks,renderSize:[A.getEngine().getRenderWidth(),A.getEngine().getRenderHeight()]};
    A.setMeshProfiling(false);return result;
  };
  global.runAdvancedAsset=async function(name,scale=1){
    appEngine.setSize(384,256);
    const manager=appSelectionManager.assetManager,scene=appScene,data=fixture(name,scale);
    let schem;
    const preparation=await VoxelProfile.sample(async()=>{
      if(!data)schem=BloxdIO.parseSchemToBlockList(await(await fetch('schems/house001.bloxdschem')).arrayBuffer());
      else {
        const blocks=[];for(const [key,arr] of normalized(data)){const p=key.split(',').map(n=>Number(n)*32);for(let i=0;i<arr.length;i++)if(arr[i])blocks.push({x:p[0]+(i>>10),y:p[1]+((i>>5)&31),z:p[2]+(i&31),id:arr[i]});}
        schem={blocks,size:{x:data.dimensions[0],y:data.dimensions[1],z:data.dimensions[2]},totalBlocks:blocks.length};
      }
    });
    const before=VoxelProfile.memory(scene,null,manager);const template='profile_'+name;manager.registerTemplate(template,null,schem);
    const instances=[];
    const initial=await VoxelProfile.sample(async()=>{instances.push(manager.addInstance(template));});
    const afterFirst=VoxelProfile.memory(scene,null,manager);
    const clones=await VoxelProfile.sample(async()=>{for(let i=1;i<12;i++)instances.push(manager.addInstance(template,new BABYLON.Vector3((i%4)*24,0,Math.floor(i/4)*24),i*90));});
    const afterClones=VoxelProfile.memory(scene,null,manager);
    const instanceScaling=[{count:1,memory:afterFirst},{count:12,memory:afterClones,creation:clones}];
    for(const count of [24,48]){
      const creation=await VoxelProfile.sample(()=>{while(instances.length<count)instances.push(manager.addInstance(template,new BABYLON.Vector3(instances.length*4,0,0),instances.length*90));});
      instanceScaling.push({count,creation,memory:VoxelProfile.memory(scene,null,manager)});
    }
    while(instances.length>12)manager.removeInstance(instances.pop().id);
    const first=instances[0],operations={selection:[],placement:[],removal:[]};
    for(let i=0;i<3;i++){
      operations.selection.push(await VoxelProfile.sample(async()=>{appSelectionManager.selectInstance(first,true);appSelectionManager.deselect();}));
      operations.placement.push(await VoxelProfile.sample(async()=>{instances.push(manager.addInstance(template,new BABYLON.Vector3(i*12,0,0)));}));
      operations.removal.push(await VoxelProfile.sample(async()=>{manager.removeInstance(instances.pop().id);}));
    }
    const highlightCached=VoxelProfile.memory(scene,null,manager);
    // Explicit no-reuse control on the same asset, not a different renderer.
    operations.uncachedSelection=[];
    for(let i=0;i<3;i++){
      first.mesh.disableEdgesRendering();
      operations.uncachedSelection.push(await VoxelProfile.sample(()=>{appSelectionManager.selectInstance(first,true);appSelectionManager.deselect();}));
    }
    operations.alternatingSelection=[];
    for(let i=0;i<3;i++)operations.alternatingSelection.push(await VoxelProfile.sample(()=>{appSelectionManager.selectInstance(instances[i%2],true);appSelectionManager.deselect();}));
    const movement=await camera(scene,scene.activeCamera,{center:[36,8,24],radius:150});
    const cycles=[];for(let i=0;i<3;i++){const item=manager.addInstance(template);manager.removeInstance(item.id);cycles.push(VoxelProfile.memory(scene,null,manager));}
    for(const item of instances)manager.removeInstance(item.id);
    const afterRemoval=VoxelProfile.memory(scene,null,manager);
    // Templates intentionally remain cached by the existing AssetManager API.
    return {tool:'asset',name,scale,hash:data?.hash||null,storedVoxels:schem.blocks.length,loadedChunks:data?.loadedChunks??null,preparation,initial,clones,instanceScaling,operations,movement,memory:{before,afterFirst,afterClones,highlightCached,cycles,afterRemoval},renderSize:[appEngine.getRenderWidth(),appEngine.getRenderHeight()]};
  };
})(globalThis);
