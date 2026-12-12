const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../schem_converter-core.js');

const root = path.join(__dirname, '..');

function gridOf(width, height, length, blocks) {
    const grid = new C.BloxdGrid(width, height, length);
    for (const b of blocks) grid.setBlock(b.x, b.y === undefined ? 0 : b.y, b.z, b.id || 2, b.name || 'stone');
    return grid;
}

test('single-file mode keeps one file even above the 160-chunk limit', () => {
    const blocks = [];
    for (let x = 0; x < 10; x++) for (let z = 0; z < 20; z++) blocks.push({ x: x * 32 + 1, z: z * 32 + 1 });
    const grid = gridOf(10 * 32, 32, 20 * 32, blocks);
    const parts = C.buildOutputs({ name: 'big', grid }, { mode: 'single' });
    assert.equal(parts.length, 1);
    assert.equal(parts[0].filename, 'big.bloxdschem');
    assert.equal(parts[0].chunks, 200);
    assert.equal(parts[0].oversized, true);
    const parsed = C.parseBloxdschemChunks(parts[0].bytes);
    assert.equal(parsed.totalBlocks, 200);
});

test('split mode stays under 160 chunks per part and covers every block', () => {
    const blocks = [];
    for (let x = 0; x < 10; x++) for (let z = 0; z < 20; z++) blocks.push({ x: x * 32 + 1, z: z * 32 + 1 });
    const grid = gridOf(10 * 32, 32, 20 * 32, blocks);
    const parts = C.buildOutputs({ name: 'big', grid }, { mode: 'split' });
    assert.ok(parts.length >= 2);
    let sum = 0;
    for (const part of parts) {
        assert.ok(part.chunks <= C.MAX_CHUNKS_PER_FILE, part.filename + ' has ' + part.chunks + ' chunks');
        const parsed = C.parseBloxdschemChunks(part.bytes);
        assert.ok(parsed.totalBlocks > 0);
        sum += parsed.totalBlocks;
        const m = part.filename.match(/_x(-?\d+)_z(-?\d+)\.bloxdschem$/);
        assert.ok(m, part.filename);
        assert.equal(+m[1], part.ox);
        assert.equal(+m[2], part.oz);
    }
    assert.equal(sum, 200);
});

test('partition follows dense areas instead of uniform squares', () => {
    // 5x5 grid, only the left 2 columns are occupied : a uniform 3x3 grid would
    // create empty parts, while the density-aware partition keeps one compact part.
    const grid = gridOf(5 * 32, 32, 5 * 32, [
        { x: 0, z: 0 }, { x: 0, z: 96 }, { x: 32, z: 0 }, { x: 32, z: 96 }
    ]);
    const rects = C.partitionGridChunks(grid.chunks, 5, 1, 5, 4);
    assert.ok(rects.length >= 1);
    // Un découpage uniforme en 2×2 produirait 9 parties ; le partitionneur
    // doit rester compact autour des seules colonnes occupées.
    assert.ok(rects.length <= 4, 'too many parts: ' + rects.length);
    for (const r of rects) {
        const area = (r.maxX - r.minX + 1) * (r.maxZ - r.minZ + 1);
        assert.ok(area <= 4);
        assert.ok(r.minX >= 0 && r.maxX < 5 && r.minZ >= 0 && r.maxZ < 5);
    }
    // Les quatre colonnes non vides doivent être couvertes.
    const covered = new Set();
    for (const r of rects) for (let x = r.minX; x <= r.maxX; x++) for (let z = r.minZ; z <= r.maxZ; z++) covered.add(x + ',' + z);
    for (const key of ['0,0', '0,3', '1,0', '1,3']) assert.ok(covered.has(key), key + ' not covered');
});

test('partition is impossible when a single Y column exceeds the limit', () => {
    const chunks = { '0,0,0': new Int32Array(C.CHUNK_VOL) };
    assert.equal(C.partitionGridChunks(chunks, 1, 161, 1, 160), null);
});

test('chunk parser keeps per-chunk arrays and the legacy parser still works', () => {
    const buf = fs.readFileSync(path.join(root, 'schems/house001.bloxdschem'));
    const chunks = C.parseBloxdschemChunks(buf);
    assert.ok(chunks.chunks['0,0,0'] instanceof Int32Array);
    assert.ok(chunks.totalBlocks > 0);
    const flat = C.parseBloxdschem(buf);
    assert.ok(flat.blocks.size > 0);
    assert.equal(flat.totalBlocks, chunks.totalBlocks);
});