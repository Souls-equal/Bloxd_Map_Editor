import assert from 'node:assert/strict';

// Exercise visible application scenes, not only a stand-alone shader/UV buffers.
export async function visibleTextureBrowserTests(env){
 const errors=[];
 async function open(tool){
  const p=await env.browser.newPage({viewport:{width:1100,height:800},serviceWorkers:'block'});
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await p.addInitScript(()=>{localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.textures','on');});
  await p.goto(env.base+tool+'.html');return p;
 }
 async function probe(page,tool,target,bounds){
  const result=await page.evaluate(async({tool,target,bounds})=>{
   const s=tool==='terrain'?map3dInstance.scene:appScene,e=s.getEngine(),c=s.activeCamera;
   e.stopRenderLoop();if(tool==='terrain')cancelAnimationFrame(map3dInstance.animFrameId);
   e.setSize(256,256);c.position.set(target[0],target[1]+100,target[2]+.001);c.setTarget(new BABYLON.Vector3(...target));
   c.mode=BABYLON.Camera.ORTHOGRAPHIC_CAMERA;c.orthoLeft=-bounds;c.orthoRight=bounds;c.orthoTop=bounds;c.orthoBottom=-bounds;
   for(let i=0;i<300&&!BloxdTextures.status(s)?.ready;i++)await new Promise(r=>setTimeout(r,10));
   const capture=async enabled=>{
    BloxdTextures.setEnabled(enabled);s.render();await s.whenReadyAsync();
    for(let i=0;i<10;i++){s.render();await new Promise(r=>setTimeout(r,16));}
    s.render();return new Uint8Array(await e.readPixels(64,64,128,128));
   };
   const on=await capture(true),off=await capture(false),again=await capture(true);
   let changed=0,repeatDifferences=0;const shades=new Set(),flatShades=new Set();
   for(let i=0;i<on.length;i+=4){
    if(on[i]!==off[i]||on[i+1]!==off[i+1]||on[i+2]!==off[i+2])changed++;
    if(on[i]!==again[i]||on[i+1]!==again[i+1]||on[i+2]!==again[i+2])repeatDifferences++;
    shades.add(on[i]*65536+on[i+1]*256+on[i+2]);flatShades.add(off[i]*65536+off[i+1]*256+off[i+2]);
   }
   return {changed,repeatDifferences,shades:shades.size,flatShades:flatShades.size,status:BloxdTextures.status(s),first:Array.from(on.slice(0,4)),off:Array.from(off.slice(0,4)),again:Array.from(again.slice(0,4))};
  },{tool,target,bounds});
  assert.ok(result.status.ready&&!result.status.failed);
  assert.ok(result.changed>500,`${tool}: texture switch must visibly change rendered application pixels: ${JSON.stringify(result)}`);
  assert.equal(result.repeatDifferences,0,`${tool}: deterministic ON/OFF/ON pixels ${JSON.stringify(result)}`);
  return result;
 }
 const assets=await open('asset_placer');
 await assets.waitForFunction(()=>window.appLibraryUI&&document.querySelector('.asset-card-small[data-asset="house001"]'));
 // Same library activation and canvas click as a visitor, including ghost creation.
 await assets.locator('.asset-card-small[data-asset="house001"]').click();
 await assets.waitForFunction(()=>appScene.meshes.some(m=>m.metadata?.isGhost));
 const canvas=assets.locator('#renderCanvas'),box=await canvas.boundingBox();
 await canvas.click({position:{x:box.width/2,y:box.height/2}});
 await assets.waitForFunction(()=>appSelectionManager.assetManager.instances.length===1);
 const house=await assets.evaluate(()=>{
  const item=appSelectionManager.assetManager.instances[0],data=appSelectionManager.assetManager.getTemplateSchem(item.name);
  const roof=data.blocks.filter(b=>b.id===948).length,tiles=item.mesh.getVerticesData('uv6');
  item.mesh.computeWorldMatrix(true);const b=item.mesh.getBoundingInfo().boundingBox;
  return {roof,coverage:data.blocks.filter(b=>BloxdTextureMap.blocks[b.id]).length/data.blocks.length,hasRoofTexture:tiles.some((v,i)=>i%2===0&&v===BloxdTextureMap.blocks[948][1]),target:[b.centerWorld.x,b.maximumWorld.y,b.centerWorld.z]};
 });
 assert.equal(house.roof,4780);assert.ok(house.hasRoofTexture&&house.coverage>.99,'actual library house IDs covered, including the roof and metadata variants');
 const placed=await probe(assets,'asset',house.target,18);
 // Dense imported terrain takes the >60,000-block optimized surface path.
 const dense=await assets.evaluate(()=>{
  const M=appSelectionManager.assetManager;for(const i of [...M.instances])M.removeInstance(i.id);
  const blocks=[];for(let x=0;x<40;x++)for(let y=0;y<40;y++)for(let z=0;z<40;z++)blocks.push({x,y,z,id:28});
  appTerrainManager.setTerrain({blocks,size:{x:40,y:40,z:40}},'dense-test');
  const m=appTerrainManager.terrainMesh;return {vertices:m.getTotalVertices(),textured:m.isVerticesDataPresent('uv6'),target:[0,40,0]};
 });
 assert.ok(dense.textured&&dense.vertices>0);
 const densePixels=await probe(assets,'asset',dense.target,1.5);
 assert.ok(densePixels.shades>densePixels.flatShades+2,'optimized terrain has within-face texels, not a flat 1×1 color');
 // Same public terrain import with streaming selected (small fixture, forced threshold).
 const streaming=await assets.evaluate(async()=>{
  const a=new Int32Array(32768);for(let x=0;x<32;x++)for(let z=0;z<32;z++)a[x*1024+z]=28;
  const bytes=BloxdChunkPolicy.encodeSchem('streamed',new Map([['0,0,0',a]]),32,1,32);
  appTerrainManager.largeAreaThreshold=1;await appTerrainManager.importTerrainFile(new File([bytes],'streamed.bloxdschem'));
  return {mode:appTerrainManager.mode,textured:appTerrainManager.terrainMesh.isVerticesDataPresent('uv6')};
 });
 assert.deepEqual(streaming,{mode:'heightmap',textured:true});
 const streamedPixels=await probe(assets,'asset',[0,1,0],1.5);
 assert.ok(streamedPixels.shades>streamedPixels.flatShades+2);
 await assets.close();
 const terrain=await open('terrain_editor');await terrain.waitForFunction(()=>window.map3dInstance);
 await terrain.evaluate(()=>{
  const g=generatorInstance;Object.assign(g.config,{worldSizeX:32,worldSizeZ:32,gridResolution:32,meshType:'voxel',showWater:false,seaLevel:-100});g.generateGrid();
  for(const row of g.grid)for(const c of row){c.height=20;c.biome='plain';}
  g.biomes.plain.blocks=['Stone'];
 });
 // Visible user view switch; no bypass of visibility gates or direct mesh builder.
 await terrain.locator('#btn-view-3d').click();
 await terrain.waitForFunction(()=>map3dInstance._terrainChunks.length>0&&map3dInstance._chunkBuildQueue.length===0);
 const blockScale=await terrain.evaluate(()=>map3dInstance._geomMeta.scale/generatorInstance.currentGridMeta.stepX);
 const terrainPixels=await probe(terrain,'terrain',[0,20,0],blockScale*2);
 assert.ok(terrainPixels.shades>terrainPixels.flatShades+2,'visible Terrain Editor surface has spatial texture detail '+JSON.stringify(terrainPixels));
 await terrain.close();assert.deepEqual(errors,[]);
 console.log('PASS visible textures: library-click placed house, dense/streamed Asset terrain, actual Terrain 3D view (spatial pixels, ON/OFF/ON)');
 return {placedHouse:placed.changed,denseTerrain:densePixels.changed,streamedTerrain:streamedPixels.changed,terrainView:terrainPixels.changed};
}
