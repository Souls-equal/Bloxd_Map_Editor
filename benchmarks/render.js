/* Browser measurements include real GPU uploads and rendered frames, unlike CPU tests. */
window.runBenchmark = async function(size, pattern='solid', mode='legacy') {
  const engine = new BABYLON.Engine(document.getElementById('view'),false,{preserveDrawingBuffer:false,stencil:false});
  engine.setSize(800,600);
  const scene = new BABYLON.Scene(engine);
  const material = new BABYLON.StandardMaterial('voxels',scene);
  material.specularColor.set(0.05,0.05,0.05); material.backFaceCulling=true;
  new BABYLON.HemisphericLight('light',new BABYLON.Vector3(0,1,0),scene);
  const t0 = performance.now(), data = BenchmarkFixtures.fixture(size,pattern), fixtureMs=performance.now()-t0;
  const [sx,sy,sz]=data.dimensions;
  const camera = new BABYLON.ArcRotateCamera('camera',-Math.PI/3,Math.PI/3,Math.max(sx,sy,sz)*2.4,new BABYLON.Vector3(sx/2,sy/2,sz/2),scene);
  camera.minZ=0.1; camera.maxZ=10000;
  const colorFn=id=>({r:id===2?0.9:0.4,g:0.6,b:id===3?0.9:0.3});
  let geometryBytes=0, uploadBytes=0, outputTriangles=0;
  let t=performance.now();
  if(mode==='legacy') {
    const mesh=new BABYLON.Mesh('legacy',scene); mesh.material=material;
    const job={allP:[],allI:[],allN:[],allC:[],vo:0,totalBlocks:0,colorFn}; let i=0;
    for(const [key,arr] of data.chunks) {
      _meshBuildAppendChunk(job,key,arr); i++;
      if(i%3===0 || i===data.chunks.size) {
        const vd=new BABYLON.VertexData();
        vd.positions=new Float32Array(job.allP);vd.normals=new Float32Array(job.allN);vd.colors=new Float32Array(job.allC);vd.indices=new Uint32Array(job.allI);
        vd.applyToMesh(mesh,true);
        geometryBytes=(job.allP.length+job.allN.length+job.allC.length+job.allI.length)*4;
        uploadBytes+=geometryBytes;
      }
    }
    // The original queue applies the complete mesh once more on its next iteration.
    const vd=new BABYLON.VertexData(); vd.positions=new Float32Array(job.allP);vd.normals=new Float32Array(job.allN);vd.colors=new Float32Array(job.allC);vd.indices=new Uint32Array(job.allI);vd.applyToMesh(mesh,true); uploadBytes+=geometryBytes;
    outputTriangles=job.allI.length/3;
  } else {
    for(const key of data.chunks.keys()) {
      const g=BloxdVoxel.meshChunk(data.chunks,key); if(!g.indices.length) continue;
      const mesh=new BABYLON.Mesh(key,scene);mesh.material=material;
      const vd=new BABYLON.VertexData();vd.positions=g.positions;vd.normals=g.normals;vd.indices=g.indices;vd.colors=BloxdVoxel.colorize(g.blockIds,colorFn);vd.applyToMesh(mesh);
      const bytes=vd.positions.byteLength+vd.normals.byteLength+vd.indices.byteLength+vd.colors.byteLength;
      geometryBytes+=bytes;uploadBytes+=bytes;outputTriangles+=vd.indices.length/3;
    }
  }
  const geometryAndUploadMs=performance.now()-t;
  await scene.whenReadyAsync();
  const instrumentation=new BABYLON.SceneInstrumentation(scene);
  instrumentation.captureFrameTime=true;
  // Warm shader compilation / GPU queues, then measure 90 rAF-paced frames.
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>{scene.render();resolve();}));
  for(let i=0;i<15;i++) await frame();
  t=performance.now(); let cpuFrameMs=0;
  for(let i=0;i<90;i++) {await frame();cpuFrameMs+=instrumentation.frameTimeCounter.current;}
  const frameMs=(performance.now()-t)/90;
  const gl=engine._gl, ext=gl.getExtension('WEBGL_debug_renderer_info');
  const result={mode,size,pattern,storedVoxels:data.storedVoxels,voxelBytes:data.voxelBytes,fixtureMs,geometryAndUploadMs,frameMs,fps:1000/frameMs,cpuRenderFrameMs:cpuFrameMs/90,drawCalls:engine._drawCalls.current,outputTriangles,activeIndices:scene.getActiveIndices(),meshes:scene.meshes.length,geometryBytes,uploadBytes,heap:performance.memory?.usedJSHeapSize??null,webglVersion:engine.webGLVersion,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
  instrumentation.dispose();scene.dispose();engine.dispose();
  document.getElementById('result').textContent=JSON.stringify(result,null,2);
  return result;
};
