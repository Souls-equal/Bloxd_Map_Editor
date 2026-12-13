const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const B=require('../terrain_editor_babylon.min.js');
function setup(){
 const engine=new B.NullEngine(),scene=new B.Scene(engine);let clock=0;
 const c={BABYLON:B,Int32Array,Float32Array,Uint32Array,Map,performance:{now:()=>++clock}};c.window=c;vm.createContext(c);
 const source=fs.readFileSync('schem_splitter.js','utf8'),a=source.indexOf('let _hlMesh='),b=source.indexOf('// Sélectionne une unité',a);
 // Use a single context for the renderer and its lexical state.
 c.sceneArg=scene;
 vm.runInContext(`let previewMesh=null,_needsRender=false;const scene=sceneArg;const camera=new BABYLON.FreeCamera('test',new BABYLON.Vector3(0,4,-8),scene);const blockColor=id=>id===1?0xff0000:0x00ff00;let currentVoxels=null,currentUnits=null;`+source.slice(a,b)+`;window.api={render(v,u,h){currentVoxels=v;currentUnits=u;renderPreview(v,u,h)},step:_processPreviewQueue,highlight:applyHighlight,get mesh(){return previewMesh},get job(){return _previewJob},get units(){return _hlVUnit}};`,c);
 function drain(){let calls=0;while(c.api.job){const before=c.api.mesh.getTotalVertices();c.api.step(0);assert.ok(calls++<2000);assert.ok(c.api.mesh.getTotalVertices()>=before);}return calls;}
 return {engine,scene,c,api:c.api,drain};
}
function voxels(points){const set=new Map(points.map(([x,y,z,id])=>[`${x},${y},${z}`,id]));return {set,extent:{minX:-10,minY:-10,minZ:-10,maxX:50,maxY:50,maxZ:50}};}
function reference(vox,units){
 const cube=B.VertexData.CreateBox({size:.95}),P=[],N=[],I=[],C=[],U=[];let base=0;
 for(const[k,id]of vox.set){const p=k.split(',').map(Number);if([[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].every(d=>vox.set.has(p.map((n,i)=>n+d[i]).join(','))))continue;
  const unit=units?units.findIndex(u=>u.blocks.some(b=>[b.x,b.y,b.z].join(',')===k)):-1;
  const col=unit>=0?B.Color3.FromHSV(unit*137.5%360,.6,.9):id===1?new B.Color3(1,0,0):new B.Color3(0,1,0);
  for(let i=0;i<cube.positions.length;i++)P.push(cube.positions[i]+p[i%3]);N.push(...cube.normals);I.push(...cube.indices.map(i=>i+base));for(let i=0;i<24;i++){C.push(col.r,col.g,col.b,1);U.push(unit);}base+=24;
 }return {P:Array.from(new Float32Array(P)),N:Array.from(new Float32Array(N)),I,C:Array.from(new Float32Array(C)),U};
}
test('Splitter phased preview exactly preserves legacy cubes, order, colors, normals, indices and unit ownership',()=>{
 const r=setup();try{
  const points=[];for(let x=0;x<8;x++)for(let y=0;y<8;y++)for(let z=0;z<8;z++)points.push([x,y,z,(x+y+z)%2?1:2]);points.push([-3,1,-2,2],[32,0,31,1]);
  const v=voxels(points),units=[{blocks:points.filter(p=>p[0]<4).map(([x,y,z])=>({x,y,z}))},{blocks:points.filter(p=>p[0]>=4).map(([x,y,z])=>({x,y,z}))}];
  const expected=reference(v,units);r.api.render(v,units);assert.equal(r.api.job.phase,'scan');assert.equal(r.api.job.allP,undefined,'no volume-sized staging before visibility scan');r.drain();
  assert.deepEqual(Array.from(r.api.mesh.getVerticesData('position')),expected.P);assert.deepEqual(Array.from(r.api.mesh.getVerticesData('normal')),expected.N);assert.deepEqual(Array.from(r.api.mesh.getVerticesData('color')),expected.C);assert.deepEqual(Array.from(r.api.mesh.getIndices()),expected.I);assert.deepEqual(Array.from(r.api.units),expected.U);
  assert.equal(r.api.mesh.getVerticesData('position').buffer.byteLength,expected.P.length*4,'capacity matches emitted cubes, without enclosed tail');
  r.api.highlight(1);const highlighted=r.api.mesh.getVerticesData('color');for(let i=0;i<expected.U.length;i++)assert.ok(Math.abs(highlighted[i*4]-expected.C[i*4]*(expected.U[i]===1?1:.14))<1e-6);
  r.api.highlight(null);assert.deepEqual(Array.from(r.api.mesh.getVerticesData('color')),expected.C);
  const ray=new B.Ray(new B.Vector3(-3,100,-2),new B.Vector3(0,-1,0),200);r.api.mesh.computeWorldMatrix(true);assert.equal(r.scene.pickWithRay(ray,m=>m===r.api.mesh).pickedMesh,r.api.mesh);
 }finally{r.engine.dispose();}
});
test('Splitter scan/build cancellation and repeated previews release only owned materials; upload bounded per slice',()=>{
 const r=setup();try{
  const points=[];for(let x=0;x<50;x++)for(let y=0;y<40;y++)for(let z=0;z<50;z++)points.push([x,y,z,1]);const dense=voxels(points),small=voxels([[0,0,0,1]]);
  const unrelated=new B.StandardMaterial('unrelated',r.scene);
  r.api.render(dense);r.api.step(0);assert.equal(r.api.job.cursor,512,'scan yields cooperatively before allocating staging');const scanning=r.api.mesh;r.api.render(small);assert.ok(scanning.isDisposed());r.drain();assert.equal(r.scene.materials.length,2);
  for(let i=0;i<5;i++){r.api.render(small);r.drain();assert.equal(r.scene.materials.length,2);assert.ok(r.scene.materials.includes(unrelated));}
  r.api.render(dense);while(r.api.job.phase==='scan')r.api.step(0);assert.equal(r.api.job.allP.length,(100000-48*38*48)*72);r.api.step(0);const building=r.api.mesh;r.api.render(small);assert.ok(building.isDisposed());r.drain();assert.equal(r.scene.materials.length,2);
  // One call with ample budget performs a single final upload, not one per 512.
  r.api.render(dense);let uploads=0;const apply=B.VertexData.prototype.applyToMesh;B.VertexData.prototype.applyToMesh=function(...args){uploads++;return apply.apply(this,args);};try{r.api.step(Infinity);}finally{B.VertexData.prototype.applyToMesh=apply;}
  assert.equal(r.api.job,null);assert.equal(uploads,1);assert.equal(r.api.mesh.getVerticesData('position').buffer.byteLength,(100000-48*38*48)*72*4);
  r.api.render(voxels([]));assert.equal(r.api.job,null);assert.equal(r.scene.materials.length,1,'empty replacement releases preview but not unrelated owner');
 }finally{r.engine.dispose();}
});
test('Converter clearPreview disposes its private material without disposing unrelated scene resources',()=>{
 const engine=new B.NullEngine(),scene=new B.Scene(engine);try{
  const source=fs.readFileSync('schem_converter.js','utf8'),start=source.indexOf('function clearPreview()'),end=source.indexOf('\nfunction countBloxdChunks',start);
  const c={};vm.createContext(c);vm.runInContext('let previewMesh=null,buildJob=null,currentPreviewResult=null;'+source.slice(start,end)+';this.set=m=>{previewMesh=m;buildJob={};currentPreviewResult={}};this.clear=clearPreview;',c);
  const unrelated=new B.StandardMaterial('unrelated',scene);for(let i=0;i<8;i++){const mesh=B.MeshBuilder.CreateBox('preview',{},scene);mesh.material=new B.StandardMaterial('owned',scene);c.set(mesh);c.clear();assert.equal(scene.materials.length,1);assert.ok(scene.materials.includes(unrelated));}
 }finally{engine.dispose();}
});
