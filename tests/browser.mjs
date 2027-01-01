import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import BlockColors from '../block_colors.js';
import {environment} from '../tools/browser-env.mjs';
import {optimizationBrowserTests} from './optimization-browser.mjs';
import {visibleTextureBrowserTests} from './visible-textures-browser.mjs';
import {textureBrowserTests} from './block-textures-browser.mjs';
import {terrainOreBrowserTests} from './terrain-ores-browser.mjs';
import {chunkPackingBrowserTests} from './chunk-packing-browser.mjs';
import {globalPreviewRegressions} from './global-browser.mjs';
const catalog=JSON.parse(await fs.readFile('nameToId.json','utf8'));
const sampledPalette=Object.values(catalog).map(id=>[id,BlockColors.hex(id)]);
const env=await environment();const report=[];
try {
  for(const entry of ['index.html','schem_placer.html','asset_placer.html','terrain_editor.html','schem_chunk.html','schem_converter.html','schem_splitter.html']) {
    const page=await env.browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});
    page.setDefaultTimeout(30000);
    await page.addInitScript(()=>{localStorage.setItem('bloxdTools.settingsHintSeen','1');localStorage.setItem('bloxdTools.lang','en');});
    const errors=[],external=[],failed=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    page.on('response',r=>{if(r.status()>=400)failed.push(`${r.status()} ${r.url()}`);});
    await page.route('**/*',route=>{const url=route.request().url();if(!url.startsWith(env.base)&&!url.startsWith('blob:')&&!url.startsWith('data:')){external.push(url);return route.abort();}return route.continue();});
    await page.goto(env.base+entry);await page.waitForLoadState('load');
    if(entry!=='index.html')assert.equal(await page.evaluate(palette=>palette.every(([id,hex])=>window.BloxdBlockColors?.hex(id)===hex),sampledPalette),true,entry+': complete measured palette loaded in the real tool');
    if(entry==='schem_placer.html') {
      await page.waitForFunction(()=>window.SchemPlacerBabylon?.state);
      assert.ok(page.workers().some(w=>w.url().endsWith('/generated/voxel-worker.js')),'application uses a real worker');
      await page.locator('#file-input').setInputFiles('schems/house001.bloxdschem');
      await page.waitForFunction(()=>SchemPlacerBabylon.state.instances.length===1);
      const expected=await page.evaluate(()=>{
        const inst=SchemPlacerBabylon.state.instances[0];
        return BloxdVoxel.meshCombined(inst.schem.blocks).indices.length;
      });
      await page.waitForFunction(expected=>SchemPlacerBabylon.state.instances[0].group.getChildMeshes().reduce((n,m)=>n+m.getTotalIndices(),0)===expected,expected);
      assert.ok(expected>0);
      assert.ok(await page.evaluate(()=>SchemPlacerBabylon.state.instances[0].group.getChildMeshes().filter(m=>m.getTotalVertices()).every(m=>m.isVerticesDataPresent('uv5')&&m.material.pluginManager.getPlugin('BloxdAtlas'))));
      assert.ok(await page.evaluate(()=>SchemPlacerBabylon.state.instances[0].group.getChildMeshes().every(m=>m.metadata.instanceId===SchemPlacerBabylon.state.instances[0].id)));
      const initialMaterials=await page.evaluate(()=>SchemPlacerBabylon.getScene().materials.length);
      await page.evaluate(()=>SchemPlacerBabylon.rebuildInstanceMesh(SchemPlacerBabylon.state.instances[0]));
      await page.waitForFunction(expected=>SchemPlacerBabylon.state.instances[0].group.getChildMeshes().reduce((n,m)=>n+m.getTotalIndices(),0)===expected,expected);
      assert.equal(await page.evaluate(()=>SchemPlacerBabylon.getScene().materials.length),initialMaterials,'materials do not leak on rebuild');
      // Same-ID rectangle still supports Babylon picking, with instance metadata.
      const hit=await page.evaluate(()=>{
        const inst=SchemPlacerBabylon.state.instances[0],scene=SchemPlacerBabylon.getScene();
        scene.render();
        for(const mesh of inst.group.getChildMeshes()) {
          if(!mesh.getTotalVertices())continue;
          const center=mesh.getBoundingInfo().boundingBox.centerWorld;
          const from=center.add(new BABYLON.Vector3(0,10000,0));
          const pick=scene.pickWithRay(new BABYLON.Ray(from,new BABYLON.Vector3(0,-1,0),20000),m=>m.metadata?.instanceId===inst.id);
          if(pick?.hit)return pick.pickedMesh.metadata.instanceId===inst.id;
        }
        return false;
      });assert.ok(hit,'greedy surfaces are pickable');
      // Cancel several queued builds, then ensure only the newest group gets buffers.
      await page.evaluate(()=>{const i=SchemPlacerBabylon.state.instances[0];for(let k=0;k<3;k++)SchemPlacerBabylon.rebuildInstanceMesh(i);});
      await page.waitForFunction(expected=>SchemPlacerBabylon.state.instances[0].group.getChildMeshes().reduce((n,m)=>n+m.getTotalIndices(),0)===expected,expected);
      await page.locator('#btn-export').click();
      await page.locator('#export-single').check();
      const downloadEvent=page.waitForEvent('download');await page.locator('#btn-export-go').click();
      const download=await downloadEvent;const exported=await fs.readFile(await download.path());assert.ok(exported.length>0);
      report.push({entry,import:true,worker:true,greedyIndices:expected,picking:true,rebuildAndCancellation:true,exportBytes:exported.length});
    } else if(entry==='asset_placer.html') {
      await page.waitForFunction(()=>window.appLibraryUI && window.createMeshFromSchem);
      const result=await page.evaluate(async()=>{
        const bytes=await (await fetch('schems/house001.bloxdschem')).arrayBuffer();
        const schem=BloxdIO.parseSchemToBlockList(bytes);
        const scene=appScene;
        const mesh=createMeshFromSchem(scene,schem);const count=mesh.getTotalIndices();
        if(!mesh.isVerticesDataPresent('uv5')||!mesh.material.pluginManager.getPlugin('BloxdAtlas'))throw Error('Missing asset textures');
        const copy=new AssetInstance('test','house',mesh,scene);copy.setPosition(11,12,13);copy.setRotation(90);
        const ok=copy.mesh.position.x===11&&copy.mesh.metadata.assetInstanceId==='test'&&count>0;
        copy.mesh.dispose();mesh.dispose(false,true);return {ok,count};
      });assert.ok(result.ok);report.push({entry,assetClonePivotTransform:true,greedyIndices:result.count});
    } else if(entry==='schem_chunk.html') {
      await page.waitForFunction(()=>BABYLON.Engine.Instances.some(e=>e.scenes.some(s=>s.activeCamera)));
      await page.locator('#file-input').setInputFiles('schems/house001.bloxdschem');
      await page.waitForFunction(()=>document.getElementById('info-panel').innerHTML.includes('house001'));
      await page.waitForFunction(()=>BABYLON.Engine.Instances.some(e=>e.scenes.some(s=>s.meshes.some(m=>m.name==='chunkblocks'&&m.getVerticesData('uv6')?.some((v,i)=>i%2===0&&v>0)))));
      await page.locator('#btn-deselect-all').click();
      await page.locator('#btn-select-all').click();
      assert.equal(await page.locator('#btn-download').isDisabled(),false);
      report.push({entry,importAndSelection:true});
    } else if(entry==='terrain_editor.html') {
      await page.waitForFunction(()=>window.TerrainGenerator);
      const terrain=await page.evaluate(()=>{
        const g=new TerrainGenerator();Object.assign(g.config,{worldSizeX:64,worldSizeZ:64,gridResolution:64,flatTerrain:true});g.generateGrid();
        const before=g.grid[8][8].height;g.saveStateForUndo();g.applyBrush(8,8,'raise',0,10,'plain');const raised=g.grid[8][8].height;
        const undo=g.undo(),afterUndo=g.grid[8][8].height,redo=g.redo(),afterRedo=g.grid[8][8].height;
        return {before,raised,undo,afterUndo,redo,afterRedo};
      });assert.ok(terrain.raised>terrain.before);assert.equal(terrain.afterUndo,terrain.before);assert.equal(terrain.afterRedo,terrain.raised);report.push({entry,terrain});
      // On short viewports the grid used to compress auto rows to the card
      // borders, hiding both the preview and the card information.
      await page.setViewportSize({width:1540,height:654});
      await page.locator('#tab-btn-editor').click();
      await page.locator('#tool-schem').click();
      await page.locator('.schem-library-search').fill('tree001');
      await page.waitForFunction(()=>document.querySelectorAll('.schem-card').length===1);
      await page.waitForFunction(()=>{const canvas=document.querySelector('.schem-card-preview canvas');return canvas&&getComputedStyle(canvas).display==='block';});
      const library=await page.evaluate(()=>{
        const card=document.querySelector('.schem-card'),canvas=card.querySelector('canvas');
        const height=selector=>card.querySelector(selector).getBoundingClientRect().height;
        const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        let nontransparent=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i])nontransparent++;
        return {cardHeight:card.getBoundingClientRect().height,previewHeight:height('.schem-card-preview'),infoHeight:height('.schem-card-info'),nontransparent};
      });
      assert.ok(library.cardHeight>=library.previewHeight+library.infoHeight,'schematic cards must not be clipped to their borders');
      assert.ok(library.nontransparent>0,'schematic preview must contain rendered pixels');
      await page.locator('.schem-card').click();
      assert.equal(await page.locator('.schem-card.selected').count(),1);
      assert.ok(await page.locator('.schem-card.selected canvas').isVisible(),'selected schematic preview stays visible');
      report.push({entry,schematicLibraryLayout:library,selectedPreviewRetained:true});
    } else report.push({entry,boot:true});
    assert.deepEqual(errors,[],entry+' JavaScript errors');
    assert.deepEqual(failed,[],entry+' failed local resources');
    console.log('PASS',entry,external.length?`(${external.length} optional external resources blocked)`:'');
    await page.close();
  }
  // Real module-worker parity, transferable output and blocked-worker fallback at Pages subpath.
  for(const blocked of [false,true]) {
    const page=await env.browser.newPage();await page.goto(env.base+'benchmarks/index.html');
    if(blocked)await page.route('**/voxel-worker.js',r=>r.abort());
    const parity=await page.evaluate(async()=>{
      const chunks=new Map([['0,0,0',new Int32Array(32768).fill(7)]]);
      const expected=BloxdVoxel.meshChunk(chunks,'0,0,0');const client=new BloxdVoxel.MesherClient(new URL('../generated/voxel-worker.js',location.href));
      const result=await new Promise(resolve=>client.mesh(chunks,'0,0,0',g=>resolve(g)));
      const same=['positions','normals','indices','blockIds'].every(k=>Array.from(expected[k]).join(',')===Array.from(result[k]).join(','));
      const usingWorker=client.usesWorker;client.dispose();return {same,usingWorker,sourceIntact:chunks.get('0,0,0').byteLength===131072};
    });assert.ok(parity.same&&parity.sourceIntact);assert.equal(parity.usingWorker,!blocked);report.push({workerBlocked:blocked,...parity});await page.close();
  }
  // Compile the grid on the retained WebGL1 fallback as well as WebGL2.
  {
    const page=await env.browser.newPage();await page.goto(env.base+'benchmarks/index.html');
    const compatibility=await page.evaluate(async()=>{
      const engine=new BABYLON.Engine(document.getElementById('view'),false,{disableWebGL2Support:true});
      const scene=new BABYLON.Scene(engine);new BABYLON.FreeCamera('camera',new BABYLON.Vector3(0,10,-10),scene);
      const grid=BloxdVoxel.createReferenceGrid(BABYLON,scene);
      await scene.whenReadyAsync();scene.render();
      const result={webglVersion:engine.webGLVersion,gridTriangles:grid?.getTotalIndices()/3,gridReady:grid?.material.isReady(grid),webgpuAPI:!!navigator.gpu,webgpuAdapter:navigator.gpu?!!(await navigator.gpu.requestAdapter()):false};
      scene.dispose();engine.dispose();return result;
    });assert.equal(compatibility.webglVersion,1);assert.equal(compatibility.gridTriangles,2);assert.equal(compatibility.gridReady,true);report.push({compatibility});await page.close();
  }
  report.push({optimizationRegressions:await optimizationBrowserTests(env)});
  report.push({globalPreviewRegressions:await globalPreviewRegressions(env)});
  report.push({chunkPackingRegressions:await chunkPackingBrowserTests(env)});
  report.push({terrainOres:await terrainOreBrowserTests(env)});
  report.push({textures:await textureBrowserTests(env)});
  report.push({visibleTextures:await visibleTextureBrowserTests(env)});
  await fs.writeFile('benchmarks/results/integration.json',JSON.stringify({date:new Date().toISOString(),browser:env.browser.version(),basePath:'/Bloxd_Map_Editor/',report},null,2)+'\n');
} finally {await env.close();}
