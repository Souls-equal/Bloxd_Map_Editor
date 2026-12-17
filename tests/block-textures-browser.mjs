import assert from 'node:assert/strict';
export async function textureBrowserTests(env){
 const page=await env.browser.newPage({serviceWorkers:'block'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.addInitScript(()=>{localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.lang','en');});
 await page.goto(env.base+'schem_placer.html');
 await page.waitForFunction(()=>window.SchemPlacerBabylon?.getScene());
 // Isolated real WebGL scene: actual pixels, not just metadata/shader strings.
 const result=await page.evaluate(async()=>{
  const B=BABYLON,T=BloxdTextures,canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const engine=new B.Engine(canvas,true,{preserveDrawingBuffer:true}),scene=new B.Scene(engine);
  const camera=new B.FreeCamera('texture-test',new B.Vector3(0,0,-4),scene);camera.setTarget(B.Vector3.Zero());
  camera.mode=B.Camera.ORTHOGRAPHIC_CAMERA;camera.orthoLeft=-1;camera.orthoRight=1;camera.orthoTop=1;camera.orthoBottom=-1;
  new B.HemisphericLight('light',new B.Vector3(0,0,-1),scene);
  const mesh=B.MeshBuilder.CreatePlane('repeat',{size:2},scene),pos=mesh.getVerticesData('position'),normals=mesh.getVerticesData('normal');
  const colors=new Float32Array(pos.length/3*4).fill(1);mesh.setVerticesData('color',colors,true,4);
  const geometry={positions:pos,normals,colors};T.apply(mesh,geometry,()=>4);
  const mat=new B.StandardMaterial('atlas-test',scene);mat.specularColor=B.Color3.Black();mesh.material=mat;
  T.install(mat);T.install(mat);mat.freeze();
  for(let i=0;i<200&&!T.status(scene).ready;i++)await new Promise(r=>setTimeout(r,10));
  const draw=async()=>{for(let i=0;i<5;i++){engine._drawCalls.fetchNewFrame();scene.render();await new Promise(r=>setTimeout(r,10));}return Array.from(await engine.readPixels(16,16,96,96));};
  T.setEnabled(true);const on=await draw(),onDraws=engine._drawCalls.current;const defines=mesh.subMeshes[0].effect.defines;
  const count=scene.materials.length,textureCount=scene.textures.length;
  T.setEnabled(false);const off=await draw(),offDraws=engine._drawCalls.current;T.setEnabled(true);const again=await draw();
  const dim=Float32Array.from(colors,(v,i)=>i%4===3?v:v*.25);mesh.updateVerticesData('color',dim);const dimmed=await draw();mesh.updateVerticesData('color',colors);
  T.apply(mesh,geometry,()=>999999);const unknown=await draw();T.setEnabled(false);const unknownOff=await draw();T.setEnabled(true);
  T.apply(mesh,geometry,()=>4);const clone=mesh.clone('clone');clone.position.x=5;
  const shared=clone.geometry===mesh.geometry&&clone.getVerticesData(T.ATTRIBUTE)===mesh.getVerticesData(T.ATTRIBUTE);
  clone.dispose();const survived=mesh.getTotalVertices()===4&&mesh.isVerticesDataPresent(T.ATTRIBUTE);
  const stable=scene.materials.length===count&&scene.textures.length===textureCount;
  const status=T.status(scene);scene.dispose();const disposed=T.status(scene).plugins===0;engine.dispose();
  const mean=a=>a.reduce((s,v,i)=>s+(i%4===3?0:v),0)/(a.length/4*3);
  return {on,off,onDraws,offDraws,again,unknown,unknownOff,meanOn:mean(on),meanDim:mean(dimmed),defines,shared,survived,stable,status,disposed};
 });
 assert.ok(result.defines.includes('#define BLOXD_ATLAS\n'));
 assert.equal(result.onDraws,result.offDraws,'atlas does not add a draw pass');assert.ok(result.onDraws>0);
 assert.notDeepEqual(result.on,result.off,'GPU pixels actually change, not just the UI');
 assert.deepEqual(result.on,result.again,'frozen material toggles back exactly');
 assert.deepEqual(result.unknown,result.unknownOff,'unknown block retains original colors');
 assert.ok(result.meanOn>5&&result.meanDim<result.meanOn*.6,'selection dimming still works with atlas');
 assert.ok(result.shared&&result.survived&&result.stable&&result.disposed);
 assert.deepEqual(result.status,{ready:true,failed:false,plugins:1});
 const compatibility=await page.evaluate(async()=>{
  const B=BABYLON,T=BloxdTextures,canvas=document.createElement('canvas');
  const engine=new B.Engine(canvas,false,{disableWebGL2Support:true}),scene=new B.Scene(engine);
  new B.FreeCamera('camera',new B.Vector3(0,0,-4),scene);
  const mesh=B.MeshBuilder.CreateBox('block',{},scene);
  const colors=new Float32Array(mesh.getTotalVertices()*4).fill(1);mesh.setVerticesData('color',colors);
  T.apply(mesh,{positions:mesh.getVerticesData('position'),normals:mesh.getVerticesData('normal'),colors},()=>4);
  mesh.material=new B.StandardMaterial('atlas-webgl1',scene);T.install(mesh.material);
  for(let i=0;i<200&&!T.status(scene).ready;i++)await new Promise(r=>setTimeout(r,10));
  await mesh.material.forceCompilationAsync(mesh);scene.render();
  const result={version:engine.webGLVersion,compiled:mesh.subMeshes[0].effect.defines.includes('#define BLOXD_ATLAS\n')&&mesh.isReady(true)};
  scene.dispose();engine.dispose();return result;
 });
 assert.deepEqual(compatibility,{version:1,compiled:true});
 await page.locator('#bloxd-textures-toggle').click();await page.reload();
 assert.equal(await page.locator('#bloxd-textures-toggle').getAttribute('aria-pressed'),'false');
 await page.close();
 // Missing image must remain a usable, colored preview with no shader failure.
 const fallback=await env.browser.newPage({serviceWorkers:'block'});
 fallback.on('pageerror',e=>errors.push(e.message));
 await fallback.route('**/assets/bloxd-textures/atlas.png*',r=>r.abort());
 await fallback.goto(env.base+'schem_placer.html');
 await fallback.locator('#file-input').setInputFiles('schems/house001.bloxdschem');
 await fallback.waitForFunction(()=>BloxdTextures.status(SchemPlacerBabylon.getScene())?.failed&&SchemPlacerBabylon.getScene().meshes.some(m=>m.isVerticesDataPresent('uv5')));
 await fallback.waitForFunction(()=>{const s=SchemPlacerBabylon.getScene();s.render();return s.meshes.some(m=>m.isVerticesDataPresent('uv5')&&m.isReady(true));});
 assert.ok(await fallback.evaluate(()=>SchemPlacerBabylon.getScene().meshes.filter(m=>m.isVerticesDataPresent('uv5')).every(m=>!m.subMeshes?.[0]?.effect?.defines.includes('#define BLOXD_ATLAS\n'))));
 assert.equal(await fallback.locator('#bloxd-textures-toggle').getAttribute('data-state'),'failed');
 await fallback.close();
 // Actual terrain coarse voxel + both 1:1 detail modes, using biome block IDs.
 const terrain=await env.browser.newPage({serviceWorkers:'block'});
 terrain.on('pageerror',e=>errors.push(e.message));terrain.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await terrain.goto(env.base+'terrain_editor.html');await terrain.waitForFunction(()=>window.map3dInstance);
 const terrainResult=await terrain.evaluate(async()=>{
  const g=generatorInstance,r=map3dInstance;
  Object.assign(g.config,{worldSizeX:32,worldSizeZ:32,gridResolution:16,meshType:'voxel'});g.generateGrid();
  for(const row of g.grid)for(const c of row){c.biome='plain';c.height=20;}
  for(const biome of Object.values(g.biomes))biome.blocks=['Overgrown Grass Block'];r.container.style.display='block';
  // The view may live inside a hidden tab; bypass visibility gate only in test.
  const container=r.container;r.container=null;r.updateTerrain();r.container=container;r._flushChunkBuilds();
  const coarse=[...r._terrainChunks.values()].map(e=>e.mesh).filter(Boolean);
  const coarseIds=coarse.flatMap(m=>Array.from(m.getVerticesData('uv6')||[]).filter((v,i)=>i%2===0));
  const m=r._geomMeta,meta=g.currentGridMeta,details=[];
  for(const mode of ['voxel','smooth']){
   g.config.meshType=mode;
   const mesh=r._buildDetailChunkMesh(0,0,meta,m.scale,m.halfSizeX,m.halfSizeZ);
   mesh.alwaysSelectAsActiveMesh=true;details.push(mesh);
  }
  for(let i=0;i<100&&!BloxdTextures.status(r.scene)?.ready;i++)await new Promise(res=>setTimeout(res,10));
  r.scene.render();await new Promise(res=>setTimeout(res,80));r.scene.render();
  const expected=BloxdTextureMap.blocks[3071][1];
  const ok=details.every(mesh=>{const tiles=Array.from(mesh.getVerticesData('uv6')).filter((v,i)=>i%2===0);return tiles.some(v=>v===expected)&&tiles.every(v=>v===0||v===expected)&&mesh.material.pluginManager.getPlugin('BloxdAtlas')&&mesh.isReady(true);});
  for(const mesh of details)mesh.dispose();
  return {coarse:coarseIds.length>0&&coarseIds.every(v=>v===expected),details:ok};
 });
 assert.deepEqual(terrainResult,{coarse:true,details:true});await terrain.close();
 assert.deepEqual(errors,[]);
 console.log('PASS Bloxd atlas GPU pixels/frozen toggle/fallback/highlight/shared clones/disposal/terrain biome textures');
 return {gpuPixels:true,fallback:true,sharedClones:true,terrain:true};
}
