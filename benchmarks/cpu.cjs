// Each case runs in a fresh process; --expose-gc controls retained-heap readings.
const fs = require('node:fs');
const vm = require('node:vm');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
if (!process.argv.includes('--case')) {
    const mode = process.argv[2] || 'legacy';
    const results = [];
    for (const pattern of ['solid', 'colors', 'checker']) for (let size = 0; size < 4; size++) {
        if (pattern !== 'solid' && size > 1) continue; // fragmented output can exceed practical browser memory
        const p = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=2304', __filename, '--case', mode, String(size), pattern], { encoding: 'utf8', timeout: 120000 });
        if (p.status !== 0) { results.push({size, pattern, error: p.stderr || p.signal}); continue; }
        results.push(JSON.parse(p.stdout));
    }
    const report = { date: new Date().toISOString(), mode, node: process.version, cpu: os.cpus()[0].model, logicalCPUs: os.cpus().length, platform: `${os.platform()} ${os.arch()}`, results };
    fs.mkdirSync('benchmarks/results', { recursive: true });
    fs.writeFileSync(`benchmarks/results/${mode}-cpu.json`, JSON.stringify(report, null, 2)+'\n');
    console.table(results);
    process.exit(0);
}
const mode = process.argv[3], size = +process.argv[4], pattern = process.argv[5];
require('./fixtures.js');
const B = require('../terrain_editor_babylon.min.js');
const C = require('../schem_converter-core.js');
const ctx = { CHUNK: 32, AIR_ID: 0, _meshCubeData: B.VertexData.CreateBox({size:1}) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('benchmarks/legacy-append.js', 'utf8'), ctx);
if (mode !== 'legacy') vm.runInThisContext(fs.readFileSync('generated/voxel.js', 'utf8'));
global.gc();
const startMem = process.memoryUsage();
let t = performance.now();
const data = BenchmarkFixtures.fixture(size, pattern);
const fixtureMs = performance.now()-t;
// Real project codec, same input for both implementations; this is not network loading time.
const chunkObject = Object.fromEntries(data.chunks);
t = performance.now();
const encoded = C.encodeChunkParts(chunkObject, ...data.dimensions, 'benchmark', [{ minX:0, minZ:0, maxX:Math.ceil(data.dimensions[0]/32)-1, maxZ:Math.ceil(data.dimensions[2]/32)-1 }]);
const encodeMs = performance.now()-t;
// Parts API semantics are covered by the application's existing tests.
let parseMs = null;
if (encoded.length) { t = performance.now(); C.parseBloxdschemChunks(encoded[0].bytes); parseMs = performance.now()-t; }
const colorFn = () => ({r:0.5,g:0.7,b:0.3});
t = performance.now();
let triangles = 0, geometryBytes = 0, visibleVoxels = mode === 'legacy' ? 0 : null, remeshMs;
const retained = [];
if (mode === 'legacy') {
    const job = { allP:[], allI:[], allN:[], allC:[], vo:0, totalBlocks:0, colorFn };
    for (const [key, arr] of data.chunks) ctx._meshBuildAppendChunk(job,key,arr);
    // Same final conversion as _meshBuildApply. Intermediate repeated uploads excluded.
    retained.push(new Float32Array(job.allP),new Uint32Array(job.allI),new Float32Array(job.allN),new Float32Array(job.allC),job);
    triangles = job.allI.length/3; visibleVoxels = job.vo/24;
    geometryBytes = (job.allP.length+job.allI.length+job.allN.length+job.allC.length)*4;
    const e = performance.now(); const [key, arr] = data.chunks.entries().next().value;
    ctx._meshBuildAppendChunk({allP:[],allI:[],allN:[],allC:[],vo:0,totalBlocks:0,colorFn},key,arr); remeshMs = performance.now()-e;
} else {
    for (const key of data.chunks.keys()) {
        const mesh = BloxdVoxel.meshChunk(data.chunks,key);
        const colors = BloxdVoxel.colorize(mesh.blockIds,colorFn);
        retained.push({mesh,colors}); triangles += mesh.indices.length/3;
        geometryBytes += mesh.positions.byteLength+mesh.normals.byteLength+mesh.indices.byteLength+colors.byteLength;
    }
    const e = performance.now(); BloxdVoxel.meshChunk(data.chunks,data.chunks.keys().next().value); remeshMs = performance.now()-e;
}
const geometryAndSampleRemeshMs = performance.now()-t;
const peak = process.memoryUsage(); global.gc(); const mem = process.memoryUsage();
console.log(JSON.stringify({size,pattern,storedVoxels:data.storedVoxels,chunks:data.chunks.size,voxelBytes:data.voxelBytes,fixtureMs,encodeMs,parseMs,geometryMs:geometryAndSampleRemeshMs-remeshMs,sampleChunkRemeshMs:remeshMs,triangles,legacyEmittedCubeVoxels:visibleVoxels,geometryBytes,heapDeltaBytes:mem.heapUsed-startMem.heapUsed,arrayBufferDeltaBytes:mem.arrayBuffers-startMem.arrayBuffers,preGCHeapBytes:peak.heapUsed,rssBytes:mem.rss}));
// Keep output buffers alive through the memory sample.
if (!retained.length) throw new Error('No geometry');
