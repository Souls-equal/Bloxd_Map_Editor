/** Shared schema-0 chunk export policy (browser + Node, no DOM/renderer dependency).
 * The limit counts ALL header-covered cells, including omitted air records.
 * Sparse serialization does not reduce spatial coverage; only ID 0 is air.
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
    // Deterministic numeric order, not lexicographic.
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
    const s=dimensions(size);
    assertCoverage(size);
    if(records.length>MAX_CHUNKS_PER_FILE)throw new Error('Too many chunk records');
    const parts=[new Uint8Array(4),string(name),avro(0),avro(0),avro(0),...s.map(avro)];
    // Conservative game compatibility: earlier game-load failures were fixed
    // by serializing the entire declared grid. Omission is NOT assumed safe.
    // This loop is bounded by assertCoverage (<=200); no decoded air arrays.
    const byPosition=new Map();
    for(const rec of records){validateRecord(rec,s);const key=rec.pos.join(',');if(byPosition.has(key))throw new Error('Duplicate chunk');byPosition.set(key,rec);}
    const cells=coveredCount(size),air=Uint8Array.from([128,128,2,0]);
    if(cells){
        parts.push(avro(cells));
        for(let x=0;x<Math.ceil(s[0]/CHUNK);x++)for(let y=0;y<Math.ceil(s[1]/CHUNK);y++)for(let z=0;z<Math.ceil(s[2]/CHUNK);z++){
            const rec=byPosition.get([x,y,z].join(','));
            parts.push(avro(x),avro(y),avro(z),bytes(rec?(rec.encoded||rle(rec.data)):air));
        }
    }
    parts.push(avro(0));return concat(parts);
}
function encodeSchem(name, chunks, x,y,z) {
    const records=occupied(chunks);
    if(records.some(r=>r.pos.some(n=>n<0)))throw new Error('Negative local chunk coordinate; use buildOutputs for placement offsets');
    return encodeRecords(name,records,{x,y,z});
}
// Bloxd coverage convention: each axis rounds UP independently, even if the
// last chunk is partial or no record is serialized in that cell.
function coveredCount(size) { return dimensions(size).reduce((n,v)=>n*Math.ceil(v/CHUNK),1); }
function assertCoverage(size) {
    const n=coveredCount(size);
    if(n>MAX_CHUNKS_PER_FILE)throw new Error('Schematic covers '+n+' chunks including air; maximum is '+MAX_CHUNKS_PER_FILE+'. Choose split export.');
}
function bounds(records) {
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const r of records)for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],r.pos[j]);hi[j]=Math.max(hi[j],r.pos[j]);}
    return {lo,hi,volume:records.length?hi.reduce((n,v,j)=>n*(v-lo[j]+1),1):0};
}
function intersects(a,b) {return a.lo.every((v,j)=>v<=b.hi[j]&&a.hi[j]>=b.lo[j]);}
function score(groups) {return [groups.length,groups.reduce((n,g)=>n+bounds(g).volume,0)];}
function better(a,b) {return a[0]<b[0]||(a[0]===b[0]&&a[1]<b[1]);}
// Bounded adaptive refinement for small planar layouts. Dynamic programming
// tries every guillotine cut, not one global tile aspect ratio. At most 24
// distinct occupied coordinates per active axis (~90k rectangle states).
function planarGroups(records,limit) {
    const axes=[0,1,2].map(j=>[...new Set(records.map(r=>r.pos[j]))].sort((a,b)=>a-b));
    const active=axes.map((a,j)=>a.length>1?j:-1).filter(j=>j>=0);
    if(active.length>2||axes.some(a=>a.length>24))return null;
    const ax=active[0]??0,ay=active[1]??[0,1,2].find(j=>j!==ax),xs=axes[ax],ys=axes[ay],nx=xs.length,ny=ys.length;
    const xi=new Map(xs.map((v,i)=>[v,i])),yi=new Map(ys.map((v,i)=>[v,i])),prefix=new Int32Array((nx+1)*(ny+1)),stride=ny+1;
    for(const r of records)prefix[(xi.get(r.pos[ax])+1)*stride+yi.get(r.pos[ay])+1]++;
    for(let x=1;x<=nx;x++)for(let y=1;y<=ny;y++)prefix[x*stride+y]+=prefix[(x-1)*stride+y]+prefix[x*stride+y-1]-prefix[(x-1)*stride+y-1];
    const count=(x0,x1,y0,y1)=>prefix[x1*stride+y1]-prefix[x0*stride+y1]-prefix[x1*stride+y0]+prefix[x0*stride+y0],memo=new Map();
    function solve(x0,x1,y0,y1){
        if(!count(x0,x1,y0,y1))return {files:0,volume:0};
        while(!count(x0,x0+1,y0,y1))x0++;while(!count(x1-1,x1,y0,y1))x1--;
        while(!count(x0,x1,y0,y0+1))y0++;while(!count(x0,x1,y1-1,y1))y1--;
        const key=((x0*25+x1)*25+y0)*25+y1;if(memo.has(key))return memo.get(key);
        const volume=(xs[x1-1]-xs[x0]+1)*(ys[y1-1]-ys[y0]+1);
        let best;
        if(volume<=limit)best={files:1,volume,x0,x1,y0,y1};
        else{
            best={files:Infinity,volume:Infinity};
            const consider=(a,b)=>{const score=[a.files+b.files,a.volume+b.volume];if(better(score,[best.files,best.volume]))best={files:score[0],volume:score[1],a,b};};
            for(let x=x0+1;x<x1;x++)consider(solve(x0,x,y0,y1),solve(x,x1,y0,y1));
            for(let y=y0+1;y<y1;y++)consider(solve(x0,x1,y0,y),solve(x0,x1,y,y1));
        }
        memo.set(key,best);return best;
    }
    const groups=[];
    function collect(node){if(!node.files)return;if(node.a){collect(node.a);collect(node.b);}else groups.push(records.filter(r=>r.pos[ax]>=xs[node.x0]&&r.pos[ax]<=xs[node.x1-1]&&r.pos[ay]>=ys[node.y0]&&r.pos[ay]<=ys[node.y1-1]));}
    collect(solve(0,nx,0,ny));return groups;
}
// Uniform grids are disjoint by construction. Compare every maximal integer
// tile shape (180 for limit=200), aligned from both ends on each axis. Trim
// each occupied tile afterward; empty tiles are NEVER enumerated/allocated.
// This is a deterministic heuristic for large maps, not a global-optimum proof.
function spatialGroups(records,limit,splitComponents=true) {
    if(!records.length)return [];
    const box=bounds(records);
    if(box.volume<=limit)return [records];
    // A pair farther apart than a legal box cannot share any part. Separate
    // independent compatibility components when their enclosing boxes are
    // disjoint, then choose shapes independently (different island aspect ratios).
    if(splitComponents&&records.length>10&&records.length<=6000){
        const sorted=records.slice().sort((a,b)=>a.pos[0]-b.pos[0]),parent=sorted.map((_,i)=>i);
        const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
        let components=0;
        for(let i=0;i<sorted.length;i++){
            components++;
            for(let j=i-1;j>=0&&sorted[i].pos[0]-sorted[j].pos[0]<limit&&components>1;j--){
                const a=root(i),b=root(j);if(a===b)continue;
                if(sorted[i].pos.reduce((n,v,k)=>n*(Math.abs(v-sorted[j].pos[k])+1),1)<=limit){parent[a]=b;components--;}
            }
        }
        if(components>1){
            const map=new Map();sorted.forEach((r,i)=>{const k=root(i);if(!map.has(k))map.set(k,[]);map.get(k).push(r);});
            const islands=[...map.values()],boxes=islands.map(bounds);let disjoint=true;
            for(let i=0;i<boxes.length&&disjoint;i++)for(let j=i+1;j<boxes.length;j++)if(intersects(boxes[i],boxes[j])){disjoint=false;break;}
            if(disjoint)return islands.flatMap(g=>spatialGroups(g,limit,false));
        }
    }
    let best=records.map(r=>[r]),bestScore=score(best);
    for(let x=1;x<=limit;x++)for(let y=1;y<=Math.floor(limit/x);y++){
        const z=Math.floor(limit/x/y);
        if((x+1)*y*z<=limit||x*(y+1)*z<=limit)continue;
        const d=[x,y,z];
        for(let align=0;align<8;align++){
            const origin=d.map((v,j)=>(align&(1<<j))?box.hi[j]+1-v:box.lo[j]),tiles=new Map();
            for(const r of records){const key=r.pos.map((v,j)=>Math.floor((v-origin[j])/d[j])).join(',');let g=tiles.get(key);if(!g){g=[];tiles.set(key,g);}g.push(r);}
            if(tiles.size>bestScore[0])continue;
            const groups=[...tiles.values()],s=score(groups);
            if(better(s,bestScore)){best=groups;bestScore=s;}
            if(bestScore[0]===Math.ceil(records.length/limit)&&bestScore[1]===records.length)return best;
        }
    }
    const adaptive=planarGroups(records,limit);
    if(adaptive){const s=score(adaptive);if(better(s,bestScore)){best=adaptive;bestScore=s;}}
    // Exhaustively examine disjoint bounding-box partitions for small inputs.
    // Include disconnected groups; reject a box containing an unassigned point.
    // This certifies the lexicographic file-count/air optimum for <=10 records.
    if(records.length<=10){
        const full=(1<<records.length)-1,candidates=records.map(()=>[]);
        for(let mask=1;mask<=full;mask++){
            const group=records.filter((_,i)=>mask&(1<<i)),b=bounds(group);
            if(b.volume>limit)continue;
            if(records.some((r,i)=>!(mask&(1<<i))&&r.pos.every((v,j)=>v>=b.lo[j]&&v<=b.hi[j])))continue;
            for(let i=0;i<records.length;i++)if(mask&(1<<i))candidates[i].push({mask,group,b});
        }
        for(const list of candidates)list.sort((a,b)=>b.group.length-a.group.length||a.b.volume-b.b.volume);
        function visit(mask,chosen,boxes,volume){
            if(mask===full){const s=[chosen.length,volume];if(better(s,bestScore)){best=chosen.slice();bestScore=s;}return;}
            if(chosen.length>=bestScore[0])return;
            const first=records.findIndex((_,i)=>!(mask&(1<<i)));
            for(const c of candidates[first])if(!(mask&c.mask)&&!boxes.some(b=>intersects(b,c.b)))visit(mask|c.mask,[...chosen,c.group],[...boxes,c.b],volume+c.b.volume);
        }
        visit(0,[],[],0);
    }
    return best;
}
// Import normalization retains the full source frame; it is NOT a valid output
// header until independently coverage-checked. Group positions remain in this
// normalized common coordinate system; buildOutputs rebases EACH part locally.
function plan(chunks, size, limit=MAX_CHUNKS_PER_FILE) {
    if(!Number.isInteger(limit)||limit<1||limit>MAX_CHUNKS_PER_FILE)throw new Error('Invalid chunk limit');
    const records=occupied(chunks),s=dimensions(size),offset=[0,0,0],max=[...s];
    for(const r of records)for(let j=0;j<3;j++){offset[j]=Math.min(offset[j],r.pos[j]*CHUNK);if(r.pos[j]*CHUNK>=s[j])max[j]=Math.max(max[j],(r.pos[j]+1)*CHUNK);}
    const outSize={x:max[0]-offset[0],y:max[1]-offset[1],z:max[2]-offset[2]};dimensions(outSize);
    const shifted=records.map(r=>({...r,pos:r.pos.map((n,j)=>n-offset[j]/CHUNK)}));
    for(const r of shifted)validateRecord(r,dimensions(outSize));
    return {groups:spatialGroups(shifted,limit),size:outSize,offset:{x:offset[0],y:offset[1],z:offset[2]},meaningfulChunks:records.length};
}
function outputsFromPlan(p,name,options={}) {
    const forceSingle=options.mode==='single'||options.forceSingle;
    if(forceSingle)assertCoverage(p.size);
    if(!p.groups.length)return [];
    // Keep exact padding/partial dimensions when the original frame is valid.
    // Otherwise crop parts on chunk boundaries, keeping original partial edges.
    const preserve=coveredCount(p.size)<=MAX_CHUNKS_PER_FILE;
    const groups=preserve?[p.groups.flat()]:p.groups,multiple=groups.length>1;
    return groups.map((group,i)=>{
        const b=bounds(group),lo=preserve?[0,0,0]:b.lo;
        const size=preserve?{...p.size}:Object.fromEntries(['x','y','z'].map((k,j)=>[k,Math.min(p.size[k],(b.hi[j]+1)*CHUNK)-lo[j]*CHUNK]));
        const origin=['x','y','z'].map((k,j)=>p.offset[k]+lo[j]*CHUNK);
        const local=group.map(r=>({...r,pos:r.pos.map((v,j)=>v-lo[j])}));
        const stem=multiple?name+'_part'+(i+1):name;
        const suffix=multiple||origin.some(n=>n!==0)?'_x'+origin[0]+(origin[1]?'_y'+origin[1]:'')+'_z'+origin[2]:'';
        return {filename:stem+suffix+'.bloxdschem',bytes:encodeRecords(stem,local,size),ox:origin[0],oy:origin[1],oz:origin[2],chunks:coveredCount(size),meaningfulChunks:group.length,coveredChunks:coveredCount(size),oversized:false,mode:multiple?'split':'single',size};
    });
}
function buildOutputs(chunks, size, name='schematic',options={}) {
    return outputsFromPlan(plan(chunks,size),name,options);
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
function createStream(name, size, options={}) {
    const s=dimensions(size);
    if(options.forceSingle||options.mode==='single')assertCoverage(size);
    // Retain encoded records, not 128 KiB decoded chunks. Spatial planning needs
    // all coordinates; flushing arbitrary 200-record batches is NOT safe.
    const records=[],seen=new Set();let finished=false;
    return {
        add(key,data){
            if(finished)throw new Error('Stream already finished');
            if(!meaningful(data))return;
            if(seen.has(key))throw new Error('Duplicate chunk');
            const pos=key.split(',').map(Number);
            if(pos.length!==3||pos.join(',')!==key||pos.some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('Invalid local chunk key');
            validateRecord({pos,data},s);seen.add(key);records.push({key,pos,encoded:rle(data)});
        },
        finish(){if(finished)throw new Error('Stream already finished');finished=true;return outputsFromPlan({groups:spatialGroups(records,MAX_CHUNKS_PER_FILE),size,offset:{x:0,y:0,z:0}},name,options);}
    };
}
// Both native _x/_y/_z parts and Terrain/Asset [X,Y,Z] filenames.
function filenameOffset(filename) {
    const tail=String(filename).replace(/\.[^.]+$/,'');
    const native=tail.match(/_x(-?\d+)(?:_y(-?\d+))?_z(-?\d+)$/i),bracket=tail.match(/\[(-?\d+),\s*(-?\d+),\s*(-?\d+)\]$/);
    const match=native||bracket;
    if(!match)return {x:0,y:0,z:0};
    const result={x:Number(match[1]),y:Number(match[2]||0),z:Number(match[3])};
    if(Object.values(result).some(n=>!Number.isSafeInteger(n)))throw new Error('Invalid filename offset');
    return result;
}
function limitText(value){return Array.isArray(value)?value.map(limitText):typeof value==='string'?value.replaceAll('{chunkLimit}',String(MAX_CHUNKS_PER_FILE)):value;}
const api=Object.freeze({CHUNK,CHUNK_VOL,MAX_CHUNKS_PER_FILE,filenameOffset,coveredCount,assertCoverage,limitText,meaningful,occupied,count,plan,encodeSchem,buildOutputs,translateInto,createStream,decodeRLE});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else global.BloxdChunkPolicy=api;
})(typeof window!=='undefined'?window:globalThis);
