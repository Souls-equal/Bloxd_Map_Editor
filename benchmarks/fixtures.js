/* Deterministic dense and fragmented scenes; no random seed or asset downloads. */
(function (global) {
    const sizes = [[20,20,25], [50,40,50], [100,100,100], [200,100,250]];
    function fixture(size, pattern = 'solid') {
        const [sx, sy, sz] = sizes[size];
        const chunks = new Map();
        let storedVoxels = 0;
        for (let x = 0; x < sx; x++) for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) {
            if (pattern === 'checker' && (x + y + z) % 2) continue;
            const cx = Math.floor(x/32), cy = Math.floor(y/32), cz = Math.floor(z/32);
            const key = `${cx},${cy},${cz}`;
            let arr = chunks.get(key);
            if (!arr) chunks.set(key, arr = new Int32Array(32768));
            arr[(x%32)*1024+(y%32)*32+z%32] = pattern === 'colors' ? 1 + ((x+y+z)%4) : 1;
            storedVoxels++;
        }
        return { chunks, storedVoxels, dimensions: [sx,sy,sz], voxelBytes: chunks.size*32768*4 };
    }
    global.BenchmarkFixtures = { fixture, sizes };
})(typeof globalThis !== 'undefined' ? globalThis : window);

/* Phase 2 extensions share the same chunk layout and fixture namespace. All PRNG
 * arithmetic is uint32 and independent of wall-clock time or browser Math.random. */
(function (F) {
    const scenarios = ['adjacent-materials','random-fragments','isolated-world','terrain-caves','rooms','partial-world'];
    function advanced(name, scale=1) {
        if (!scenarios.includes(name) || !Number.isInteger(scale) || scale<1 || scale>4) throw new RangeError('Unknown fixture or scale (1..4)');
        const chunks=new Map();let state=0x51c0ffee,storedVoxels=0;
        const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
        function put(x,y,z,id) {
            const cx=Math.floor(x/32),cy=Math.floor(y/32),cz=Math.floor(z/32),key=`${cx},${cy},${cz}`;
            let arr=chunks.get(key);if(!arr)chunks.set(key,arr=new Int32Array(32768));
            const i=(x-cx*32)*1024+(y-cy*32)*32+z-cz*32;
            if(!arr[i]&&id)storedVoxels++;if(arr[i]&&!id)storedVoxels--;arr[i]=id;
        }
        if(name==='adjacent-materials') {
            for(let x=0;x<64*scale;x++)for(let y=0;y<32;y++)for(let z=0;z<32;z++)put(x,y,z,1+Math.floor(x/8)%4);
        } else if(name==='random-fragments') {
            for(let x=0;x<48*scale;x++)for(let y=0;y<32;y++)for(let z=0;z<48;z++)if(random()<0.12)put(x,y,z,1+Math.floor(random()*4));
        } else if(name==='isolated-world') {
            for(let cx=0;cx<8*scale;cx++)for(let cz=0;cz<8;cz++) {
                const ox=(cx-4)*64,oz=(cz-4)*64;
                for(let i=0;i<12;i++)put(ox+(i%3)*4,2+Math.floor(i/3)*4,oz+(i%2)*6,1+i%4);
            }
        } else if(name==='terrain-caves' || name==='partial-world') {
            for(let x=0;x<96*scale;x++)for(let z=0;z<64;z++) {
                // Absent chunks are genuinely unallocated, not transparent blocks.
                if(name==='partial-world'&&(Math.floor(x/32)+Math.floor(z/32))%3===1)continue;
                const h=8+Math.floor(6*Math.sin(x*0.13)+5*Math.cos(z*0.17)+random()*3);
                for(let y=0;y<=h;y++)if(y<3||Math.sin(x*0.23)+Math.cos(z*0.27)+Math.sin(y*0.6)<1.3)put(x,y,z,y===h?3:y<3?1:2);
            }
        } else if(name==='rooms') {
            for(let bx=0;bx<4*scale;bx++)for(let bz=0;bz<3;bz++) {
                const ox=bx*24,oz=bz*24;
                for(let x=0;x<20;x++)for(let z=0;z<20;z++)for(let y=0;y<16;y++) {
                    const wall=x===0||x===19||z===0||z===19;
                    if(y===0||y===15||wall) {
                        if(wall&&y>4&&y<10&&(x%7===3||z%7===3))continue; // windows are AIR apertures
                        put(ox+x,y,oz+z,y===0?1:y===15?2:4);
                    }
                }
            }
        }
        const keys=[...chunks.keys()];let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
        let hash=2166136261>>>0;
        for(const [key,arr] of chunks) {
            const p=key.split(',').map(Number);p.forEach((n,d)=>{min[d]=Math.min(min[d],n*32);max[d]=Math.max(max[d],n*32+31);});
            for(const c of key)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
            for(const id of arr)hash=Math.imul(hash^id,16777619)>>>0;
        }
        return {name,scale,seed:0x51c0ffee,hash:hash.toString(16),chunks,storedVoxels,voxelBytes:chunks.size*131072,min,max,dimensions:max.map((n,d)=>n-min[d]+1),
            edit:{x:1,y:1,z:1},boundaryEdit:{x:31,y:1,z:1},loadedChunks:keys.length,geometrySemantics:'nonzero IDs are opaque unit cubes; transparent/non-solid geometry unsupported'};
    }
    F.scenarios=scenarios;F.advanced=advanced;
})(globalThis.BenchmarkFixtures);
