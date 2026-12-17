import assert from 'node:assert/strict';
export async function optimizationBrowserTests(env){
  for(const blocked of [false,true]){
    const page=await env.browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>localStorage.setItem('bloxdTools.settingsHintSeen','1'));
    if(blocked)await page.route('**/voxel-worker.js',r=>r.abort());
    await page.goto(env.base+'schem_placer.html');await page.waitForFunction(()=>!!window.SchemPlacerBabylon?.state);
    await page.addScriptTag({url:env.base+'schem_converter-core.js'});
    const result=await page.evaluate(async()=>{
      const A=SchemPlacerBabylon,V=BloxdVoxel,check=(v,m)=>{if(!v)throw Error(m);};
      async function idle(){const start=performance.now();while(A.getMeshDiagnostics().queuedChunks){check(performance.now()-start<20000,'mesh timeout');await new Promise(r=>setTimeout(r,5));}}
      const chunks={};for(let x=0;x<2;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)chunks[`${x},${y},${z}`]=new Int32Array(32768).fill(1);
      const bytes=BloxdSchemConverter.singleOutput(chunks,64,64,64,'regression').bytes;
      const dt=new DataTransfer();dt.items.add(new File([bytes],'regression.bloxdschem'));const input=document.getElementById('file-input');input.files=dt.files;input.dispatchEvent(new Event('change'));
      while(!A.state.instances.length)await new Promise(r=>setTimeout(r,5));await idle();const inst=A.state.instances[0];
      function parity(){for(const mesh of inst.group.getChildMeshes())if(mesh.geometry){const key=mesh.name.split('_').at(-1),g=V.meshChunk(inst.schem.blocks,key);for(const [kind,field]of [['position','positions'],['normal','normals'],['indices','indices']]){const actual=kind==='indices'?mesh.getIndices():mesh.getVerticesData(kind);check(actual.length===g[field].length&&actual.every((n,i)=>n===g[field][i]),'geometry parity '+key+' '+field);}
        const attr=mesh.getVerticesData('uv6');check(attr.length===g.blockIds.length*2,'texture buffer length');
        for(let v=0;v<g.blockIds.length;v++)check(attr[v*2]===BloxdTextures.faceTile(g.blockIds[v],...g.normals.subarray(v*3,v*3+3)),'fresh texture tile after edits/cuts');
      }}
      function edit(p,id){const old=V.getVoxel(inst.schem.blocks,...p),keys=V.setVoxel(inst.schem.blocks,...p,id);inst.schem.totalBlocks+=(id!==0)-(old!==0);A.updateInstanceChunks(inst,keys);}
      for(const p of [[1,1,1],[31,1,1],[31,31,1],[31,31,31]])for(const id of [0,2,3]){edit(p,id);await idle();parity();}
      A.setMeshProfiling(true);edit([31,31,31],7);await Promise.resolve();for(let i=0;i<20;i++)edit([31,31,31],i%2?8:9);await idle();parity();check(A.getMeshDiagnostics().submitted<=2,'burst coalescing');
      edit([1,1,1],0);await Promise.resolve();const old=inst.group;A.rebuildInstanceMesh(inst);await idle();check(old.isDisposed(),'cancelled root disposed');parity();
      const map=inst.schem.blocks,arrays=new Map(map),count=inst.schem.totalBlocks;
      A.state.select(inst);A.setMeshProfiling(true);A.state.cutBoxData={inst,x0:31,x1:31,y0:1,y1:1,z0:1,z1:1};document.getElementById('btn-cut-extract').click();await idle();
      check(inst.schem.blocks===map&&[...arrays].every(([k,a])=>map.get(k)===a),'zero-origin cut must not copy');parity();
      check(A.state.instances.reduce((n,i)=>n+i.schem.totalBlocks,0)===count,'cut conserves blocks');
      check(A.getMeshDiagnostics().submitted===3,'two seam chunks plus extracted piece');
      const oldPos=inst.pos.x;A.state.cutBoxData={inst,x0:0,x1:0,y0:0,y1:63,z0:0,z1:63};document.getElementById('btn-cut-extract').click();await idle();parity();check(inst.pos.x===oldPos+1,'origin-shift cut preserves world position');
      check(A.state.instances.reduce((n,i)=>n+i.schem.totalBlocks,0)===count,'shifted cut conserves blocks');
      A.getScene().render();return {worker:A.getMeshDiagnostics().usesWorker,instances:A.state.instances.length};
    });
    assert.equal(result.worker,!blocked);assert.equal(result.instances,3);assert.deepEqual(errors,[]);console.log('PASS localized browser edits/cuts/cancellation',blocked?'fallback':'worker');await page.close();
  }
  const page=await env.browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>localStorage.setItem('bloxdTools.settingsHintSeen','1'));
  await page.goto(env.base+'asset_placer.html');await page.waitForFunction(()=>!!window.appSelectionManager);
  await page.evaluate(()=>{
    const S=appSelectionManager,M=S.assetManager,B=BABYLON,check=(v,m)=>{if(!v)throw Error(m);};
    M.registerTemplate('regression',null,{blocks:[{x:8,y:0,z:2,id:1},{x:9,y:0,z:2,id:2},{x:8,y:1,z:2,id:3}]});
    const list=Array.from({length:12},(_,i)=>M.addInstance('regression',new B.Vector3(i*10,0,0),i*90));const shared=list[0].mesh.geometry;
    check(list.every(i=>i.mesh.geometry===shared),'shared geometry');
    const atlas=list[0].mesh.getVerticesData('uv5'),snapshot=Array.from(atlas);
    check(list.every(i=>i.mesh.getVerticesData('uv5')===atlas),'shared texture coordinates');
    const ghost=DragDropManager.prototype._createGhostMesh.call({},M.templates.regression);
    check(ghost.isVerticesDataPresent('uv5')&&ghost.material.pluginManager.getPlugin('BloxdAtlas'),'textured placement ghost');
    ghost.dispose(false,true);
    for(const [i,item]of list.entries()){item.mesh.scaling.set(1+i/10,1,2);item.mesh.setPivotPoint(new B.Vector3(i/10,0,0));item.mesh.computeWorldMatrix(true);S.selectInstance(item,true);check(item.mesh.edgesRenderer?.isEnabled,'individual highlight');S.deselect();check(!item.mesh.edgesRenderer.isEnabled,'deselect');}
    check(atlas.every((v,i)=>v===snapshot[i]),'transforms keep local atlas coordinates');
    check(list.filter(i=>!!i.mesh.edgesRenderer).length===1,'bounded cache');const last=list.at(-1);S.selectInstance(last,true);const edges=last.mesh.edgesRenderer;S.deselect();S.selectInstance(last,true);check(edges===last.mesh.edgesRenderer,'cache reused');
    last.mesh.makeGeometryUnique();S.deselect();S.selectInstance(last,true);check(edges!==last.mesh.edgesRenderer,'geometry identity invalidates');
    const positions=Float32Array.from(last.mesh.getVerticesData('position'),n=>n*1.1);last.mesh.setVerticesData('position',positions,true);const before=last.mesh.edgesRenderer;appScene.render();check(before!==last.mesh.edgesRenderer,'active geometry update invalidates');
    S.deselect();const mesh=list[3].mesh;mesh.computeWorldMatrix(true);const center=mesh.getBoundingInfo().boundingBox.centerWorld;
    const pick=appScene.pickWithRay(new B.Ray(center.add(new B.Vector3(0,100,0)),new B.Vector3(0,-1,0),200),m=>m===mesh);check(pick?.hit&&M.getInstanceByMesh(pick.pickedMesh)===list[3],'instance picking');
    const source=M.templates.regression;source.dispose();for(const item of list.slice(0,10))M.removeInstance(item.id);check(list[10].mesh.geometry===shared&&appScene.geometries.includes(shared),'deletion does not destroy sibling');
    S.selectInstance(last,true);M.removeInstance(last.id);appScene.render();S.deselect();check(!S._edgeCache,'deletion releases highlight cache');M.removeInstance(list[10].id);check(!appScene.geometries.includes(shared),'last owner releases geometry');appScene.render();
  });assert.deepEqual(errors,[]);console.log('PASS shared asset/browser transforms/picking/highlight/disposal');await page.close();
  return {schemRealWorker:true,schemFallback:true,assetSharingHighlightDisposal:true};
}
