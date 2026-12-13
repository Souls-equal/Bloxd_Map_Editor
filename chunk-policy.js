/** Shared schema-0 chunk export policy (browser + Node, no DOM/renderer dependency).
 * Chunks are explicit Avro array entries, NOT implicit bounding-box cells.
 * A missing chunk means no stored block data; only ID 0 is air.
 */
(function (global) {
'use strict';
const CHUNK = 32, CHUNK_VOL = 32768, MAX_CHUNKS_PER_FILE = 200;
function entries(chunks) { return chunks instanceof Map ? chunks.entries() : Object.entries(chunks || {}); }
function meaningful(arr) {
    if (!arr || arr.length !== CHUNK_VOL) throw new Error('Expected a complete 32³ chunk');
    for (let i = 0; i < arr.length; i++) if (arr[i] !== 0) return true;
    return false;
}
function occupied(chunks) {
    const result = [];
    for (const [key, data] of entries(chunks)) {
        if (!meaningful(data)) continue;
        const pos = key.split(',').map(Number);
        if (pos.length !== 3 || pos.join(',') !== key || pos.some(n => !Number.isSafeInteger(n) || Math.abs(n) > 0x3ffffff)) throw new Error('Invalid chunk coordinates: ' + key);
        result.push({key, pos, data});
    }
    // Numeric order, not lexicographic ("10" before "2"). Spatial order affects
    // convenience only: every entry costs one slot, so ceil(N/200) is optimal.
    result.sort((a,b) => a.pos[0]-b.pos[0] || a.pos[2]-b.pos[2] || a.pos[1]-b.pos[1]);
    return result;
}
function count(chunks) { let n=0; for (const [,arr] of entries(chunks)) if (meaningful(arr)) n++; return n; }
function uvar(n) { n = n >>> 0; const a=[]; do {let b=n&127;n=Math.floor(n/128);a.push(b|(n?128:0));} while(n); return Uint8Array.from(a); }
function avro(n) { if (!Number.isInteger(n) || n < -2147483648 || n > 2147483647) throw new Error('Avro int out of range'); return uvar(n < 0 ? -n*2-1 : n*2); }
function concat(parts) { const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out; }
function bytes(b) { return concat([avro(b.length),b]); }
function string(s) { return bytes(new TextEncoder().encode(s)); }
function rle(data) {
    const parts=[];let at=0;
    while(at<data.length){let end=at+1;while(end<data.length&&data[end]===data[at])end++;parts.push(uvar(end-at),uvar(data[at]));at=end;}
    return concat(parts);
}
function dimensions(size) {
    const s = ['x','y','z'].map(k=>size[k]);
    if(s.some(n=>!Number.isInteger(n)||n<0||n>2147483647))throw new Error('Invalid schematic dimensions');
    return s;
}
function validateRecord(rec,s) {
    const base=rec.pos.map(n=>n*CHUNK);
    if(base.some((n,j)=>n<0||n>=s[j]))throw new Error('Chunk outside schematic dimensions');
    if(rec.data&&base.some((n,j)=>n+CHUNK>s[j]))for(let i=0;i<CHUNK_VOL;i++)if(rec.data[i]!==0&&
        (base[0]+(i>>10)>=s[0]||base[1]+((i>>5)&31)>=s[1]||base[2]+(i&31)>=s[2]))throw new Error('Meaningful block outside schematic dimensions');
}
function encodeRecords(name, records, size) {
    if(records.length>MAX_CHUNKS_PER_FILE)throw new Error('Schematic exceeds '+MAX_CHUNKS_PER_FILE+' meaningful chunks; use buildOutputs');
    const s=dimensions(size);
    const parts=[new Uint8Array(4),string(name),avro(0),avro(0),avro(0),...s.map(avro)];
    // An empty Avro array is a SINGLE zero, not count=0 followed by terminator.
    if(records.length){parts.push(avro(records.length));for(const rec of records){validateRecord(rec,s);parts.push(...rec.pos.map(avro),bytes(rec.encoded || rle(rec.data)));}}
    parts.push(avro(0));return concat(parts);
}
function encodeSchem(name, chunks, x,y,z) {
    const records=occupied(chunks);
    if(records.some(r=>r.pos.some(n=>n<0)))throw new Error('Negative local chunk coordinate; use buildOutputs for placement offsets');
    return encodeRecords(name,records,{x,y,z});
}
function plan(chunks, size, limit=MAX_CHUNKS_PER_FILE) {
    if(!Number.isInteger(limit)||limit<1||limit>MAX_CHUNKS_PER_FILE)throw new Error('Invalid chunk limit');
    const records=occupied(chunks),s=dimensions(size),offset=[0,0,0],max=[...s];
    for(const r of records)for(let j=0;j<3;j++){offset[j]=Math.min(offset[j],r.pos[j]*CHUNK);if(r.pos[j]*CHUNK>=s[j])max[j]=Math.max(max[j],(r.pos[j]+1)*CHUNK);}
    // One common aligned origin for ALL parts: no compaction of relative gaps,
    // no Y-column restriction, no overlapping chunk ownership between parts.
    const outSize={x:max[0]-offset[0],y:max[1]-offset[1],z:max[2]-offset[2]};dimensions(outSize);
    const groups=[];for(let i=0;i<records.length;i+=limit)groups.push(records.slice(i,i+limit).map(r=>({...r,pos:r.pos.map((n,j)=>n-offset[j]/CHUNK)})));
    return {groups,size:outSize,offset:{x:offset[0],y:offset[1],z:offset[2]},meaningfulChunks:records.length};
}
function buildOutputs(chunks, size, name='schematic') {
    const p=plan(chunks,size),multiple=p.groups.length>1,hasOffset=Object.values(p.offset).some(n=>n!==0);
    return p.groups.map((group,i)=>{
        const stem=multiple?name+'_part'+(i+1):name;
        const suffix=multiple||hasOffset?'_x'+p.offset.x+(p.offset.y?'_y'+p.offset.y:'')+'_z'+p.offset.z:'';
        return {filename:stem+suffix+'.bloxdschem',bytes:encodeRecords(stem,group,p.size),ox:p.offset.x,oy:p.offset.y,oz:p.offset.z,chunks:group.length,oversized:false,mode:multiple?'split':'single',size:{...p.size}};
    });
}
// RLE visitor skips air runs BEFORE allocating any decoded chunk array.
function decodeRLE(data) {
    let offset=0,index=0,out=null;
    function read(){let value=0,mul=1;for(let n=0;n<5;n++){if(offset>=data.length)throw new Error('Truncated chunk RLE');const b=data[offset++];value+=(b&127)*mul;if(!(b&128))return value>>>0;mul*=128;}throw new Error('Invalid chunk RLE');}
    while(offset<data.length&&index<CHUNK_VOL){const n=read(),id=read();if(!n||index+n>CHUNK_VOL)throw new Error('Invalid chunk run length');if(id!==0){if(!out)out=new Int32Array(CHUNK_VOL);out.fill(id|0,index,index+n);}index+=n;}
    if(index!==CHUNK_VOL||offset!==data.length)throw new Error('Incomplete chunk RLE');
    return out;
}
// Translate complete chunk maps without changing IDs; only boundary-misaligned
// offsets require voxel copying. Destination ownership/conflicts follow source order.
function translateInto(target, chunks, offset) {
    const owned=new WeakSet(),off=[offset.x||0,offset.y||0,offset.z||0];
    if(off.some(n=>!Number.isSafeInteger(n)))throw new Error('Block offsets must be integers');
    for(const r of occupied(chunks)) {
        if(off.every(n=>n%CHUNK===0)) {
            const key=r.pos.map((n,j)=>n+off[j]/CHUNK).join(',');
            if(!target.has(key)){target.set(key,r.data);continue;}
        }
        for(let i=0;i<CHUNK_VOL;i++)if(r.data[i]!==0){
            const p=[r.pos[0]*32+(i>>10)+off[0],r.pos[1]*32+((i>>5)&31)+off[1],r.pos[2]*32+(i&31)+off[2]], c=p.map(n=>Math.floor(n/32));
            const key=c.join(',');let arr=target.get(key);
            // Never mutate caller/source arrays (including the aligned fast path).
            if(!arr || !owned.has(arr)){arr=arr?arr.slice():new Int32Array(CHUNK_VOL);target.set(key,arr);owned.add(arr);}
            arr[(p[0]-c[0]*32)*1024+(p[1]-c[1]*32)*32+p[2]-c[2]*32]=r.data[i];
        }
    }
    return target;
}
function createStream(name, size) {
    dimensions(size);
    let batch=[],groups=[],seen=new Set();
    function flush(){if(batch.length){groups.push({bytes:encodeRecords(name+'_part'+(groups.length+1),batch,size),chunks:batch.length});batch=[];}}
    return {
        add(key,data){if(!meaningful(data))return;if(seen.has(key))throw new Error('Duplicate chunk');seen.add(key);const pos=key.split(',').map(Number);if(pos.length!==3||pos.some(n=>!Number.isInteger(n)||n<0))throw new Error('Invalid local chunk key');validateRecord({pos,data},dimensions(size));batch.push({pos,encoded:rle(data)});if(batch.length===MAX_CHUNKS_PER_FILE)flush();},
        finish(){flush();return groups.map((p,i)=>({...p,filename:groups.length===1?name+'.bloxdschem':name+'_part'+(i+1)+'_x0_z0.bloxdschem',ox:0,oy:0,oz:0,size:{...size}}));}
    };
}
function limitText(value){return Array.isArray(value)?value.map(limitText):typeof value==='string'?value.replaceAll('{chunkLimit}',String(MAX_CHUNKS_PER_FILE)):value;}
const api=Object.freeze({CHUNK,CHUNK_VOL,MAX_CHUNKS_PER_FILE,limitText,meaningful,occupied,count,plan,encodeSchem,buildOutputs,translateInto,createStream,decodeRLE});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else global.BloxdChunkPolicy=api;
})(typeof window!=='undefined'?window:globalThis);
