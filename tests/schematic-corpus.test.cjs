// Corpus coverage uses the existing codec; the renderer migration must not alter bytes/coordinates.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const C=require('../schem_converter-core.js');
test('bundled schematics retain chunk IDs and coordinates through decode/encode/decode',()=>{
  const files=fs.readdirSync('schems').filter(f=>f.endsWith('.bloxdschem'));
  assert.ok(files.length>0);
  for(const filename of files) {
    const original=C.parseBloxdschemChunks(fs.readFileSync('schems/'+filename));
    assert.ok(original.totalBlocks>0,filename);
    const encoded=C.encodeSchem(original.name,original.chunks,original.size.x,original.size.y,original.size.z);
    const roundtrip=C.parseBloxdschemChunks(encoded);
    assert.deepEqual(roundtrip.size,original.size,filename);
    assert.equal(roundtrip.totalBlocks,original.totalBlocks,filename);
    assert.deepEqual(Object.keys(roundtrip.chunks).sort(),Object.keys(original.chunks).sort(),filename);
    for(const key of Object.keys(original.chunks)) assert.deepEqual(roundtrip.chunks[key],original.chunks[key],filename+' '+key);
    // encodeSchem's existing output origin is zero; raw source position is not
    // fed into the renderer or silently applied to raw chunk indices here.
    assert.deepEqual(roundtrip.pos,{x:0,y:0,z:0});
  }
});
