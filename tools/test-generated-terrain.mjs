// Optional generated-project integration: Python + NumPy are developer-only.
// npm tests already execute the standalone Python writer without NumPy.
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import C from '../schem_converter-core.js';
import P from '../chunk-policy.js';
const source=await fs.readFile('terrain_editor.js','utf8');
const start=source.indexOf('    exportPythonScript() {')+'    exportPythonScript() {'.length;
const end=source.indexOf('\n    getBlockId(',start);
const body=source.slice(start,end).replace(/\}\s*$/,'');
const generate=vm.runInNewContext('(function(){'+body+'})',{Date,Math,BloxdChunkPolicy:P});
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
