const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const B=require('../terrain_editor_babylon.min.js');
const core=fs.readFileSync('generated/voxel.js','utf8');
const schemSource=fs.readFileSync('schem_placer.js','utf8');
function context(){const c={console,performance,setTimeout,clearTimeout,queueMicrotask:()=>{},BABYLON:B,Int32Array,Float32Array,Uint16Array,Uint32Array,Map,Set};c.window=c;vm.createContext(c);vm.runInContext(core,c);return c;}
function renderer(worker=true){
  const c=context(),V=c.BloxdVoxel;
  class ControlledMesher {
    usesWorker=worker; pending=null; submitted=[]; cancelled=0;
    mesh(chunks,key,done){assert.equal(this.pending,null,'one request in flight');this.submitted.push(key);const geometry=V.meshChunk(chunks,key);if(worker)this.pending=()=>done(geometry);else done(geometry);return true;}
    finish(){const done=this.pending;this.pending=null;done();}
    cancel(){this.cancelled++;this.pending=null;}
  }
  c.BloxdVoxel={...V,MesherClient:ControlledMesher};
  const source=schemSource.split('/* ═══ main schem placer ═══ */')[0].replace('getScene:()=>scene', '__test:{setScene(v){scene=v},pump:_processMeshBuildQueue,client:_chunkMesher},getScene:()=>scene');
  vm.runInContext(source,c);
  const engine=new B.NullEngine(),scene=new B.Scene(engine),A=c.SchemPlacerBabylon;A.__test.setScene(scene);
  function drain(){let count=0;do{A.__test.pump(1000);if(A.__test.client.pending)A.__test.client.finish();assert.ok(count++<300);}while(A.getMeshDiagnostics().queuedChunks);}
  function instance(chunks){const schem={blocks:chunks,totalBlocks:1,size:{x:64,y:64,z:64},aabb:{minX:0,minY:0,minZ:0,maxX:63,maxY:63,maxZ:63}};const inst={id:1,schem,pos:{x:0,y:0,z:0}};A.rebuildInstanceMesh(inst);return inst;}
  function parity(inst){for(const mesh of inst.group.getChildMeshes()){if(!mesh.geometry)continue;const key=mesh.name.split('_').at(-1);const expected=V.meshChunk(inst.schem.blocks,key);for(const [kind,field]of [['position','positions'],['normal','normals']])assert.deepEqual(Array.from(mesh.getVerticesData(kind)),Array.from(expected[field]),key+' '+field);assert.deepEqual(Array.from(mesh.getIndices()),Array.from(expected.indices),key+' indices');}}
  return {c,V,A,scene,engine,drain,instance,parity};
}
for(const worker of [true,false])test(`localized interior/face/edge/corner placement, removal and recolor; worker=${worker}`,()=>{
  const r=renderer(worker),{V,A}=r;
  try{
    const chunks=new Map();for(let x=0;x<2;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)chunks.set(`${x},${y},${z}`,new Int32Array(32768).fill(1));
    const inst=r.instance(chunks);r.drain();
    for(const [p,expectedJobs]of [[[1,1,1],1],[[31,1,1],2],[[31,31,1],3],[[31,31,31],4]]){
      for(const id of [0,2,3]){const dirty=V.setVoxel(chunks,...p,id);A.setMeshProfiling(true);A.updateInstanceChunks(inst,dirty);r.drain();assert.equal(A.getMeshDiagnostics().submitted,id===3?1:expectedJobs);r.parity(inst);}
    }
    assert.equal(V.setVoxel(chunks,31,31,31,3).length,0);
    // Restoring the voxel value (an inverse edit) restores geometry as well.
    A.updateInstanceChunks(inst,V.setVoxel(chunks,31,31,31,1));r.drain();r.parity(inst);
    // Unload and reload: no ghost geometry, new children retain picking metadata.
    chunks.delete('1,0,0');A.updateInstanceChunks(inst,['1,0,0','0,0,0','1,1,0','1,0,1']);r.drain();r.parity(inst);
    assert.ok(!inst.group.getChildMeshes().some(m=>m.name.endsWith('_1,0,0')));
    chunks.set('1,0,0',new Int32Array(32768).fill(1));A.updateInstanceChunks(inst,['1,0,0','0,0,0','1,1,0','1,0,1']);r.drain();r.parity(inst);
    assert.ok(inst.group.getChildMeshes().every(m=>m.metadata.instanceId===1));
  }finally{r.engine.dispose();}
});
test('in-flight stale results, rapid edits, coalescing, cancellation and 64-chunk scope',()=>{
  const r=renderer(),{V,A}=r;try{
    const chunks=new Map();for(let x=0;x<64;x++){const a=new Int32Array(32768);a[0]=1;chunks.set(`${x},0,0`,a);}
    const inst=r.instance(chunks);r.drain();A.setMeshProfiling(true);
    const original=inst.group.getChildMeshes().find(m=>m.name.endsWith('_0,0,0')).geometry;
    A.updateInstanceChunks(inst,V.setVoxel(chunks,1,1,1,2));A.__test.pump(1000);
    for(let i=0;i<20;i++)A.updateInstanceChunks(inst,V.setVoxel(chunks,1,1,1,i%2?3:4));
    A.__test.client.finish();assert.equal(inst.group.getChildMeshes().find(m=>m.name.endsWith('_0,0,0')).geometry,original,'stale upload rejected');
    r.drain();assert.equal(A.getMeshDiagnostics().submitted,2,'one stale snapshot plus one coalesced replacement');r.parity(inst);
    A.updateInstanceChunks(inst,V.setVoxel(chunks,1,1,1,0));A.__test.pump(1000);
    const oldGroup=inst.group,late=A.__test.client.pending;
    A.rebuildInstanceMesh(inst);A.__test.pump(1000);assert.equal(A.__test.client.cancelled,1);late();r.drain();
    assert.ok(oldGroup.isDisposed());r.parity(inst);
    A.setMeshProfiling(true);A.updateInstanceChunks(inst,V.setVoxel(chunks,1,1,1,9));r.drain();assert.equal(A.getMeshDiagnostics().submitted,1);
  }finally{r.engine.dispose();}
});
test('cut extraction, boundary dirtiness and normalization preserve data/coordinates and zero-origin arrays',()=>{
  const c=context(),V=c.BloxdVoxel;
  vm.runInContext('const CHUNK=32,CHUNK_VOL=32768,AIR_ID=0;'+schemSource.slice(schemSource.indexOf('function extractSubSchem'),schemSource.indexOf('/* =====================================================\n   INSTANCE MANAGEMENT')),c);
  const blocks=new Map();for(const p of [[0,0,0],[31,1,1],[32,1,1],[63,2,2]])V.setVoxel(blocks,...p,2);
  const schem={name:'cut',blocks},array=blocks.get('0,0,0'),dirty=new Set();
  const sub=c.extractSubSchem(schem,{minX:31,minY:1,minZ:1,maxX:31,maxY:1,maxZ:1},true,dirty);
  assert.equal(sub.totalBlocks,1);assert.equal(V.getVoxel(sub.blocks,0,0,0),2);assert.equal(V.getVoxel(blocks,31,1,1),0);
  assert.deepEqual([...dirty].sort(),['0,0,0','1,0,0']);
  assert.equal(c.renormalizeSchem(schem).x,0);assert.equal(schem.blocks,blocks);assert.equal(blocks.get('0,0,0'),array);
  const shifted={name:'shift',blocks:new Map()};V.setVoxel(shifted.blocks,33,4,7,8);const offset=c.renormalizeSchem(shifted);
  assert.deepEqual([offset.x,offset.y,offset.z],[33,4,7]);assert.equal(V.getVoxel(shifted.blocks,0,0,0),8);
  const copy=c.extractSubSchem(shifted,{minX:0,minY:0,minZ:0,maxX:0,maxY:0,maxZ:0},false,new Set());assert.equal(copy.totalBlocks,1);assert.equal(V.getVoxel(shifted.blocks,0,0,0),8);
});
function assets(){const c=context();vm.runInContext(fs.readFileSync('asset_placer-core.js','utf8'),c);const engine=new B.NullEngine(),scene=new B.Scene(engine);new B.FreeCamera('camera',new B.Vector3(0,10,-10),scene);return {c,engine,scene};}
test('asset geometry sharing, legacy pivot parity, independent transforms, picking and disposal',()=>{
  const {c,engine,scene}=assets();try{
    const source=B.MeshBuilder.CreateBox('template',{size:4},scene);source.position.set(0,0,0);source.bakeTransformIntoVertices(B.Matrix.Translation(8,2,-4));
    const instances=Array.from({length:12},(_,i)=>new c.AssetInstance(i,'test',source,scene));
    assert.equal(new Set(instances.map(i=>i.mesh.geometry)).size,1);const shared=instances[0].mesh.geometry;
    const legacy=source.clone('legacy');c.recenterMeshHorizontal(legacy);
    assert.deepEqual(Array.from(instances[0].mesh.getVerticesData('position')),Array.from(legacy.getVerticesData('position')));
    for(const [i,item]of instances.entries()){item.setPosition(i*10,i,0);item.setRotation(i*90);item.mesh.scaling.set(1+i/10,1,2);item.mesh.setPivotPoint(new B.Vector3(i/10,0,0));item.mesh.computeWorldMatrix(true);assert.equal(item.mesh.geometry,shared);assert.equal(item.mesh.metadata.assetInstanceId,i);}
    assert.notDeepEqual(instances[0].mesh.getWorldMatrix().asArray(),instances[1].mesh.getWorldMatrix().asArray());
    const target=instances[2].mesh,targetCenter=target.getBoundingInfo().boundingBox.centerWorld;
    assert.equal(scene.pickWithRay(new B.Ray(targetCenter.add(new B.Vector3(0,100,0)),new B.Vector3(0,-1,0),200),m=>m===target).pickedMesh,target);
    source.dispose();assert.ok(scene.geometries.includes(shared),'template disposal preserves live clones');
    for(const item of instances.slice(0,-1))item.dispose();assert.equal(instances.at(-1).mesh.geometry,shared);assert.ok(scene.geometries.includes(shared));
    instances.at(-1).dispose();assert.ok(!scene.geometries.includes(shared),'last owner releases shared geometry');legacy.dispose();
  }finally{engine.dispose();}
});
test('centered template invalidates on source updates without mutating existing instances',()=>{
  const {c,engine,scene}=assets();try{
    const source=B.MeshBuilder.CreateBox('source',{size:2,updatable:true},scene),a=new c.AssetInstance(1,'a',source,scene),old=a.mesh.geometry;
    const positions=Float32Array.from(source.getVerticesData('position'),n=>n*2);source.updateVerticesData('position',positions,true);
    const b=new c.AssetInstance(2,'a',source,scene);assert.notEqual(b.mesh.geometry,old);assert.equal(a.mesh.geometry,old);assert.equal(b._centerOffset.x,0);
    const replacement=B.MeshBuilder.CreateBox('replacement',{size:5},scene);replacement.geometry.applyToMesh(source);
    const d=new c.AssetInstance(3,'a',source,scene);assert.notEqual(d.mesh.geometry,b.mesh.geometry);a.dispose();b.dispose();d.dispose();source.dispose();replacement.dispose();
  }finally{engine.dispose();}
});
test('one-entry highlight reuse, in-place/identity invalidation, visual state and deletion cleanup',()=>{
  const {c,engine,scene}=assets();try{
    // Use real production methods without installing unrelated input/gizmo UI.
    const selection=Object.create(c.SelectionManager.prototype);selection.scene=scene;
    const a=B.MeshBuilder.CreateBox('a',{size:2,updatable:true},scene),b=a.clone('b');
    selection._highlightMesh(a);const first=a.edgesRenderer;assert.ok(first.isEnabled);
    selection._clearHighlight(a);assert.equal(first.isEnabled,false);selection._highlightMesh(a);assert.equal(a.edgesRenderer,first);
    const positions=Float32Array.from(a.getVerticesData('position'),n=>n*1.5);a.updateVerticesData('position',positions,true);
    scene.onBeforeRenderObservable.notifyObservers(scene);assert.notEqual(a.edgesRenderer,first);assert.equal(a.edgesRenderer.isEnabled,true);
    const indexed=a.edgesRenderer;a.setIndices(a.getIndices().slice(0,-6));scene.onBeforeRenderObservable.notifyObservers(scene);assert.notEqual(a.edgesRenderer,indexed,'index updates invalidate edges');
    const second=a.edgesRenderer;a.makeGeometryUnique();selection._clearHighlight(a);selection._highlightMesh(a);assert.notEqual(a.edgesRenderer,second);
    selection._highlightMesh(b);assert.equal(a.edgesRenderer,null);assert.ok(b.edgesRenderer);
    for(let i=0;i<8;i++){selection._clearHighlight(b);selection._highlightMesh(b);}assert.equal(scene.onBeforeRenderObservable.observers.filter(o=>!o._willBeUnregistered).length,1);
    b.dispose();assert.equal(selection._edgeCache,null);assert.equal(scene.onBeforeRenderObservable.observers.filter(o=>!o._willBeUnregistered).length,0);a.dispose();
  }finally{engine.dispose();}
});
test('static voxel clone fast path preserves full-clone bounds/pivots/transforms without position expansion',()=>{
  const {c,engine,scene}=assets();try{
    const source=c.createMeshFromSchem(scene,{blocks:[{x:5,y:0,z:-3,id:1},{x:6,y:1,z:-3,id:2}]});
    source.rotationQuaternion=B.Quaternion.RotationYawPitchRoll(.2,.1,0);source.scaling.set(2,1,3);source.setPivotPoint(new B.Vector3(.7,0,-.2));
    const a=new c.AssetInstance(1,'fast',source,scene),centered=source._bloxdCenteredTemplate.mesh;
    const full=centered.clone('reference');full.position.set(9,3,4);full.rotation.y=Math.PI/2;full.scaling.set(1.2,2,.7);full.computeWorldMatrix(true);
    // Geometry is never read back/expanded merely to create another instance.
    const getData=centered.geometry.getVerticesData;centered.geometry.getVerticesData=()=>{throw Error('unexpected vertex expansion');};
    let b;try{b=new c.AssetInstance(2,'fast',source,scene);}finally{centered.geometry.getVerticesData=getData;}
    b.setPosition(9,3,4);b.setRotation(90);b.mesh.scaling.set(1.2,2,.7);b.mesh.computeWorldMatrix(true);
    assert.equal(a.mesh.geometry,b.mesh.geometry);
    assert.deepEqual(b.mesh.getPivotMatrix().asArray(),full.getPivotMatrix().asArray());
    assert.deepEqual(b.mesh.getWorldMatrix().asArray(),full.getWorldMatrix().asArray());
    assert.deepEqual(b.mesh.getBoundingInfo().boundingBox.minimumWorld.asArray(),full.getBoundingInfo().boundingBox.minimumWorld.asArray());
    assert.deepEqual(b.mesh.getBoundingInfo().boundingBox.maximumWorld.asArray(),full.getBoundingInfo().boundingBox.maximumWorld.asArray());
  }finally{engine.dispose();}
});
