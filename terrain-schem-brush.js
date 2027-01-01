/* ============================================================
   Terrain Editor — Schematic brush
   ------------------------------------------------------------
   A small, dependency-free schematic reader plus the editor integration for
   scattering several schematics with one brush gesture.

   The terrain generator itself is a heightmap.  This module keeps a second,
   sparse voxel layer for placed schematics.  The layer is deliberately kept
   separate from customEdits: trees, houses and rocks have overhangs and cannot
   be represented by one height per column.  terrain_editor.js merges this
   layer into its normal chunk export.
   ============================================================ */
(function (global) {
    'use strict';

    const CHUNK = 32;
    const CHUNK_VOL = 32768;
    const AIR = 0;
    let nextPlacementId = 1;
    // Placement block arrays are immutable once created.  Remembering them
    // lets undo/redo and project snapshots share the (potentially large) data
    // instead of copying a whole forest for every history entry.
    const immutableBlockArrays = new WeakSet();

    /* ------------------------------ Avro / RLE ------------------------------ */

    function readUvarint(buf, off) {
        let value = 0;
        let shift = 0;
        for (let i = 0; i < 10; i++) {
            if (off.value >= buf.length) throw new Error('Varint tronqué dans le schematic.');
            const b = buf[off.value++];
            value += (b & 0x7f) * Math.pow(2, shift);
            if ((b & 0x80) === 0) return value;
            shift += 7;
        }
        throw new Error('Varint invalide dans le schematic.');
    }

    function readAvroInt(buf, off) {
        const zigzag = readUvarint(buf, off);
        // Arithmetic rather than >>> keeps large (but still safe) header values
        // from being truncated by JavaScript's 32-bit bit operators.
        return (zigzag & 1)
            ? -(Math.floor(zigzag / 2) + 1)
            : Math.floor(zigzag / 2);
    }

    function readAvroBytes(buf, off) {
        const length = readAvroInt(buf, off);
        if (!Number.isSafeInteger(length) || length < 0 || off.value + length > buf.length) {
            throw new Error('Données RLE tronquées dans le schematic.');
        }
        const result = buf.subarray(off.value, off.value + length);
        off.value += length;
        return result;
    }

    function readAvroString(buf, off) {
        const bytes = readAvroBytes(buf, off);
        return new TextDecoder('utf-8').decode(bytes);
    }

    function decodeRle(bytes) {
        const out = new Int32Array(CHUNK_VOL);
        const off = { value: 0 };
        let at = 0;
        while (at < CHUNK_VOL && off.value < bytes.length) {
            const count = readUvarint(bytes, off);
            const id = readUvarint(bytes, off);
            if (!Number.isSafeInteger(count) || count <= 0) break;
            for (let k = 0; k < count && at < CHUNK_VOL; k++) out[at++] = id;
        }
        return out;
    }

    function chunkArray(map, cx, cy, cz) {
        const key = cx + ',' + cy + ',' + cz;
        let arr = map.get(key);
        if (!arr) {
            arr = new Int32Array(CHUNK_VOL);
            map.set(key, arr);
        }
        return arr;
    }

    function setVoxel(map, x, y, z, id) {
        if (!id) return;
        const cx = Math.floor(x / CHUNK);
        const cy = Math.floor(y / CHUNK);
        const cz = Math.floor(z / CHUNK);
        const lx = x - cx * CHUNK;
        const ly = y - cy * CHUNK;
        const lz = z - cz * CHUNK;
        chunkArray(map, cx, cy, cz)[lx * 1024 + ly * 32 + lz] = id;
    }

    function validDimension(value) {
        return Number.isSafeInteger(value) && value > 0 && value <= 1000000;
    }

    /**
     * Parse the binary .bloxdschem format used by Bloxd/M2B and return the
     * same normalized chunk representation as Schem Placer (minimum corner at
     * 0,0,0).  In particular, chunk record coordinates are relative to the
     * header position; they are not world coordinates by themselves.
     */
    function parseSchematic(buffer, fallbackName) {
        const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || 0);
        if (!buf || buf.length < 4) throw new Error('Fichier vide ou tronqué (pas un .bloxdschem).');
        for (let i = 0; i < 4; i++) {
            if (buf[i] !== 0) throw new Error('Header .bloxdschem invalide — fichier non reconnu.');
        }

        const off = { value: 4 };
        const name = readAvroString(buf, off) || fallbackName || 'schematic';
        const px = readAvroInt(buf, off);
        const py = readAvroInt(buf, off);
        const pz = readAvroInt(buf, off);
        const sx = readAvroInt(buf, off);
        const sy = readAvroInt(buf, off);
        const sz = readAvroInt(buf, off);
        if (![sx, sy, sz].every(validDimension) ||
            ![px, py, pz].every(v => Number.isSafeInteger(v) && Math.abs(v) <= 1000000)) {
            throw new Error('Tailles/position incohérentes dans le header (fichier corrompu ?).');
        }

        // Keep the source chunks until the real bounding box is known.  A
        // second pass then normalizes them without losing partially filled
        // chunks at negative coordinates.
        const raw = new Map();
        while (off.value < buf.length) {
            let count = readAvroInt(buf, off);
            if (count === 0) break;
            if (count < 0) {
                count = -count;
                readAvroInt(buf, off); // Avro block byte count
            }
            if (!Number.isSafeInteger(count) || count < 0 || count > 100000) {
                throw new Error('Nombre de chunks invalide dans le schematic.');
            }
            for (let i = 0; i < count; i++) {
                const cx = readAvroInt(buf, off);
                const cy = readAvroInt(buf, off);
                const cz = readAvroInt(buf, off);
                const rle = readAvroBytes(buf, off);
                const arr = decodeRle(rle);
                const key = cx + ',' + cy + ',' + cz;
                const old = raw.get(key);
                if (old) {
                    // Be liberal with files containing duplicate records: the
                    // later non-air voxel wins, just as it does in a chunk map.
                    for (let k = 0; k < arr.length; k++) if (arr[k]) old.arr[k] = arr[k];
                } else {
                    raw.set(key, { arr, cx, cy, cz });
                }
                if (raw.size > 100000) throw new Error('Fichier anormalement volumineux (>100000 chunks).');
            }
        }

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let totalBlocks = 0;
        raw.forEach((entry) => {
            const { arr, cx, cy, cz } = entry;
            const baseX = px + cx * CHUNK;
            const baseY = py + cy * CHUNK;
            const baseZ = pz + cz * CHUNK;
            for (let i = 0; i < arr.length; i++) {
                const id = arr[i];
                if (!id) continue;
                const x = baseX + (i >> 10);
                const y = baseY + ((i >> 5) & 31);
                const z = baseZ + (i & 31);
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (z < minZ) minZ = z;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
                if (z > maxZ) maxZ = z;
                totalBlocks++;
            }
        });
        if (!totalBlocks) throw new Error('Schematic vide (aucun bloc).');

        const blocks = new Map();
        raw.forEach((entry) => {
            const { arr, cx, cy, cz } = entry;
            const baseX = px + cx * CHUNK - minX;
            const baseY = py + cy * CHUNK - minY;
            const baseZ = pz + cz * CHUNK - minZ;
            for (let i = 0; i < arr.length; i++) {
                const id = arr[i];
                if (!id) continue;
                const x = baseX + (i >> 10);
                const y = baseY + ((i >> 5) & 31);
                const z = baseZ + (i & 31);
                setVoxel(blocks, x, y, z, id);
            }
        });

        const size = { x: maxX - minX + 1, y: maxY - minY + 1, z: maxZ - minZ + 1 };
        return {
            name,
            version: 0,
            blocks,
            nonEmptyChunks: blocks.size,
            totalBlocks,
            rawMin: { x: minX, y: minY, z: minZ },
            rawPos: { x: px, y: py, z: pz },
            rawSize: { x: sx, y: sy, z: sz },
            aabb: { minX: 0, minY: 0, minZ: 0, maxX: size.x - 1, maxY: size.y - 1, maxZ: size.z - 1 },
            size
        };
    }

    /** Read the JSON schematic variant accepted by Schem Placer as well. */
    function parseJsonSchematic(input, fallbackName) {
        let parsed = input;
        if (input instanceof Uint8Array || input instanceof ArrayBuffer) {
            const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
            parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        } else if (typeof input === 'string') {
            parsed = JSON.parse(input);
        }
        const list = Array.isArray(parsed) ? parsed : (parsed && (parsed.blocks || parsed.data));
        if (!Array.isArray(list)) throw new Error('JSON sans liste de blocs (blocks[]) — format non supporté.');
        const blocks = [];
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const b of list) {
            if (!b || b.id === undefined || b.id === null || b.id === 0) continue;
            const id = typeof b.id === 'number' ? b.id | 0 : Number(b.id) | 0;
            const x = Number(b.x), y = Number(b.y), z = Number(b.z);
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !id) continue;
            const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
            blocks.push(ix, iy, iz, id);
            minX = Math.min(minX, ix); minY = Math.min(minY, iy); minZ = Math.min(minZ, iz);
            maxX = Math.max(maxX, ix); maxY = Math.max(maxY, iy); maxZ = Math.max(maxZ, iz);
        }
        if (!blocks.length) throw new Error('Schematic vide (aucun bloc).');
        const chunkMap = new Map();
        for (let i = 0; i < blocks.length; i += 4) {
            setVoxel(chunkMap, blocks[i] - minX, blocks[i + 1] - minY, blocks[i + 2] - minZ, blocks[i + 3]);
        }
        const size = { x: maxX - minX + 1, y: maxY - minY + 1, z: maxZ - minZ + 1 };
        return {
            name: fallbackName || (parsed && parsed.name) || 'schematic',
            blocks: chunkMap,
            nonEmptyChunks: chunkMap.size,
            totalBlocks: blocks.length / 4,
            rawMin: { x: minX, y: minY, z: minZ },
            rawPos: { x: 0, y: 0, z: 0 },
            rawSize: { ...size },
            aabb: { minX: 0, minY: 0, minZ: 0, maxX: size.x - 1, maxY: size.y - 1, maxZ: size.z - 1 },
            size
        };
    }

    /** Flatten a normalized chunk map to [x,y,z,id, x,y,z,id, ...]. */
    function flatBlocks(schem) {
        if (!schem) return [];
        if (Array.isArray(schem.blocks)) return schem.blocks.slice();
        if (!(schem.blocks instanceof Map)) return [];
        const out = [];
        schem.blocks.forEach((arr, key) => {
            const p = key.split(',').map(Number);
            if (p.length !== 3 || p.some(n => !Number.isFinite(n))) return;
            const [cx, cy, cz] = p;
            for (let i = 0; i < arr.length; i++) {
                const id = arr[i];
                if (!id) continue;
                out.push(cx * CHUNK + (i >> 10), cy * CHUNK + ((i >> 5) & 31), cz * CHUNK + (i & 31), id);
            }
        });
        return out;
    }

    function normalizeRotation(rotation) {
        const value = Number(rotation) || 0;
        return ((Math.round(value / 90) * 90) % 360 + 360) % 360;
    }

    function dimensionsFromFlat(blocks) {
        let maxX = 0, maxY = 0, maxZ = 0;
        for (let i = 0; i + 3 < blocks.length; i += 4) {
            maxX = Math.max(maxX, blocks[i]);
            maxY = Math.max(maxY, blocks[i + 1]);
            maxZ = Math.max(maxZ, blocks[i + 2]);
        }
        return { x: maxX + 1, y: maxY + 1, z: maxZ + 1 };
    }

    function makePlacementId() {
        return 'schem_' + Date.now().toString(36) + '_' + (nextPlacementId++).toString(36);
    }

    /** Create an immutable placement description from a parsed schematic. */
    function createPlacement(schem, anchor, options) {
        options = options || {};
        // The source array is never mutated. Sharing it between placements is
        // important when a brush stamps dozens of copies of the same tree.
        const blocks = Array.isArray(schem?.blocks) ? schem.blocks : flatBlocks(schem);
        if (!blocks.length) throw new Error('Impossible de placer un schematic vide.');
        immutableBlockArrays.add(blocks);
        const size = schem.size ? { x: schem.size.x, y: schem.size.y, z: schem.size.z } : dimensionsFromFlat(blocks);
        const renderY = options.renderY === undefined || options.renderY === null
            ? null : Math.round(Number(options.renderY));
        return {
            id: options.id || makePlacementId(),
            name: schem.name || options.name || 'schematic',
            type: schem.type || options.type || '',
            x: Math.round(Number(anchor.x) || 0),
            y: Math.round(Number(anchor.y) || 0),
            z: Math.round(Number(anchor.z) || 0),
            // `y` is the first exported block. `renderY` optionally records the
            // visual ground height (the coarse/detail terrain draws its top at
            // that height rather than at the top face of the exported block).
            renderY: Number.isFinite(renderY) ? renderY : null,
            rotation: normalizeRotation(options.rotation),
            size: { x: size.x, y: size.y, z: size.z },
            blocks
        };
    }

    // Cache by the immutable block array, not by the placement object. A brush
    // commonly stamps the same parsed schematic dozens of times; all those
    // records can then share both the transformed voxels and the mesh geometry.
    const transformedCache = new WeakMap();

    function placementCacheKey(record, blocks) {
        const size = record.size || dimensionsFromFlat(blocks);
        return normalizeRotation(record.rotation) + ':' + size.x + ',' + size.y + ',' + size.z;
    }

    /** Local block coordinates relative to the placement's centre pivot. */
    function transformedLocalBlocks(record) {
        const blocks = Array.isArray(record.blocks) ? record.blocks : [];
        if (!blocks.length) return [];
        let byBlocks = transformedCache.get(blocks);
        if (!byBlocks) {
            byBlocks = new Map();
            transformedCache.set(blocks, byBlocks);
        }
        const key = placementCacheKey(record, blocks);
        if (byBlocks.has(key)) return byBlocks.get(key);
        const size = record.size || dimensionsFromFlat(blocks);
        const ox = Math.floor(size.x / 2);
        const oz = Math.floor(size.z / 2);
        const rotation = normalizeRotation(record.rotation);
        const out = [];
        for (let i = 0; i + 3 < blocks.length; i += 4) {
            const dx = blocks[i] - ox;
            const dz = blocks[i + 2] - oz;
            let x, z;
            if (rotation === 90) { x = -dz; z = dx; }
            else if (rotation === 180) { x = -dx; z = -dz; }
            else if (rotation === 270) { x = dz; z = -dx; }
            else { x = dx; z = dz; }
            out.push(x, blocks[i + 1], z, blocks[i + 3]);
        }
        byBlocks.set(key, out);
        return out;
    }

    function chunksFromFlat(blocks) {
        const map = new Map();
        for (let i = 0; i + 3 < blocks.length; i += 4) {
            setVoxel(map, Math.round(blocks[i]), Math.round(blocks[i + 1]), Math.round(blocks[i + 2]), blocks[i + 3]);
        }
        return map;
    }

    function chunksForPlacement(record) {
        return chunksFromFlat(transformedLocalBlocks(record));
    }

    /* ------------------------- generator voxel layer ------------------------ */

    function exportHalfKey(generator) {
        const config = generator.config || {};
        return (Number(config.worldSizeX) || 0) / 2 + ',' + (Number(config.worldSizeZ) || 0) / 2;
    }

    function addRecordToExportChunks(generator, record) {
        const config = generator.config || {};
        const halfX = (Number(config.worldSizeX) || 0) / 2;
        const halfZ = (Number(config.worldSizeZ) || 0) / 2;
        const local = transformedLocalBlocks(record);
        const chunks = generator._schematicChunks;
        for (let i = 0; i + 3 < local.length; i += 4) {
            const x = Math.round(record.x + local[i] + halfX);
            const y = Math.round(record.y + local[i + 1]);
            const z = Math.round(record.z + local[i + 2] + halfZ);
            setVoxel(chunks, x, y, z, local[i + 3]);
            if (y > generator._schematicMaxY) generator._schematicMaxY = y;
        }
    }

    function rebuildGenerator(generator) {
        generator._schematicChunks = new Map();
        generator._schematicMaxY = -Infinity;
        const placements = Array.isArray(generator.schematicPlacements) ? generator.schematicPlacements : [];
        for (const record of placements) addRecordToExportChunks(generator, record);
        generator._schematicHalfKey = exportHalfKey(generator);
        generator._schematicRev = (generator._schematicRev || 0) + 1;
        if (global.map3dInstance) global.map3dInstance._schematicDirty = true;
        return generator;
    }

    function ensureGenerator(generator) {
        if (!generator) throw new Error('Generator requis.');
        if (!Array.isArray(generator.schematicPlacements)) generator.schematicPlacements = [];
        const key = exportHalfKey(generator);
        if (!generator._schematicChunks || generator._schematicHalfKey !== key) rebuildGenerator(generator);
        return generator;
    }

    function addPlacement(generator, record) {
        ensureGenerator(generator);
        if (Array.isArray(record.blocks)) immutableBlockArrays.add(record.blocks);
        generator.schematicPlacements.push(record);
        addRecordToExportChunks(generator, record);
        generator._schematicRev = (generator._schematicRev || 0) + 1;
        if (global.map3dInstance) global.map3dInstance._schematicDirty = true;
        return record;
    }

    function normalizeRecord(record, index) {
        if (!record) return null;
        let blocks;
        const reusable = Array.isArray(record.blocks) && immutableBlockArrays.has(record.blocks);
        if (reusable) {
            blocks = record.blocks;
        } else if (Array.isArray(record.blocks)) {
            if (record.blocks.length && Array.isArray(record.blocks[0])) {
                blocks = [];
                for (const b of record.blocks) {
                    if (!b) continue;
                    if (Array.isArray(b)) blocks.push(Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3]));
                    else blocks.push(Number(b.x), Number(b.y), Number(b.z), Number(b.id));
                }
            } else blocks = record.blocks.slice();
        } else if (record.blocks instanceof Map) {
            blocks = flatBlocks(record);
        } else return null;
        let clean = blocks;
        if (!reusable) {
            clean = [];
            for (let i = 0; i + 3 < blocks.length; i += 4) {
                const x = Math.round(Number(blocks[i]));
                const y = Math.round(Number(blocks[i + 1]));
                const z = Math.round(Number(blocks[i + 2]));
                const id = Math.round(Number(blocks[i + 3]));
                if ([x, y, z, id].every(Number.isFinite) && id) clean.push(x, y, z, id);
            }
            immutableBlockArrays.add(clean);
        }
        if (!clean.length) return null;
        const size = record.size && [record.size.x, record.size.y, record.size.z].every(v => Number.isFinite(Number(v)))
            ? { x: Math.max(1, Math.round(Number(record.size.x))), y: Math.max(1, Math.round(Number(record.size.y))), z: Math.max(1, Math.round(Number(record.size.z))) }
            : dimensionsFromFlat(clean);
        const renderY = record.renderY !== null && record.renderY !== undefined && Number.isFinite(Number(record.renderY))
            ? Math.round(Number(record.renderY)) : null;
        return {
            id: String(record.id || ('schem_restored_' + index + '_' + Date.now().toString(36))),
            name: String(record.name || 'schematic'),
            type: String(record.type || ''),
            x: Math.round(Number(record.x) || 0),
            y: Math.round(Number(record.y) || 0),
            z: Math.round(Number(record.z) || 0),
            renderY,
            rotation: normalizeRotation(record.rotation),
            size,
            blocks: clean
        };
    }

    function restorePlacements(generator, data) {
        const list = Array.isArray(data) ? data : [];
        generator.schematicPlacements = list.map(normalizeRecord).filter(Boolean);
        rebuildGenerator(generator);
        return generator.schematicPlacements;
    }

    function serializePlacements(generator) {
        // Placement records and their flat block arrays are immutable.  A
        // shallow copy is enough for undo snapshots and avoids copying an
        // entire forest on every pointerdown.
        return (generator.schematicPlacements || []).map(record => ({
            id: record.id,
            name: record.name,
            type: record.type || '',
            x: record.x,
            y: record.y,
            z: record.z,
            renderY: record.renderY ?? null,
            rotation: record.rotation,
            size: { ...record.size },
            blocks: record.blocks
        }));
    }

    function getExportChunk(generator, tx, cy, tz) {
        ensureGenerator(generator);
        return generator._schematicChunks.get(tx + ',' + cy + ',' + tz) || null;
    }

    function getExportMaxY(generator) {
        ensureGenerator(generator);
        return generator._schematicMaxY;
    }

    function removePlacementsInRadius(generator, x, z, radius) {
        const r2 = radius * radius;
        const before = generator.schematicPlacements.length;
        generator.schematicPlacements = generator.schematicPlacements.filter(p => {
            const dx = p.x - x, dz = p.z - z;
            return dx * dx + dz * dz > r2;
        });
        if (generator.schematicPlacements.length !== before) rebuildGenerator(generator);
        return before - generator.schematicPlacements.length;
    }

    /* --------------------------- generator API ------------------------------ */

    function installGeneratorApi(globalObject) {
        const proto = globalObject.TerrainGenerator && globalObject.TerrainGenerator.prototype;
        if (!proto || proto.__schematicBrushInstalled) return;
        proto.__schematicBrushInstalled = true;

        proto.ensureSchematicState = function () { return ensureGenerator(this); };
        proto.placeSchematic = function (schem, anchor, options) {
            const record = schem && schem.id && Array.isArray(schem.blocks) && schem.size
                ? schem
                : createPlacement(schem, anchor, options);
            return addPlacement(this, record);
        };
        proto.getSerializedSchematicPlacements = function () { return serializePlacements(this); };
        proto.restoreSchematicPlacements = function (data) { return restorePlacements(this, data); };
        proto.getSchematicExportChunk = function (tx, cy, tz) { return getExportChunk(this, tx, cy, tz); };
        proto.getSchematicExportMaxY = function () { return getExportMaxY(this); };
        proto.removeSchematicsInRadius = function (x, z, radius) { return removePlacementsInRadius(this, x, z, radius); };

        const originalSave = proto.saveStateForUndo;
        proto.saveStateForUndo = function () {
            const result = originalSave.apply(this, arguments);
            const snapshot = this.undoStack && this.undoStack[this.undoStack.length - 1];
            if (snapshot) snapshot.schematicPlacements = serializePlacements(this);
            return result;
        };

        const originalUndo = proto.undo;
        proto.undo = function () {
            const before = serializePlacements(this);
            const previous = this.undoStack && this.undoStack[this.undoStack.length - 1];
            if (previous && !previous.schematicPlacements) previous.schematicPlacements = [];
            const result = originalUndo.apply(this, arguments);
            if (result && this.redoStack && this.redoStack.length) {
                this.redoStack[this.redoStack.length - 1].schematicPlacements = before;
            }
            return result;
        };

        const originalRedo = proto.redo;
        proto.redo = function () {
            const before = serializePlacements(this);
            const next = this.redoStack && this.redoStack[this.redoStack.length - 1];
            if (next && !next.schematicPlacements) next.schematicPlacements = [];
            const result = originalRedo.apply(this, arguments);
            if (result && this.undoStack && this.undoStack.length) {
                this.undoStack[this.undoStack.length - 1].schematicPlacements = before;
            }
            return result;
        };

        const originalRestore = proto.restoreSnapshot;
        proto.restoreSnapshot = function (snapshot) {
            const result = originalRestore.apply(this, arguments);
            // A null snapshot is a no-op in the base editor; do not erase the
            // current object layer when callers use it that way.
            if (snapshot) restorePlacements(this, snapshot.schematicPlacements || []);
            return result;
        };

        const originalExportProject = proto.exportProjectData;
        proto.exportProjectData = function () {
            const data = originalExportProject.apply(this, arguments);
            data.schematicPlacements = serializePlacements(this);
            return data;
        };

        const originalImportProject = proto.importProjectData;
        proto.importProjectData = function (data) {
            const result = originalImportProject.apply(this, arguments);
            restorePlacements(this, data && data.schematicPlacements ? data.schematicPlacements : []);
            return result;
        };

        const originalLoadPreset = proto.loadPreset;
        proto.loadPreset = function (key) {
            const preset = this.presets && this.presets[key];
            const result = originalLoadPreset.apply(this, arguments);
            // An unknown preset is a no-op, including for the new voxel layer.
            if (preset) restorePlacements(this, preset.schematicPlacements || []);
            return result;
        };
    }

    /* ------------------------------ 3D overlay ------------------------------ */

    const renderCache = new WeakMap();

    function renderCacheFor(record) {
        const blocks = Array.isArray(record.blocks) ? record.blocks : record;
        let byBlocks = renderCache.get(blocks);
        if (!byBlocks) {
            byBlocks = new Map();
            renderCache.set(blocks, byBlocks);
        }
        return byBlocks;
    }

    // Match the bilinear height used by Map3D's coarse/detail terrain.  Using
    // the grid directly (rather than sampleWorldHeight) also stays correct
    // after fine custom edits have been painted over a coarse cell.
    function schematicGroundHeight(generator, wx, wz) {
        const meta = generator.currentGridMeta;
        const grid = generator.grid;
        if (!meta || !grid || !grid.length) {
            return generator.sampleWorldHeight ? generator.sampleWorldHeight(wx, wz) : 0;
        }
        const resX = meta.resX || grid.length;
        const resZ = meta.resZ || (grid[0] ? grid[0].length : 0);
        const fx = (wx - meta.startWorldX) / meta.stepX - 0.5;
        const fz = (wz - meta.startWorldZ) / meta.stepZ - 0.5;
        const x0 = Math.max(0, Math.min(resX - 1, Math.floor(fx)));
        const z0 = Math.max(0, Math.min(resZ - 1, Math.floor(fz)));
        const x1 = Math.min(resX - 1, x0 + 1);
        const z1 = Math.min(resZ - 1, z0 + 1);
        const tx = Math.max(0, Math.min(1, fx - x0));
        const tz = Math.max(0, Math.min(1, fz - z0));
        const h00 = grid[x0] && grid[x0][z0] ? grid[x0][z0].height : 0;
        const h10 = grid[x1] && grid[x1][z0] ? grid[x1][z0].height : h00;
        const h01 = grid[x0] && grid[x0][z1] ? grid[x0][z1].height : h00;
        const h11 = grid[x1] && grid[x1][z1] ? grid[x1][z1].height : h10;
        return h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) +
            h01 * (1 - tx) * tz + h11 * tx * tz;
    }

    function renderGeometry(record) {
        const cache = renderCacheFor(record);
        const key = placementCacheKey(record, Array.isArray(record.blocks) ? record.blocks : []);
        if (cache.has(key)) return cache.get(key);
        const voxel = global.BloxdVoxel;
        if (!voxel || typeof voxel.meshCombined !== 'function') return null;
        const chunks = chunksForPlacement(record);
        if (!chunks.size) return null;
        const geometry = voxel.meshCombined(chunks);
        if (!geometry || !geometry.indices.length) return null;
        const colors = new Float32Array(geometry.blockIds.length * 3);
        const colorCache = new Map();
        for (let i = 0; i < geometry.blockIds.length; i++) {
            const id = geometry.blockIds[i];
            let rgb = colorCache.get(id);
            if (!rgb) {
                if (global.BloxdBlockColors && typeof global.BloxdBlockColors.rgb === 'function') {
                    rgb = global.BloxdBlockColors.rgb(id);
                } else {
                    const hex = global.BloxdBlockColors && typeof global.BloxdBlockColors.hex === 'function'
                        ? global.BloxdBlockColors.hex(id) : 0x808080;
                    rgb = [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
                }
                colorCache.set(id, rgb);
            }
            colors[i * 3] = rgb[0]; colors[i * 3 + 1] = rgb[1]; colors[i * 3 + 2] = rgb[2];
        }
        const result = { geometry, colors };
        cache.set(key, result);
        return result;
    }

    function installMap3dApi(globalObject) {
        const proto = globalObject.Map3D && globalObject.Map3D.prototype;
        if (!proto || proto.__schematicBrushInstalled) return;
        proto.__schematicBrushInstalled = true;

        proto._getSchematicMaterial = function () {
            if (this._schematicMaterial) return this._schematicMaterial;
            const B = globalObject.BABYLON;
            if (!B) return null;
            const material = new B.StandardMaterial('schematicBrushMat', this.scene);
            material.diffuseColor = new B.Color3(1, 1, 1);
            material.specularColor = new B.Color3(0.03, 0.03, 0.03);
            material.specularPower = 64;
            if (globalObject.BloxdTextures) globalObject.BloxdTextures.install(material);
            material.freeze();
            this._schematicMaterial = material;
            return material;
        };

        proto._schematicDetailAt = function (record) {
            if (!record || !this.detailGroup || !this.detailGroup.isEnabled() ||
                !this._detailMeshes || !this._detailMeshes.size) return false;
            const generator = this.generator;
            const chunkSize = generator.detailChunkSize ? generator.detailChunkSize() : 16;
            const cx = Math.floor(record.x / chunkSize);
            const cz = Math.floor(record.z / chunkSize);
            // Detail chunks are local to the camera. A global detail/coarse
            // switch would incorrectly compress schematics far away from the
            // loaded overlay, where the coarse terrain is still displayed.
            return !!this._detailMeshes.get(cx + ',' + cz);
        };

        proto._schematicProjectionFor = function (record) {
            const meta = this._geomMeta;
            const gridMeta = this.generator && this.generator.currentGridMeta;
            if (!meta || !gridMeta || !record) return null;
            const sx = meta.scale / gridMeta.stepX;
            const sz = meta.scale / gridMeta.stepZ;
            const sy = sx; // schematics stay cubic, just like the 1:1 overlay
            const x = (record.x - gridMeta.startWorldX) / gridMeta.stepX * meta.scale - meta.halfSizeX;
            const z = (record.z - gridMeta.startWorldZ) / gridMeta.stepZ * meta.scale - meta.halfSizeZ;
            const renderY = Number.isFinite(record.renderY) ? record.renderY : record.y;
            // The existing detail renderer uses cubic blocks near the camera,
            // while the coarse terrain uses world-height units. Follow the
            // active representation so a schematic neither floats nor sinks
            // when the detail overlay appears or disappears.
            const detail = this._schematicDetailAt(record);
            if (!detail) return { x, y: renderY, z, sx, sy, sz, mode: 'coarse' };
            const base = schematicGroundHeight(this.generator, record.x, record.z);
            return { x, y: base + (renderY - base) * sy + 0.25, z, sx, sy, sz, mode: 'detail' };
        };

        proto.updateSchematicProjection = function () {
            if (!this._schematicMeshes || !this._geomMeta) return;
            let changed = false;
            for (const record of this.generator.schematicPlacements || []) {
                const mesh = this._schematicMeshes.get(record.id);
                const projection = mesh && this._schematicProjectionFor(record);
                if (!mesh || !projection) continue;
                const key = [projection.mode, projection.x, projection.y, projection.z,
                    projection.sx, projection.sy, projection.sz].join(',');
                if (mesh._schematicProjectionKey === key) continue;
                mesh.position.set(projection.x, projection.y, projection.z);
                mesh.scaling.set(projection.sx, projection.sy, projection.sz);
                mesh._schematicProjectionKey = key;
                changed = true;
            }
            if (changed) {
                this._needsRender = true;
                if (this._requestShadowRefresh) this._requestShadowRefresh();
            }
        };

        proto._createSchematicMesh = function (record) {
            const B = globalObject.BABYLON;
            const rendered = renderGeometry(record);
            if (!B || !rendered || !this._geomMeta) return null;
            const { geometry, colors } = rendered;
            const meta = this._geomMeta;
            const gridMeta = this.generator.currentGridMeta;
            if (!gridMeta) return null;
            const vertices = new B.VertexData();
            vertices.positions = geometry.positions;
            vertices.normals = geometry.normals;
            vertices.indices = geometry.indices;
            vertices.colors = colors;
            const mesh = new B.Mesh('schematic_' + record.id, this.scene);
            vertices.applyToMesh(mesh, true);
            if (globalObject.BloxdTextures) {
                globalObject.BloxdTextures.apply(mesh, {
                    positions: geometry.positions,
                    normals: geometry.normals,
                    colors
                }, geometry.blockIds);
            }
            mesh.material = this._getSchematicMaterial();
            mesh.isPickable = false; // keep terrain picking for the brush
            mesh.receiveShadows = true;
            mesh.metadata = { schematicPlacement: true };
            mesh._schematicRecord = record;
            if (!this.schematicGroup) this.schematicGroup = new B.TransformNode('schematicBrushGroup', this.scene);
            mesh.parent = this.schematicGroup;

            const projection = this._schematicProjectionFor(record);
            if (!projection) { mesh.dispose(); return null; }
            mesh.position.set(projection.x, projection.y, projection.z);
            mesh.scaling.set(projection.sx, projection.sy, projection.sz);
            mesh._schematicProjectionKey = [projection.mode, projection.x, projection.y, projection.z,
                projection.sx, projection.sy, projection.sz].join(',');
            return mesh;
        };

        /** Reconcile meshes instead of rebuilding the whole forest on a stamp. */
        proto.syncSchematicOverlay = function () {
            if (!this.scene || !this.generator) return;
            if (this.container && this.container.offsetParent === null) {
                this._schematicDirty = true;
                return;
            }
            const rev = this.generator._schematicRev || 0;
            if (!this._schematicDirty && rev === this._schematicRenderedRev && this._schematicMeshes) {
                // Terrain/detail rebuilds can change the projection without a
                // placement revision, so still reconcile the existing meshes.
                if (this.updateSchematicProjection) this.updateSchematicProjection();
                return;
            }
            if (!this._geomMeta) { this._schematicDirty = true; return; }
            const placements = this.generator.schematicPlacements || [];
            if (!this._schematicMeshes) this._schematicMeshes = new Map();
            const seen = new Set();
            for (const record of placements) {
                if (!record || seen.has(record.id)) continue;
                seen.add(record.id);
                let mesh = this._schematicMeshes.get(record.id);
                // Restoring a project can reuse an id with different voxels or
                // rotation. Never keep the old mesh under that id in that case.
                if (mesh && mesh._schematicRecord !== record) {
                    mesh.dispose();
                    this._schematicMeshes.delete(record.id);
                    mesh = null;
                }
                if (!mesh) {
                    mesh = this._createSchematicMesh(record);
                    if (mesh) this._schematicMeshes.set(record.id, mesh);
                }
            }
            for (const [id, mesh] of this._schematicMeshes) {
                if (!seen.has(id)) {
                    if (mesh) mesh.dispose();
                    this._schematicMeshes.delete(id);
                }
            }
            this._schematicRenderedRev = rev;
            this._schematicDirty = false;
            if (this.updateSchematicProjection) this.updateSchematicProjection();
            this._needsRender = true;
        };

        const originalUpdateTerrain = proto.updateTerrain;
        proto.updateTerrain = function () {
            const result = originalUpdateTerrain.apply(this, arguments);
            if (this.syncSchematicOverlay) this.syncSchematicOverlay();
            return result;
        };

        // Detail overlay visibility changes without a terrain revision. Run the
        // inexpensive reconciliation here as well, so placements appear after
        // switching 2D -> 3D and follow the active vertical projection.
        const originalMaybeDetail = proto._maybeUpdateDetailOverlay;
        if (originalMaybeDetail) {
            proto._maybeUpdateDetailOverlay = function () {
                const result = originalMaybeDetail.apply(this, arguments);
                if (this.syncSchematicOverlay) this.syncSchematicOverlay();
                if (this.updateSchematicProjection) this.updateSchematicProjection();
                return result;
            };
        }

        const originalApply3D = proto.applyBrush3D;
        proto.applyBrush3D = function (point, normal, tool, radius, intensity, activeBiome) {
            const manager = globalObject.schemBrushManager;
            if (tool === 'schem' && manager) {
                if (!this.generator || !this.generator.grid || !this.generator.grid.length) return;
                const grid = this.generator.grid;
                const resX = grid.length;
                const resZ = grid[0] ? grid[0].length : 0;
                const scale = 3.5;
                const centerGx = Math.floor((point.x + (resX * scale) / 2) / scale);
                const centerGz = Math.floor((point.z + (resZ * scale) / 2) / scale);
                const changed = manager.applyAt(centerGx, centerGz);
                if (changed) {
                    this._needsRender = true;
                    if (globalObject.map2dInstance) globalObject.map2dInstance.requestRender();
                }
                return;
            }
            return originalApply3D.apply(this, arguments);
        };
    }

    /* ------------------------------- 2D/UI ---------------------------------- */

    function installMap2dApi(globalObject) {
        const proto = globalObject.Map2D && globalObject.Map2D.prototype;
        if (!proto || proto.__schematicBrushInstalled) return;
        proto.__schematicBrushInstalled = true;

        // A lightweight top-down footprint makes placements visible even while
        // the user is working in the 2D editor (the full voxel meshes live in
        // the 3D view). It is drawn before the existing brush cursor.
        proto.renderSchematicOverlay = function (ctx) {
            const placements = this.generator.schematicPlacements || [];
            const meta = this.generator.currentGridMeta;
            if (!placements.length || !meta || !ctx) return;
            ctx.save();
            for (const p of placements) {
                const px = this.panX + (p.x - meta.startWorldX) / meta.stepX * this.zoom;
                const py = this.panY + (p.z - meta.startWorldZ) / meta.stepZ * this.zoom;
                if (px < -30 || py < -30 || px > this.canvas.width + 30 || py > this.canvas.height + 30) continue;
                const footprint = Math.max(p.size?.x || 1, p.size?.z || 1);
                const radius = Math.max(4, footprint / Math.max(meta.stepX, meta.stepZ) * this.zoom);
                const type = p.type || (p.name || '').replace(/[0-9].*$/, '');
                ctx.fillStyle = type === 'tree' ? 'rgba(34, 197, 94, 0.78)'
                    : type === 'house' ? 'rgba(251, 146, 60, 0.78)'
                    : type === 'rock' ? 'rgba(148, 163, 184, 0.78)' : 'rgba(56, 189, 248, 0.78)';
                ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1.25; ctx.stroke();
                ctx.beginPath(); ctx.arc(px, py, Math.max(1.25, radius * 0.28), 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'; ctx.fill();
            }
            ctx.restore();
        };

        const original = proto.applyToolAt;
        proto.applyToolAt = function (gx, gz) {
            const manager = globalObject.schemBrushManager;
            if (this.activeTool === 'schem' && manager) {
                const changed = manager.applyAt(gx, gz);
                if (changed) this.requestRender();
                return;
            }
            return original.apply(this, arguments);
        };
    }

    function installI18n(globalObject) {
        const i18n = globalObject.I18N;
        if (!i18n || !i18n.dict) return;
        const fr = {
            toolSchem: '<i class="fas fa-tree"></i><span>Schematics</span>',
            toolSchemTitle: 'Disperser plusieurs schematics (arbres, maisons, rochers)',
            secSchemBrush: 'Brush Schematics',
            btnOpenSchemLibrary: 'Choisir des schematics',
            labelSchemCount: 'Schematics par passage',
            labelSchemSpacing: 'Espacement minimum (blocs)',
            labelSchemRotation: 'Rotation aléatoire',
            schemBrushHint: 'Clique ou glisse sur la carte pour semer les schematics sélectionnés.',
            schemLibraryTitle: 'Bibliothèque de schematics',
            schemLibrarySearch: 'Rechercher un schematic…',
            schemLibraryConfirm: 'Utiliser la sélection',
            schemLibraryCancel: 'Annuler',
            schemLibraryImport: 'Importer .bloxdschem'
        };
        const en = {
            toolSchem: '<i class="fas fa-tree"></i><span>Schematics</span>',
            toolSchemTitle: 'Scatter several schematics (trees, houses, rocks)',
            secSchemBrush: 'Schematic brush',
            btnOpenSchemLibrary: 'Choose schematics',
            labelSchemCount: 'Schematics per pass',
            labelSchemSpacing: 'Minimum spacing (blocks)',
            labelSchemRotation: 'Random rotation',
            schemBrushHint: 'Click or drag on the map to scatter the selected schematics.',
            schemLibraryTitle: 'Schematic library',
            schemLibrarySearch: 'Search a schematic…',
            schemLibraryConfirm: 'Use selection',
            schemLibraryCancel: 'Cancel',
            schemLibraryImport: 'Import .bloxdschem'
        };
        Object.assign(i18n.dict.fr || (i18n.dict.fr = {}), fr);
        Object.assign(i18n.dict.en || (i18n.dict.en = {}), en);
    }

    function tr(globalObject, fr, en) {
        return globalObject.I18N && globalObject.I18N.lang === 'fr' ? fr : en;
    }

    function rng32(seed) {
        let a = seed >>> 0;
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    class SchematicBrushManager {
        constructor(generator, map2d, map3d, ui) {
            this.generator = generator;
            this.map2d = map2d;
            this.map3d = map3d;
            this.ui = ui;
            this.catalog = [];
            this.loaded = new Map();
            this.selectedSchematics = [];
            this.confirmedIds = new Set();
            this.pendingIds = new Set();
            this.category = 'tree';
            this.query = '';
            this.params = { count: 12, spacing: 14, randomRotation: true };
            this._catalogPromise = null;
            this._stampSerial = 0;
            this._lastStamp = null;
            this._overlayTimer = null;
            this._previewObserver = null;
        }

        init() {
            if (this.generator.ensureSchematicState) this.generator.ensureSchematicState();
            const tool = document.getElementById('tool-schem');
            if (tool) tool.addEventListener('click', () => this.activate(true));
            const open = document.getElementById('btn-open-schem-library');
            if (open) open.addEventListener('click', () => this.openLibrary());
            const clear = document.getElementById('btn-clear-schem-selection');
            if (clear) clear.addEventListener('click', () => {
                this.selectedSchematics = [];
                this.confirmedIds.clear();
                this.pendingIds.clear();
                this.refreshSelectionSummary();
            });
            const count = document.getElementById('schem-count');
            const spacing = document.getElementById('schem-spacing');
            const rotation = document.getElementById('schem-random-rotation');
            if (count) count.addEventListener('input', () => {
                this.params.count = Math.max(1, Math.min(40, parseInt(count.value, 10) || 12));
                const label = document.getElementById('val-schem-count');
                if (label) label.textContent = this.params.count;
            });
            if (spacing) spacing.addEventListener('input', () => {
                this.params.spacing = Math.max(2, Math.min(128, parseInt(spacing.value, 10) || 14));
                const label = document.getElementById('val-schem-spacing');
                if (label) label.textContent = this.params.spacing;
            });
            if (rotation) rotation.addEventListener('change', () => { this.params.randomRotation = rotation.checked; });
            document.querySelectorAll('.tool-btn').forEach(button => {
                button.addEventListener('click', () => {
                    if (button.id !== 'tool-schem') this.hideParams();
                });
            });
            this.refreshSelectionSummary();
        }

        activate(openLibrary) {
            document.querySelectorAll('.tool-btn').forEach(button => button.classList.remove('active'));
            const tool = document.getElementById('tool-schem');
            if (tool) tool.classList.add('active');
            this.map2d.activeTool = 'schem';
            const stamp = document.getElementById('stamp-params');
            const flatten = document.getElementById('flatten-params');
            if (stamp) stamp.style.display = 'none';
            if (flatten) flatten.style.display = 'none';
            this.showParams();
            if (openLibrary) this.openLibrary();
        }

        showParams() {
            const panel = document.getElementById('schem-params');
            if (panel) panel.style.display = 'block';
        }

        hideParams() {
            const panel = document.getElementById('schem-params');
            if (panel) panel.style.display = 'none';
        }

        refreshSelectionSummary() {
            const el = document.getElementById('schem-selection-summary');
            if (!el) return;
            const n = this.selectedSchematics.length;
            if (!n) {
                el.textContent = tr(global, 'Aucun schematic sélectionné', 'No schematic selected');
                return;
            }
            const names = this.selectedSchematics.slice(0, 3).map(s => s.name).join(', ');
            const more = n > 3 ? ' +' + (n - 3) + '…' : '';
            el.textContent = names + more + ' · ' + n + tr(global, ' schematic(s)', ' schematic(s)');
        }

        async loadCatalog() {
            if (this._catalogPromise) return this._catalogPromise;
            this._catalogPromise = (async () => {
                const response = await fetch('schems/index.json', { cache: 'no-cache' });
                if (!response.ok) throw new Error('Impossible de charger schems/index.json (' + response.status + ').');
                const data = await response.json();
                if (!data || !Array.isArray(data.assets)) throw new Error('Index de schematics invalide.');
                const custom = this.catalog.filter(entry => entry.custom);
                this.catalog = data.assets.map(entry => ({ ...entry })).concat(custom);
                return this.catalog;
            })().catch(error => {
                this._catalogPromise = null;
                throw error;
            });
            return this._catalogPromise;
        }

        async loadEntry(entry) {
            if (!entry) return null;
            if (entry.schem) return entry.schem;
            if (entry._schem) {
                entry.schem = entry._schem;
                return entry.schem;
            }
            if (this.loaded.has(entry.n)) return this.loaded.get(entry.n);
            const promise = (async () => {
                const response = await fetch('schems/' + entry.f, { cache: 'no-cache' });
                if (!response.ok) throw new Error('Impossible de charger ' + entry.f + ' (' + response.status + ').');
                const bytes = new Uint8Array(await response.arrayBuffer());
                const schem = parseSchematic(bytes, entry.n);
                schem.type = entry.t || '';
                entry.schem = schem;
                return schem;
            })();
            this.loaded.set(entry.n, promise);
            try {
                return await promise;
            } catch (error) {
                this.loaded.delete(entry.n);
                throw error;
            }
        }

        async loadEntries(entries) {
            const result = new Array(entries.length).fill(null);
            let cursor = 0;
            const worker = async () => {
                while (cursor < entries.length) {
                    const index = cursor++;
                    try { result[index] = await this.loadEntry(entries[index]); }
                    catch (error) { console.warn('Schematic brush:', error); }
                }
            };
            const workers = [];
            for (let i = 0; i < Math.min(4, entries.length); i++) workers.push(worker());
            await Promise.all(workers);
            return result.filter(Boolean);
        }

        ensureModal() {
            if (this.modal) return this.modal;
            const existing = document.getElementById('schem-library-modal');
            if (existing) { this.modal = existing; return existing; }
            const overlay = document.createElement('div');
            overlay.id = 'schem-library-modal';
            overlay.className = 'modal-overlay schem-library-modal';
            overlay.innerHTML = `
                <div class="modal-box schem-library-box" role="dialog" aria-modal="true" aria-labelledby="schem-library-title">
                    <header class="modal-header">
                        <div class="modal-title" id="schem-library-title"><i class="fas fa-tree"></i> <span></span></div>
                        <button class="close-btn" type="button" data-schem-close aria-label="Fermer"><i class="fas fa-times"></i></button>
                    </header>
                    <div class="modal-body">
                        <div class="schem-library-toolbar">
                            <div class="schem-library-filters" role="group" aria-label="Catégories"></div>
                            <input type="search" class="input-text schem-library-search" placeholder="Rechercher…" aria-label="Rechercher">
                        </div>
                        <div class="schem-library-actions">
                            <button type="button" class="btn btn-secondary" data-schem-select-filtered></button>
                            <button type="button" class="btn btn-secondary" data-schem-select-none></button>
                            <span class="schem-library-count"></span>
                        </div>
                        <div class="schem-library-grid" aria-live="polite"></div>
                        <div class="schem-library-status"></div>
                    </div>
                    <footer class="modal-footer">
                        <button type="button" class="btn btn-secondary schem-library-import"></button>
                        <input type="file" accept=".bloxdschem,.schem,.json" multiple style="display:none">
                        <span class="schem-library-spacer"></span>
                        <button type="button" class="btn btn-secondary" data-schem-cancel></button>
                        <button type="button" class="btn btn-export" data-schem-confirm></button>
                    </footer>
                </div>`;
            document.body.appendChild(overlay);
            this.modal = overlay;
            overlay.querySelector('[data-schem-close]').addEventListener('click', () => this.closeLibrary());
            overlay.querySelector('[data-schem-cancel]').addEventListener('click', () => this.closeLibrary());
            overlay.addEventListener('click', event => { if (event.target === overlay) this.closeLibrary(); });
            overlay.querySelector('[data-schem-confirm]').addEventListener('click', () => this.confirmSelection());
            overlay.querySelector('[data-schem-select-none]').addEventListener('click', () => {
                this.pendingIds.clear(); this.renderLibrary();
            });
            overlay.querySelector('[data-schem-select-filtered]').addEventListener('click', () => {
                this.filteredEntries().forEach(entry => this.pendingIds.add(entry.n)); this.renderLibrary();
            });
            const search = overlay.querySelector('.schem-library-search');
            search.addEventListener('input', () => { this.query = search.value.trim().toLowerCase(); this.renderLibrary(); });
            const importButton = overlay.querySelector('.schem-library-import');
            const fileInput = overlay.querySelector('input[type=file]');
            importButton.addEventListener('click', () => fileInput.click());
            fileInput.addEventListener('change', () => this.importFiles(fileInput.files));
            window.addEventListener('keydown', event => {
                if (event.key === 'Escape' && overlay.classList.contains('active')) this.closeLibrary();
            });
            this.refreshModalTranslations();
            return overlay;
        }

        refreshModalTranslations() {
            if (!this.modal) return;
            const langFr = global.I18N && global.I18N.lang === 'fr';
            this.modal.querySelector('#schem-library-title span').textContent = langFr ? 'Bibliothèque de schematics' : 'Schematic library';
            this.modal.querySelector('.schem-library-search').placeholder = langFr ? 'Rechercher un schematic…' : 'Search a schematic…';
            this.modal.querySelector('[data-schem-select-filtered]').textContent = langFr ? 'Tout sélectionner' : 'Select all shown';
            this.modal.querySelector('[data-schem-select-none]').textContent = langFr ? 'Tout désélectionner' : 'Clear selection';
            this.modal.querySelector('.schem-library-import').textContent = langFr ? 'Importer .bloxdschem' : 'Import .bloxdschem';
            this.modal.querySelector('[data-schem-cancel]').textContent = langFr ? 'Annuler' : 'Cancel';
            this.modal.querySelector('[data-schem-confirm]').textContent = langFr ? 'Utiliser la sélection' : 'Use selection';
        }

        async openLibrary() {
            this.ensureModal();
            this.pendingIds = new Set(this.confirmedIds);
            this.modal.classList.add('active');
            this.refreshModalTranslations();
            this.renderLibrary();
            try {
                await this.loadCatalog();
                this.renderLibrary();
            } catch (error) {
                const status = this.modal.querySelector('.schem-library-status');
                if (status) status.textContent = error.message;
                console.error('Schematic library:', error);
            }
        }

        closeLibrary() {
            if (!this.modal) return;
            this.modal.classList.remove('active');
            this.pendingIds = new Set(this.confirmedIds);
            if (this._previewObserver) this._previewObserver.disconnect();
        }

        filteredEntries() {
            return this.catalog.filter(entry => {
                if (this.category !== 'all' && entry.t !== this.category) return false;
                if (!this.query) return true;
                return (entry.n + ' ' + (entry.t || '')).toLowerCase().includes(this.query);
            });
        }

        renderLibrary() {
            if (!this.modal) return;
            this.refreshModalTranslations();
            const filters = this.modal.querySelector('.schem-library-filters');
            const categories = [
                ['tree', global.I18N && global.I18N.lang === 'fr' ? 'Arbres' : 'Trees'],
                ['house', global.I18N && global.I18N.lang === 'fr' ? 'Maisons' : 'Houses'],
                ['rock', global.I18N && global.I18N.lang === 'fr' ? 'Rochers' : 'Rocks'],
                ['all', global.I18N && global.I18N.lang === 'fr' ? 'Tous' : 'All']
            ];
            filters.innerHTML = '';
            for (const [id, label] of categories) {
                const button = document.createElement('button');
                button.type = 'button'; button.textContent = label;
                button.className = 'schem-filter-btn' + (this.category === id ? ' active' : '');
                button.addEventListener('click', () => { this.category = id; this.renderLibrary(); });
                filters.appendChild(button);
            }
            const grid = this.modal.querySelector('.schem-library-grid');
            grid.innerHTML = '';
            if (this._previewObserver) this._previewObserver.disconnect();
            const entries = this.filteredEntries();
            const count = this.modal.querySelector('.schem-library-count');
            count.textContent = entries.length + (global.I18N && global.I18N.lang === 'fr' ? ' résultats' : ' results');
            const status = this.modal.querySelector('.schem-library-status');
            status.textContent = this.catalog.length ? '' : (global.I18N && global.I18N.lang === 'fr' ? 'Chargement de la bibliothèque…' : 'Loading library…');
            if (!entries.length) {
                const empty = document.createElement('p');
                empty.className = 'schem-library-empty';
                empty.textContent = global.I18N && global.I18N.lang === 'fr' ? 'Aucun schematic ne correspond.' : 'No schematic matches.';
                grid.appendChild(empty);
                return;
            }
            if (typeof IntersectionObserver !== 'undefined') {
                this._previewObserver = new IntersectionObserver(observations => {
                    for (const observation of observations) {
                        if (!observation.isIntersecting) continue;
                        this._previewObserver.unobserve(observation.target);
                        const canvas = observation.target.querySelector('canvas');
                        const entry = this.catalog.find(item => item.n === observation.target.dataset.schemName);
                        if (canvas && entry) this.renderPreview(entry, canvas);
                    }
                }, { root: grid, rootMargin: '180px' });
            }
            for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
                const entry = entries[entryIndex];
                const card = document.createElement('article');
                card.className = 'schem-card' + (this.pendingIds.has(entry.n) ? ' selected' : '');
                card.dataset.schemName = entry.n;
                card.setAttribute('role', 'checkbox');
                card.setAttribute('aria-checked', this.pendingIds.has(entry.n) ? 'true' : 'false');
                card.tabIndex = 0;
                const preview = document.createElement('div');
                preview.className = 'schem-card-preview';
                const canvas = document.createElement('canvas');
                canvas.width = 180; canvas.height = 120;
                const loading = document.createElement('span');
                loading.className = 'schem-preview-loading';
                loading.textContent = global.I18N && global.I18N.lang === 'fr' ? 'Aperçu…' : 'Preview…';
                preview.append(canvas, loading);
                const info = document.createElement('div');
                info.className = 'schem-card-info';
                const name = document.createElement('strong'); name.textContent = entry.n;
                const meta = document.createElement('small');
                meta.textContent = (entry.t || 'schem') + ' · ' + (entry.x || '?') + '×' + (entry.y || '?') + '×' + (entry.z || '?');
                info.append(name, meta);
                const check = document.createElement('span'); check.className = 'schem-card-check'; check.textContent = '✓';
                card.append(preview, info, check);
                const toggle = () => this.toggleEntry(entry.n);
                card.addEventListener('click', toggle);
                card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } });
                grid.appendChild(card);
                if (this._previewObserver) this._previewObserver.observe(card);
                // Without IntersectionObserver (older browsers/tests), load a
                // small first batch instead of every card at once.
                else if (entryIndex < 12) this.renderPreview(entry, canvas);
            }
        }

        toggleEntry(name) {
            if (this.pendingIds.has(name)) this.pendingIds.delete(name);
            else this.pendingIds.add(name);
            const card = this.modal && Array.from(this.modal.querySelectorAll('.schem-card')).find(item => item.dataset.schemName === name);
            if (card) {
                const selected = this.pendingIds.has(name);
                card.classList.toggle('selected', selected);
                card.setAttribute('aria-checked', selected ? 'true' : 'false');
            }
            const count = this.modal && this.modal.querySelector('.schem-library-count');
            if (count) count.textContent = this.pendingIds.size + (global.I18N && global.I18N.lang === 'fr' ? ' sélectionné(s)' : ' selected');
        }

        async renderPreview(entry, canvas) {
            const loading = canvas.parentElement.querySelector('.schem-preview-loading');
            try {
                const schem = await this.loadEntry(entry);
                if (!canvas.isConnected) return;
                if (global.SchemHoverPreview && typeof global.SchemHoverPreview.draw === 'function') {
                    await global.SchemHoverPreview.draw(canvas, schem, () => canvas.isConnected);
                } else this.drawFallbackPreview(canvas, schem);
                if (loading) loading.style.display = 'none';
                canvas.style.display = 'block';
            } catch (error) {
                if (loading) loading.textContent = global.I18N && global.I18N.lang === 'fr' ? 'Aperçu indisponible' : 'Preview unavailable';
                console.warn('Schematic preview:', entry.n, error);
            }
        }

        drawFallbackPreview(canvas, schem) {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const blocks = flatBlocks(schem);
            const size = schem.size || dimensionsFromFlat(blocks);
            const scale = Math.max(1, Math.floor(Math.max(size.x, size.z) / 70));
            const ox = (canvas.width - size.x / scale * 2) / 2;
            const oy = 12;
            for (let i = 0; i + 3 < blocks.length; i += 4) {
                if ((i / 4) % Math.max(1, Math.floor(blocks.length / 1800)) !== 0) continue;
                const x = blocks[i], y = blocks[i + 1], z = blocks[i + 2], id = blocks[i + 3];
                const hex = global.BloxdBlockColors ? global.BloxdBlockColors.hex(id) : 0x808080;
                ctx.fillStyle = '#' + hex.toString(16).padStart(6, '0');
                ctx.fillRect(ox + (x - z) * scale, oy + (x + z) * scale / 2 - y * scale, scale + 1, scale + 1);
            }
        }

        async confirmSelection() {
            const entries = this.catalog.filter(entry => this.pendingIds.has(entry.n));
            const confirm = this.modal && this.modal.querySelector('[data-schem-confirm]');
            if (confirm) confirm.disabled = true;
            const status = this.modal && this.modal.querySelector('.schem-library-status');
            if (status) status.textContent = global.I18N && global.I18N.lang === 'fr' ? 'Chargement de la sélection…' : 'Loading selection…';
            const schematics = await this.loadEntries(entries);
            this.selectedSchematics = schematics;
            // Catalog names and internal schematic names normally match. Keep
            // the pending IDs authoritative if a file contains another name.
            this.confirmedIds = new Set(entries.filter(entry => schematics.some(s => s === entry.schem)).map(entry => entry.n));
            this.pendingIds = new Set(this.confirmedIds);
            if (confirm) confirm.disabled = false;
            if (status) status.textContent = '';
            this.refreshSelectionSummary();
            this.closeLibrary();
            if (global.showToast) {
                global.showToast('✅ ' + schematics.length + (global.I18N && global.I18N.lang === 'fr' ? ' schematic(s) prêts' : ' schematic(s) ready'));
            }
        }

        async importFiles(fileList) {
            if (!fileList || !fileList.length) return;
            const status = this.modal && this.modal.querySelector('.schem-library-status');
            if (status) status.textContent = global.I18N && global.I18N.lang === 'fr' ? 'Import en cours…' : 'Importing…';
            for (const file of Array.from(fileList)) {
                try {
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    const isJson = /\.(json|schem)$/i.test(file.name) && bytes[0] !== 0;
                    const schem = isJson ? parseJsonSchematic(bytes, file.name.replace(/\.[^.]+$/, '')) : parseSchematic(bytes, file.name.replace(/\.[^.]+$/, ''));
                    let name = file.name.replace(/\.(bloxdschem|schem|json)$/i, '');
                    let unique = name, suffix = 2;
                    while (this.catalog.some(entry => entry.n === unique)) unique = name + '_' + suffix++;
                    const entry = { n: unique, f: file.name, t: 'custom', custom: true, _schem: schem, x: schem.size.x, y: schem.size.y, z: schem.size.z, b: schem.totalBlocks };
                    schem.name = unique; schem.type = 'custom';
                    this.catalog.push(entry);
                    this.pendingIds.add(unique);
                } catch (error) {
                    console.warn('Schematic import:', file.name, error);
                    if (status) status.textContent = file.name + ' : ' + error.message;
                }
            }
            if (status) status.textContent = '';
            this.renderLibrary();
        }

        scheduleOverlay() {
            if (!this.map3d) return;
            this.map3d._schematicDirty = true;
            if (this._overlayTimer) return;
            this._overlayTimer = setTimeout(() => {
                this._overlayTimer = null;
                if (this.map3d && this.map3d.syncSchematicOverlay) this.map3d.syncSchematicOverlay();
            }, 70);
        }

        isOutsideWorld(x, z) {
            const config = this.generator.config || {};
            if (Math.abs(x) > (Number(config.worldSizeX) || 0) / 2 || Math.abs(z) > (Number(config.worldSizeZ) || 0) / 2) return true;
            const meta = this.generator.currentGridMeta;
            if (!meta || !this.generator.shapeMask) return false;
            const gx = Math.floor((x - meta.startWorldX) / meta.stepX);
            const gz = Math.floor((z - meta.startWorldZ) / meta.stepZ);
            return !this.generator.isInShape(gx, gz);
        }

        isTooClose(x, z, spacing) {
            const r2 = spacing * spacing;
            for (const p of this.generator.schematicPlacements || []) {
                const dx = p.x - x, dz = p.z - z;
                if (dx * dx + dz * dz < r2) return true;
            }
            return false;
        }

        /** Apply one schematic brush stamp. Returns true when blocks were added. */
        applyAt(gx, gz) {
            const grid = this.generator.grid;
            if (!grid || !grid.length || gx < 0 || gx >= grid.length || gz < 0 || gz >= (grid[0] ? grid[0].length : 0)) return false;
            if (!this.selectedSchematics.length) {
                this.openLibrary();
                return false;
            }
            const cell = grid[gx][gz];
            const meta = this.generator.currentGridMeta || { startWorldX: 0, startWorldZ: 0, stepX: 1, stepZ: 1 };
            const centerX = Math.round(cell.worldX), centerZ = Math.round(cell.worldZ);
            const now = Date.now();
            if (this._lastStamp && now - this._lastStamp.time < 70) {
                const dx = centerX - this._lastStamp.x, dz = centerZ - this._lastStamp.z;
                if (dx * dx + dz * dz < 4) return false;
            }
            const radius = Math.max(2, (this.map2d.brushRadius || 4) * Math.max(meta.stepX || 1, meta.stepZ || 1));
            const spacing = this.params.spacing;
            const target = this.params.count;
            const serial = ++this._stampSerial;
            const seed = ((Number(this.generator.config.seed) || 1) ^ Math.imul(centerX, 73856093) ^ Math.imul(centerZ, 19349663) ^ Math.imul(serial, 83492791)) >>> 0;
            const random = rng32(seed);
            const placed = [];
            const maxAttempts = target * 14;
            for (let attempt = 0; attempt < maxAttempts && placed.length < target; attempt++) {
                const angle = random() * Math.PI * 2;
                const distance = Math.sqrt(random()) * radius;
                const x = Math.round(centerX + Math.cos(angle) * distance);
                const z = Math.round(centerZ + Math.sin(angle) * distance);
                if (this.isOutsideWorld(x, z) || this.isTooClose(x, z, spacing)) continue;
                let tooClose = false;
                for (const p of placed) {
                    const dx = p.x - x, dz = p.z - z;
                    if (dx * dx + dz * dz < spacing * spacing) { tooClose = true; break; }
                }
                if (tooClose) continue;
                const entry = this.selectedSchematics[Math.floor(random() * this.selectedSchematics.length)];
                if (!entry) continue;
                let ground = this.generator.sampleWorldHeight ? this.generator.sampleWorldHeight(x, z) : cell.height;
                if (!Number.isFinite(ground)) ground = Number.isFinite(cell.height) ? cell.height : (this.generator.config.baseY || 0);
                const groundY = Math.round(ground);
                // The coarse mesh is voxel-like: its top is the height of the
                // containing cell, not the bilinear height between cell
                // centres. Keep that visual anchor separate from the exported
                // block's Y coordinate.
                const gx = Math.floor((x - meta.startWorldX) / meta.stepX);
                const gz = Math.floor((z - meta.startWorldZ) / meta.stepZ);
                const visualCell = grid[gx] && grid[gx][gz];
                const renderY = visualCell && Number.isFinite(visualCell.height) ? visualCell.height : groundY;
                const rotation = this.params.randomRotation ? [0, 90, 180, 270][Math.floor(random() * 4)] : 0;
                const record = createPlacement(entry, { x, y: groundY + 1, z }, { rotation, type: entry.t, renderY });
                addPlacement(this.generator, record);
                placed.push(record);
            }
            if (!placed.length) return false;
            this._lastStamp = { x: centerX, z: centerZ, time: now };
            this.scheduleOverlay();
            if (this.map2d && this.map2d.requestRender) this.map2d.requestRender();
            return true;
        }
    }

    function installUIManagerApi(globalObject) {
        const proto = globalObject.UIManager && globalObject.UIManager.prototype;
        if (!proto || proto.__schematicBrushInstalled) return;
        proto.__schematicBrushInstalled = true;
        const original = proto.initEditorControls;
        proto.initEditorControls = function () {
            const result = original.apply(this, arguments);
            if (!this._schematicBrushManager && globalObject.TerrainSchemBrushManager) {
                this._schematicBrushManager = new globalObject.TerrainSchemBrushManager(this.generator, this.map2d, this.map3d, this);
                globalObject.schemBrushManager = this._schematicBrushManager;
                this._schematicBrushManager.init();
            }
            return result;
        };
    }

    function install(globalObject) {
        globalObject = globalObject || global;
        installI18n(globalObject);
        installGeneratorApi(globalObject);
        installMap2dApi(globalObject);
        installMap3dApi(globalObject);
        installUIManagerApi(globalObject);
        return api;
    }

    const api = {
        CHUNK, CHUNK_VOL,
        parse: parseSchematic,
        parseBloxdschem: parseSchematic,
        parseJson: parseJsonSchematic,
        flatBlocks,
        createPlacement,
        transformedLocalBlocks,
        chunksForPlacement,
        chunksFromFlat,
        addPlacement,
        rebuild: rebuildGenerator,
        restorePlacements,
        serializePlacements,
        getExportChunk,
        getExportMaxY,
        removePlacementsInRadius,
        SchematicBrushManager,
        install
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else {
        global.TerrainSchemBrush = api;
        global.TerrainSchemBrushManager = SchematicBrushManager;
        install(global);
    }
})(typeof window !== 'undefined' ? window : globalThis);
