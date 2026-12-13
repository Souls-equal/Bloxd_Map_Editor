if(process.argv.includes('--advanced')) { await import('./advanced-runner.mjs'); } else {
// Exercises the actual Schem Placer queue, not only the synchronous meshing kernel.
const fs=await import('node:fs/promises');
const {environment}=await import('../tools/browser-env.mjs');
const env=await environment(),results=[];
try {
  for(const blockedWorker of [false,true]) for(const size of [0,1,2,3]) {
    const page=await env.browser.newPage({viewport:{width:1000,height:800}});
    page.setDefaultTimeout(60000);
    await page.addInitScript(()=>localStorage.setItem('bloxdTools.settingsHintSeen','1'));
    if(blockedWorker)await page.route('**/voxel-worker.js',r=>r.abort());
    const navigationStart=performance.now();
    await page.goto(env.base+'schem_placer.html');
    await page.waitForFunction(()=>window.SchemPlacerBabylon?.state);
    const pageLoadMs=performance.now()-navigationStart;
    await page.addScriptTag({url:env.base+'benchmarks/fixtures.js'});
    const result=await page.evaluate(async({size,blockedWorker})=>{
      const fixtureStart=performance.now();
      const data=BenchmarkFixtures.fixture(size);
      const fixtureMs=performance.now()-fixtureStart;
      const [x,y,z]=data.dimensions;
      const expected=[36,144,576,1392][size];
      let heartbeat=0,maxHeartbeatGapMs=0,previous=performance.now();
      const timer=setInterval(()=>{const now=performance.now();maxHeartbeatGapMs=Math.max(maxHeartbeatGapMs,now-previous);previous=now;heartbeat++;},10);
      const start=performance.now();
      const {group}=SchemPlacerBabylon.buildSchemMesh({blocks:data.chunks,totalBlocks:data.storedVoxels,size:{x,y,z}});
      await new Promise(resolve=>{
        const check=()=>{
          if(group.getChildMeshes().reduce((n,m)=>n+m.getTotalIndices(),0)===expected)resolve();
          else requestAnimationFrame(check);
        };check();
      });
      const buildWallMs=performance.now()-start;clearInterval(timer);
      const meshes=group.getChildMeshes(),materials=new Set(meshes.map(m=>m.material).filter(Boolean));
      const result={size,blockedWorker,fixtureMs,storedVoxels:data.storedVoxels,buildWallMs,heartbeat,maxHeartbeatGapMs,sceneObjectsInGroup:meshes.length,nonemptyChunkMeshes:meshes.filter(m=>m.getTotalIndices()>0).length,materials:materials.size,triangles:meshes.reduce((n,m)=>n+m.getTotalIndices()/3,0)};
      group.dispose();return result;
    },{size,blockedWorker});
    result.pageLoadMs=pageLoadMs;
    results.push(result);console.log(result);await page.close();
  }
  await fs.writeFile('benchmarks/results/application.json',JSON.stringify({date:new Date().toISOString(),browser:env.browser.version(),results},null,2)+'\n');
} finally {await env.close();}

}
