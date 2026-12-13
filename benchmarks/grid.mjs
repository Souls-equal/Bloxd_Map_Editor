import fs from 'node:fs/promises';
import {environment} from '../tools/browser-env.mjs';
const env=await environment(),results=[];
try {
  for(const mode of ['legacy','shader']) {
    const page=await env.browser.newPage();await page.goto(env.base+'benchmarks/index.html');
    results.push(await page.evaluate(async mode=>{
      const engine=new BABYLON.Engine(document.getElementById('view'),true,{preserveDrawingBuffer:true,stencil:true},true);engine.setSize(800,600);
      const scene=new BABYLON.Scene(engine);
      const camera=new BABYLON.FreeCamera('camera',new BABYLON.Vector3(80,50,-80),scene);camera.setTarget(new BABYLON.Vector3(30,10,30));
      new BABYLON.HemisphericLight('light',new BABYLON.Vector3(0,1,0),scene);
      const ground=BABYLON.MeshBuilder.CreateGround('ground',{width:300,height:300},scene);
      const groundMaterial=new BABYLON.StandardMaterial('ground',scene);groundMaterial.diffuseColor.set(0.18,0.18,0.18);ground.material=groundMaterial;
      let grid;
      if(mode==='legacy') {
        grid=BABYLON.MeshBuilder.CreateGround('grid',{width:300,height:300,subdivisions:300},scene);
        const mat=new BABYLON.StandardMaterial('grid',scene);mat.wireframe=true;mat.diffuseColor.set(0.3,0.3,0.3);grid.material=mat;grid.position.y=0.01;
      } else grid=BloxdVoxel.createReferenceGrid(BABYLON,scene);
      await scene.whenReadyAsync();const frame=()=>new Promise(r=>requestAnimationFrame(()=>{engine._drawCalls.fetchNewFrame();scene.render();r();}));
      for(let i=0;i<5;i++)await frame();
      const t=performance.now();for(let i=0;i<30;i++)await frame();
      const frameMs=(performance.now()-t)/30;
      const result={mode,frameMs,fps:1000/frameMs,gridGeometryTriangles:grid.getTotalIndices()/3,drawCalls:engine._drawCalls.current};
      scene.dispose();engine.dispose();return result;
    },mode));await page.close();console.log(results.at(-1));
  }
  await fs.writeFile('benchmarks/results/grid.json',JSON.stringify({date:new Date().toISOString(),browser:env.browser.version(),warmupFrames:5,frames:30,viewport:[800,600],results},null,2)+'\n');
} finally {await env.close();}
