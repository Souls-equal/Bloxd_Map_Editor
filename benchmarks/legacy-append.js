// Frozen verbatim from f05314a, schem_placer.js; benchmark only.
function _meshBuildAppendChunk(job, key, arr) {
    const [ncx, ncy, ncz] = key.split(',').map(Number);
    const bX = ncx * CHUNK, bY = ncy * CHUNK, bZ = ncz * CHUNK;
    const bp = _meshCubeData.positions, bi = _meshCubeData.indices, bn = _meshCubeData.normals;
    for (let lx = 0; lx < CHUNK; lx++) for (let ly = 0; ly < CHUNK; ly++) for (let lz = 0; lz < CHUNK; lz++) {
        const idx = lx * 1024 + ly * 32 + lz;
        const bid = arr[idx]; if (bid === AIR_ID) continue;
        job.totalBlocks++;
        // Perf : un voxel entouré des 6 côtés (dans le même chunk) n'a aucune face
        // visible -> on saute la construction de son cube (volumes pleins).
        if (lx > 0 && lx < CHUNK - 1 && ly > 0 && ly < CHUNK - 1 && lz > 0 && lz < CHUNK - 1 &&
            arr[idx + 1024] !== AIR_ID && arr[idx - 1024] !== AIR_ID &&
            arr[idx + 32] !== AIR_ID && arr[idx - 32] !== AIR_ID &&
            arr[idx + 1] !== AIR_ID && arr[idx - 1] !== AIR_ID) {
            continue;
        }
        const c = job.colorFn(bid);
        const bx = bX + lx + 0.5, by = bY + ly + 0.5, bz = bZ + lz + 0.5;
        for (let i = 0; i < bp.length; i += 3) job.allP.push(bp[i] + bx, bp[i + 1] + by, bp[i + 2] + bz);
        for (let i = 0; i < bn.length; i++) job.allN.push(bn[i]);
        for (let i = 0; i < bi.length; i++) job.allI.push(bi[i] + job.vo);
        const nv = bp.length / 3; for (let v = 0; v < nv; v++) job.allC.push(c.r, c.g, c.b, 1.0);
        job.vo += nv;
    }
}

