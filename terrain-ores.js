/** Deterministic underground ore veins. No DOM, renderer or chunk-packing dependency. */
(function (global) {
'use strict';
// Canonical block IDs from the repository's nameToId.json, not item IDs.
const CATALOG=Object.freeze([
    ['Coal Ore',40],['Iron Ore',41],['Gold Ore',42],['Lapis Lazuli Ore',43],
    ['Emerald Ore',44],['Diamond Ore',45],['Moonstone Ore',465]
].map(([name,id])=>Object.freeze({name,id})));
const MIN_DEPTH=6,STONE=28;
function normalize(value={}) {
    if(!value||typeof value!=='object')value={};
    const requested=Array.isArray(value.blocks)?value.blocks:['Coal Ore','Iron Ore'];
    const abundance=Number(value.abundance??15);
    return {enabled:value.enabled===true,blocks:CATALOG.filter(o=>requested.includes(o.name)).map(o=>o.name),abundance:Number.isFinite(abundance)?Math.max(0,Math.min(100,Math.round(abundance))):15};
}
function hash(x,y,z,seed) {
    let h=(seed>>>0)^Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(z,2147483647);
    h=Math.imul(h^(h>>>13),1274126177);
    return (h^(h>>>16))>>>0;
}
function createSampler(value,seed) {
    const settings=normalize(value),ids=CATALOG.filter(o=>settings.blocks.includes(o.name)).map(o=>o.id);
    if(!settings.enabled||!settings.abundance||!ids.length)return null;
    // One bounded last-cell cache, scoped to this immutable export sampler.
    let lastX,lastY,lastZ,h;
    return (x,y,z,topY,blockId)=>{
        if(blockId!==STONE||y>topY-MIN_DEPTH)return blockId;
        const cx=Math.floor(x/4),cy=Math.floor(y/4),cz=Math.floor(z/4);
        if(cx!==lastX||cy!==lastY||cz!==lastZ){h=hash(cx,cy,cz,seed);lastX=cx;lastY=cy;lastZ=cz;}
        if(h%100>=settings.abundance)return blockId;
        const dx=x-cx*4-1-((h>>>8)&1),dy=y-cy*4-1-((h>>>9)&1),dz=z-cz*4-1-((h>>>10)&1);
        return dx*dx+dy*dy+dz*dz<=2?ids[(h>>>16)%ids.length]:blockId;
    };
}
// Self-contained scalar + vectorized equivalents for the downloadable Python
// project. Scalar tests need only Python; NumPy is imported by apply_ores only.
function pythonSource(value,seed) {
    const settings=normalize(value),ids=settings.enabled?CATALOG.filter(o=>settings.blocks.includes(o.name)).map(o=>o.id):[];
    return `ORE_IDS = ${JSON.stringify(ids)}
ORE_ABUNDANCE = ${settings.abundance}
ORE_SEED = ${Number(seed)>>>0}

def ore_hash(x, y, z):
    h = (ORE_SEED ^ (x*374761393) ^ (y*668265263) ^ (z*2147483647)) & 0xffffffff
    h = ((h ^ (h >> 13))*1274126177) & 0xffffffff
    return (h ^ (h >> 16)) & 0xffffffff

def ore_id(x, y, z, top_y, block_id):
    if not ORE_IDS or not ORE_ABUNDANCE or block_id != 28 or y > top_y-${MIN_DEPTH}: return block_id
    cx, cy, cz = x//4, y//4, z//4
    h = ore_hash(cx, cy, cz)
    if h%100 >= ORE_ABUNDANCE: return block_id
    dx, dy, dz = x-cx*4-1-((h>>8)&1), y-cy*4-1-((h>>9)&1), z-cz*4-1-((h>>10)&1)
    return ORE_IDS[(h>>16)%len(ORE_IDS)] if dx*dx+dy*dy+dz*dz <= 2 else block_id

def apply_ores(blocks, x, y, z, top_y):
    if not ORE_IDS or not ORE_ABUNDANCE: return blocks
    import numpy as np
    cx, cy, cz = x//4, y//4, z//4
    h = ore_hash(cx, cy, cz)
    dx, dy, dz = x-cx*4-1-((h>>8)&1), y-cy*4-1-((h>>9)&1), z-cz*4-1-((h>>10)&1)
    mask = (blocks == 28) & (y <= top_y-${MIN_DEPTH}) & (h%100 < ORE_ABUNDANCE) & (dx*dx+dy*dy+dz*dz <= 2)
    return np.where(mask, np.array(ORE_IDS, dtype=np.int32)[(h>>16)%len(ORE_IDS)], blocks)
`;
}
const api=Object.freeze({CATALOG,MIN_DEPTH,normalize,createSampler,pythonSource});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else global.BloxdTerrainOres=api;
})(typeof window!=='undefined'?window:globalThis);
