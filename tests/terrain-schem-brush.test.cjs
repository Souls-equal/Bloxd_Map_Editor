const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Brush = require('../terrain-schem-brush.js');
const ChunkPolicy = require('../chunk-policy.js');
const Ores = require('../terrain-ores.js');
const BlockColors = require('../block_colors.js');

const root = path.join(__dirname, '..');
const bytes = name => new Uint8Array(fs.readFileSync(path.join(root, 'schems', name)));

function voxel(chunks, x, y, z) {
    const cx = Math.floor(x / 32), cy = Math.floor(y / 32), cz = Math.floor(z / 32);
    const arr = chunks.get(`${cx},${cy},${cz}`);
    if (!arr) return 0;
    return arr[(x - cx * 32) * 1024 + (y - cy * 32) * 32 + z - cz * 32];
}

function countBlocks(chunks) {
    let count = 0;
    for (const arr of chunks.values()) for (const id of arr) if (id) count++;
    return count;
}

test('the brush reader normalizes real bundled schematics without losing voxels', () => {
    for (const name of ['tree001.bloxdschem', 'house001.bloxdschem', 'rock001.bloxdschem']) {
        const schem = Brush.parse(bytes(name), name);
        assert.ok(schem.totalBlocks > 0);
        assert.equal(Brush.flatBlocks(schem).length, schem.totalBlocks * 4);
        assert.equal(schem.aabb.minX, 0);
        assert.equal(schem.aabb.minY, 0);
        assert.equal(schem.aabb.minZ, 0);
        assert.equal(schem.size.x, schem.aabb.maxX + 1);
        assert.equal(countBlocks(schem.blocks), schem.totalBlocks);
    }
});

test('placement rotation, sparse export chunks and JSON round-trip preserve every block', () => {
    const schem = Brush.parse(bytes('tree001.bloxdschem'), 'tree001');
    const generator = { config: { worldSizeX: 128, worldSizeZ: 128 }, schematicPlacements: [] };
    const placement = Brush.createPlacement(schem, { x: 0, y: 70, z: 0 }, { rotation: 90, renderY: 69 });
    Brush.addPlacement(generator, placement);
    assert.equal(countBlocks(generator._schematicChunks), schem.totalBlocks);
    assert.equal(Brush.getExportMaxY(generator), 70 + schem.size.y - 1);
    const serialized = JSON.parse(JSON.stringify(Brush.serializePlacements(generator)));
    const restored = { config: { worldSizeX: 128, worldSizeZ: 128 }, schematicPlacements: [] };
    Brush.restorePlacements(restored, serialized);
    assert.equal(serialized[0].renderY, 69);
    assert.equal(restored.schematicPlacements[0].renderY, 69);
    assert.equal(countBlocks(restored._schematicChunks), schem.totalBlocks);
    const local = Brush.transformedLocalBlocks(restored.schematicPlacements[0]);
    for (let i = 0; i < local.length; i += 4) {
        assert.equal(voxel(restored._schematicChunks, 64 + local[i], 70 + local[i + 1], 64 + local[i + 2]), local[i + 3]);
    }
});

test('the schematic brush scatters multiple selected schematics in one stamp', () => {
    const schem = Brush.parse(bytes('tree002.bloxdschem'), 'tree002');
    const grid = Array.from({ length: 5 }, (_, x) => Array.from({ length: 5 }, (_, z) => ({
        worldX: (x - 2) * 100, worldZ: (z - 2) * 100, height: 10
    })));
    const generator = {
        config: { worldSizeX: 10000, worldSizeZ: 10000, seed: 42 },
        currentGridMeta: { startWorldX: -5000, startWorldZ: -5000, stepX: 100, stepZ: 100 },
        grid, shapeMask: null, schematicPlacements: [],
        sampleWorldHeight: () => 10,
        isInShape: () => true
    };
    const manager = new Brush.SchematicBrushManager(generator, { brushRadius: 4, requestRender() {} }, null, null);
    manager.selectedSchematics = [schem];
    manager.params = { count: 6, spacing: 2, randomRotation: true };
    assert.equal(manager.applyAt(2, 2), true);
    assert.ok(generator.schematicPlacements.length > 1);
    assert.ok(generator.schematicPlacements.every(p => p.renderY === 10));
    const local = Brush.transformedLocalBlocks(generator.schematicPlacements[0]);
    const p = generator.schematicPlacements[0];
    const halfX = generator.config.worldSizeX / 2, halfZ = generator.config.worldSizeZ / 2;
    for (let i = 0; i < local.length; i += 4) {
        assert.equal(voxel(generator._schematicChunks, p.x + local[i] + halfX, p.y + local[i + 1], p.z + local[i + 2] + halfZ), local[i + 3]);
    }
});

