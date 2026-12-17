// Optional generated-project integration: Python + NumPy are developer-only.
// npm tests already execute the standalone Python writer without NumPy.
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import C from '../schem_converter-core.js';
import P from '../chunk-policy.js';
import O from '../terrain-ores.js';
const source=await fs.readFile('terrain_editor.js','utf8');
const start=source.indexOf('    exportPythonScript() {')+'    exportPythonScript() {'.length;
const end=source.indexOf('\n    getBlockId(',start);
const body=source.slice(start,end).replace(/\}\s*$/,'');
const generate=vm.runInNewContext('(function(){'+body+'})',{Date,Math,BloxdChunkPolicy:P,BloxdTerrainOres:O});
const writerStart=source.indexOf('        return `',source.indexOf('    getBloxdFormatPyContent()'))+'        return '.length;
const writerEnd=source.indexOf('`;\n    }',writerStart)+1;
const writer=vm.runInNewContext(source.slice(writerStart,writerEnd),{BloxdChunkPolicy:P});
await fs.mkdir('.cache',{recursive:true});
const directory=await fs.mkdtemp('.cache/terrain-python-');
await fs.writeFile(path.join(directory,'bloxd_format.py'),writer);
const generator={config:{seed:1,worldSizeX:33,worldSizeZ:33,baseY:0,seaLevel:0,minHeight:0,maxHeight:0,noiseScale:0.01,terrainIntensity:0,roughness:0,showWater:false},syncGridToCustomEdits(){},customEdits:new Map(),biomes:{plain:{blocks:['Stone']}}};
await fs.writeFile(path.join(directory,'generate_terrain.py'),generate.call(generator));
const env={...process.env};
if(env.PYTHONPATH)env.PYTHONPATH=env.PYTHONPATH.split(path.delimiter).map(p=>path.resolve(p)).join(path.delimiter);
execFileSync('python3',['generate_terrain.py'],{cwd:directory,env,stdio:'inherit'});
let total=0;
for(const name of await fs.readdir(directory))if(name.endsWith('.bloxdschem')){
 const parsed=C.parseBloxdschem(await fs.readFile(path.join(directory,name)));
 assert.deepEqual(parsed.size,{x:33,y:96,z:33});
 assert.ok(Math.ceil(parsed.size.x/32)*Math.ceil(parsed.size.y/32)*Math.ceil(parsed.size.z/32)<=200);
 for(const [key,id]of parsed.blocks){const [x,y,z]=key.split(',').map(Number);assert.ok(x>=0&&x<33&&z>=0&&z<33);assert.equal(y,32);assert.equal(id,28);total++;}
}
assert.equal(total,33*33);
console.log('PASS generated Python project: partial 33×33 edges, 1,089 exact blocks, bounded header');

// The selectable ore pipeline in the generated project uses NumPy arrays, not
// per-block Python callbacks. Validate that vectorization retains scalar parity.
const oreSettings={enabled:true,blocks:['Diamond Ore','Moonstone Ore'],abundance:100};
execFileSync('python3',['-c',O.pythonSource(oreSettings,-1)+`
import numpy as np
x=np.arange(-8,9)[:,None,None]
y=np.arange(-4,13)[None,:,None]
z=np.arange(-5,8)[None,None,:]
base=np.full((17,17,13),28,dtype=np.int32)
actual=apply_ores(base,x,y,z,20)
expected=np.array([ore_id(int(a),int(b),int(c),20,28) for a in range(-8,9) for b in range(-4,13) for c in range(-5,8)],dtype=np.int32).reshape(base.shape)
assert np.array_equal(actual,expected)
print('PASS Python vectorized ore sampler matches scalar sampler (negative coordinates/seed)')
`],{env,stdio:'inherit'});
const oreDirectory=await fs.mkdtemp('.cache/terrain-ore-python-');
await fs.writeFile(path.join(oreDirectory,'bloxd_format.py'),writer);
Object.assign(generator.config,{worldSizeX:16,worldSizeZ:16,minHeight:40,maxHeight:40,oreSettings});
await fs.writeFile(path.join(oreDirectory,'generate_terrain.py'),generate.call(generator));
execFileSync('python3',['generate_terrain.py'],{cwd:oreDirectory,env,stdio:'inherit'});
const oreMap=C.parseBloxdschem(await fs.readFile(path.join(oreDirectory,'custom_terrain.bloxdschem')));
assert.equal(oreMap.totalBlocks,16*16*41);let oreCount=0;const selected=new Set();
for(const [key,id]of oreMap.blocks){const y=Number(key.split(',')[1]);if(id===45||id===465){oreCount++;selected.add(id);assert.ok(y<=66,'minimum six-block cover');}else assert.ok(id===28||id===2);if(y===72)assert.equal(id,28);}
assert.ok(oreCount>100);assert.equal(selected.size,2);
console.log('PASS generated Python terrain contains only selected ores below protected surface');

// Overgrown grass is a real block ID, not an alias for the old Grass Block (4).
const grassDirectory=await fs.mkdtemp('.cache/terrain-grass-python-');
await fs.writeFile(path.join(grassDirectory,'bloxd_format.py'),writer);
Object.assign(generator.config,{worldSizeX:16,worldSizeZ:16,minHeight:0,maxHeight:0,oreSettings:{enabled:false}});
for(const palette of [['Overgrown Grass Block'],[]]){
 generator.biomes={plain:{blocks:palette}};
 await fs.writeFile(path.join(grassDirectory,'generate_terrain.py'),generate.call(generator));
 execFileSync('python3',['generate_terrain.py'],{cwd:grassDirectory,env,stdio:'inherit'});
 const raw=C.parseBloxdschem(await fs.readFile(path.join(grassDirectory,'custom_terrain.bloxdschem')));
 assert.ok(P.coveredCount(raw.size)<=200);assert.equal(raw.totalBlocks,256);
 for(const id of raw.blocks.values())assert.equal(id,3071);
}
console.log('PASS generated Python Overgrown Grass Block ID 3071, explicit and empty palettes');
