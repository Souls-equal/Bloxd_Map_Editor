/* Shared browser profiling helpers, used by the advanced application harness.
 * Counts logical payloads, NEVER labels them physical VRAM or process memory. */
(function(global){
  function memory(scene,chunks,manager) {
    const voxelBuffers=new Set(),cpuBuffers=new Set(),cpuArrays=new Set(),gpuBuffers=new Set(),templateBuffers=new Set();
    let voxelBytes=0,cpuGeometryBytes=0,gpuLogicalBytes=0,jsGeometryNumbers=0;
    for(const arr of chunks?.values?.()||[])if(!voxelBuffers.has(arr.buffer)){voxelBuffers.add(arr.buffer);voxelBytes+=arr.buffer.byteLength;}
    function cpu(data){if(!data)return;if(ArrayBuffer.isView(data)){if(!cpuBuffers.has(data.buffer)){cpuBuffers.add(data.buffer);cpuGeometryBytes+=data.buffer.byteLength;}}else if(Array.isArray(data)&&!cpuArrays.has(data)){cpuArrays.add(data);jsGeometryNumbers+=data.length;}}
    function gpu(buffer){if(buffer&&!gpuBuffers.has(buffer)){gpuBuffers.add(buffer);gpuLogicalBytes+=buffer.capacity||0;}}
    const templateGeometries=new Set(scene.meshes.filter(m=>m.metadata?.isAssetTemplate).map(m=>m.geometry));
    let templateCachedPayloadBytes=0;
    for(const geometry of scene.geometries) {
      let bytes=0;
      for(const vb of Object.values(geometry.getVertexBuffers()||{})){cpu(vb.getData());gpu(vb.getBuffer());bytes+=vb.getBuffer()?.capacity||0;}
      cpu(geometry.getIndices());gpu(geometry.getIndexBuffer());bytes+=geometry.getIndexBuffer()?.capacity||0;
      if(templateGeometries.has(geometry)) {
        const buffers=[...Object.values(geometry.getVertexBuffers()||{}).map(vb=>vb.getBuffer()),geometry.getIndexBuffer()];
        for(const b of buffers)if(b&&!templateBuffers.has(b)){templateBuffers.add(b);templateCachedPayloadBytes+=b.capacity||0;}
      }
    }
    // EdgesRenderer owns separate buffers, not Babylon scene.geometries.
    const edgeBuffers=new Set(),edgeArrays=new Set();let highlightLogicalBufferBytes=0,highlightJSNumbers=0,highlightEntries=0;
    for(const mesh of scene.meshes)if(mesh.edgesRenderer){
      highlightEntries++;const edge=mesh.edgesRenderer;
      for(const b of [...Object.values(edge._buffers||{}).map(v=>v.getBuffer()),edge._ib])if(b&&!edgeBuffers.has(b)){edgeBuffers.add(b);highlightLogicalBufferBytes+=b.capacity||0;}
      for(const data of [edge._linesPositions,edge._linesNormals,edge._linesIndices])if(data&&!edgeArrays.has(data)){edgeArrays.add(data);highlightJSNumbers+=data.length;}
    }
    return {highlightEntries,highlightLogicalBufferBytes,highlightJSNumbers,voxelBytes,cpuGeometryArrayBufferBytes:cpuGeometryBytes,cpuGeometryJSNumbers:jsGeometryNumbers,gpuLogicalBufferCapacityBytes:gpuLogicalBytes,templateCachedPayloadBytes,
      uniqueGPUBufferCount:gpuBuffers.size,geometries:scene.geometries.length,meshes:scene.meshes.length,materials:scene.materials.length,
      assetBlockObjects:Object.values(manager?.templateSchem||{}).reduce((n,s)=>n+(s.blocks?.length||0),0),
      browserHeapEstimateBytes:performance.memory?.usedJSHeapSize??null};
  }
  async function sample(action) {
    const gaps=[],longTasks=[];let previous=performance.now();
    const timer=setInterval(()=>{const now=performance.now();gaps.push(now-previous);previous=now;},10);
    let observer;try{observer=new PerformanceObserver(list=>{for(const e of list.getEntries())longTasks.push(e.duration);});observer.observe({entryTypes:['longtask']});}catch{}
    const start=performance.now();let result,actionCpuMs;
    try{const value=action();actionCpuMs=performance.now()-start;result=await value;await new Promise(r=>setTimeout(r,0));}
    finally{clearInterval(timer);if(observer){for(const e of observer.takeRecords())longTasks.push(e.duration);observer.disconnect();}}
    const totalMs=performance.now()-start;
    return {totalMs,actionCpuMs,heartbeatCount:gaps.length,maxHeartbeatGapMs:Math.max(performance.now()-previous,...gaps),longTaskCount:longTasks.length,maxLongTaskMs:Math.max(0,...longTasks),result};
  }
  async function frames(scene,camera,bounds,count=12) {
    await scene.whenReadyAsync();
    const engine=scene.getEngine();const cpu=[],cadence=[],draws=[],indices=[];
    // Warm material/shadow/gizmo variants before measuring camera movement.
    for(let i=0;i<3;i++)scene.render();
    let previous=performance.now();
    for(let i=0;i<count;i++)await new Promise(resolve=>requestAnimationFrame(()=>{
      const t=performance.now(),angle=i/count*Math.PI*0.6;
      const center=new BABYLON.Vector3(...bounds.center),radius=bounds.radius;
      camera.position.set(center.x+Math.cos(angle)*radius,center.y+radius*0.7,center.z+Math.sin(angle)*radius);
      camera.setTarget(center);engine._drawCalls.fetchNewFrame();scene.render();
      cpu.push(performance.now()-t);draws.push(engine._drawCalls.current);indices.push(scene.getActiveIndices());cadence.push(performance.now()-previous);previous=performance.now();resolve();
    }));
    const sorted=cadence.slice().sort((a,b)=>a-b),mean=cadence.reduce((a,b)=>a+b,0)/count;
    return {frames:count,meanFrameMs:mean,p95FrameMs:sorted[Math.ceil(count*.95)-1],observedFPS:1000/mean,meanSceneSubmitMs:cpu.reduce((a,b)=>a+b,0)/count,drawCallsRange:[Math.min(...draws),Math.max(...draws)],activeIndicesRange:[Math.min(...indices),Math.max(...indices)]};
  }
  global.VoxelProfile={memory,sample,frames};
})(globalThis);