function generatorClass() {
    const source = fs.readFileSync(path.join(root, 'terrain_editor.js'), 'utf8');
    const start = source.indexOf('class TerrainGenerator {');
    const end = source.indexOf('window.TerrainGenerator = TerrainGenerator;', start) + 'window.TerrainGenerator = TerrainGenerator;'.length;
    const context = {
        window: null, console, TextEncoder, TextDecoder,
        BloxdTerrainOres: Ores, BloxdChunkPolicy: ChunkPolicy, BloxdBlockColors: BlockColors
    };
    context.window = context;
    vm.runInNewContext(source.slice(start, end), context);
    Brush.install(context);
    return context.TerrainGenerator;
}

test('schematic rendering follows coarse and detail terrain projection', () => {
    class Map3D {}
    const context = { Map3D, console };
    Brush.install(context);
    const map3d = new Map3D();
    const grid = Array.from({ length: 128 }, () => Array.from({ length: 128 }, () => ({ height: 20 })));
    map3d.generator = {
        currentGridMeta: { startWorldX: -128, startWorldZ: -128, stepX: 2, stepZ: 2, resX: 128, resZ: 128 },
        grid
    };
    map3d._geomMeta = { scale: 3.5, halfSizeX: 224, halfSizeZ: 224, resX: 128, resZ: 128 };
    map3d.detailGroup = { isEnabled: () => false };
    map3d._detailMeshes = new Map();
    const placement = Brush.createPlacement(
        Brush.parse(bytes('tree002.bloxdschem'), 'tree002'),
        { x: 0, y: 21, z: 0 }, { renderY: 20 }
    );
    const coarse = map3d._schematicProjectionFor(placement);
    assert.equal(coarse.mode, 'coarse');
    assert.equal(coarse.y, 20);
    assert.equal(coarse.sy, coarse.sx);
    map3d.detailGroup.isEnabled = () => true;
    map3d._detailMeshes.set('0,0', {});
    const detail = map3d._schematicProjectionFor(placement);
    assert.equal(detail.mode, 'detail');
    assert.ok(Math.abs(detail.y - 20.25) < 1e-9);
    assert.equal(detail.sy, detail.sx);
    // The detail projection is anchored to the live grid, not to a stale
    // sampleWorldHeight value captured when the schematic was stamped.
    grid.forEach(row => row.forEach(cell => { cell.height = 30; }));
    map3d.generator.sampleWorldHeight = () => 999;
    const raisedPlacement = Brush.createPlacement(
        Brush.parse(bytes('tree002.bloxdschem'), 'tree002'),
        { x: 0, y: 31, z: 0 }, { renderY: 30 }
    );
    const raised = map3d._schematicProjectionFor(raisedPlacement);
    assert.ok(Math.abs(raised.y - 30.25) < 1e-9);
    const outsideDetail = Brush.createPlacement(
        Brush.parse(bytes('tree002.bloxdschem'), 'tree002'),
        { x: 100, y: 31, z: 100 }, { renderY: 30 }
    );
    assert.equal(map3d._schematicProjectionFor(outsideDetail).mode, 'coarse');
});

test('terrain export merges placed schematic voxels and project/undo state survives', () => {
    const TerrainGenerator = generatorClass();
    const generator = new TerrainGenerator();
    Object.assign(generator.config, {
        worldSizeX: 64, worldSizeZ: 64, gridResolution: 64,
        flatTerrain: true, baseY: 20, seaLevel: 10,
        minHeight: 20, maxHeight: 30, showWater: false
    });
    generator.generateGrid();
    const schem = Brush.parse(bytes('tree001.bloxdschem'), 'tree001');
    generator.saveStateForUndo();
    generator.placeSchematic(schem, { x: 0, y: 31, z: 0 }, { rotation: 90 });
    assert.equal(generator.schematicPlacements.length, 1);
    const output = generator.exportSchematicBinary();
    const exported = Brush.parse(output, 'export');
    const local = Brush.transformedLocalBlocks(generator.schematicPlacements[0]);
    for (let i = 0; i < local.length; i += 4) {
        assert.equal(voxel(exported.blocks, 32 + local[i], 31 + local[i + 1], 32 + local[i + 2]), local[i + 3]);
    }
    assert.equal(generator.undo(), true);
    assert.equal(generator.schematicPlacements.length, 0);
    assert.equal(generator.redo(), true);
    assert.equal(generator.schematicPlacements.length, 1);
    generator.restoreSnapshot(null);
    assert.equal(generator.schematicPlacements.length, 1);
    const project = JSON.parse(JSON.stringify(generator.exportProjectData()));
    generator.restoreSchematicPlacements([]);
    generator.importProjectData(project);
    assert.equal(generator.schematicPlacements.length, 1);
    assert.equal(countBlocks(generator._schematicChunks), schem.totalBlocks);
});
