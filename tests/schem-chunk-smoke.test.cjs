// Smoke test for the chunk editor's DOM/Babylon logic, without WebGL.
// Babylon and the DOM are stubbed; the real schem_chunk.js runs on top of them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../schem_converter-core.js');

const root = path.join(__dirname, '..');

class El {
    constructor(id) {
        this.id = id; this.style = {}; this._listeners = {};
        this.classList = { _s: new Set(), add: c => this.classList._s.add(c), remove: c => this.classList._s.delete(c), toggle: (c, f) => { if (f === undefined ? !this.classList._s.has(c) : f) this.classList._s.add(c); else this.classList._s.delete(c); }, contains: c => this.classList._s.has(c) };
        this.innerHTML = ''; this.textContent = ''; this.disabled = false;
        this.width = 0; this.height = 0;
    }
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
    dispatch(type, ev) { (this._listeners[type] || []).forEach(fn => fn(ev)); }
    appendChild() {}
    prepend() {}
    remove() {}
    click() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 340, height: 200 }; }
    getContext() { return ctxStub; }
}

const ctxStub = {
    fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, clearRect() {}, fillRect() {}, strokeRect() {},
};

const elements = {};
let lastBlob = null, lastZip = null;
function el(id) { if (!elements[id]) elements[id] = new El(id); return elements[id]; }

const radioSingle = { value: 'single', checked: true, disabled: false, closest: () => ({ classList: { _s: new Set(), add() {}, remove() {} } }) };
const radioSplit = { value: 'split', checked: false, disabled: false, closest: () => ({ classList: { _s: new Set(), add() {}, remove() {} } }) };

const documentStub = {
    readyState: 'loading',
    getElementById: id => el(id),
    createElement: tag => new El(tag),
    querySelector: sel => {
        if (sel.includes('value="split"')) return radioSplit;
        if (sel.includes('value="single"')) return radioSingle;
        if (sel.includes(':checked')) return radioSplit.checked ? radioSplit : radioSingle;
        return null;
    },
    addEventListener(type, fn) { (documentStub._listeners[type] = documentStub._listeners[type] || []).push(fn); },
    body: { appendChild() {} },
};

function vec(x, y, z) { return { x, y, z, clone() { return vec(x, y, z); }, addInPlace(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }, scale(s) { this.x *= s; this.y *= s; this.z *= s; return this; }, normalize() { return this; } }; }
class Ray { constructor(origin, direction) { this.origin = origin; this.direction = direction; } }
class Camera {
    constructor(name, alpha, beta, radius, target, scene) { this.alpha = alpha; this.beta = beta; this.radius = radius; this.fov = 0.8; this.position = vec(0, 0, 30); this.target = target; }
    attachControl() {}
    getForwardRay() { return new Ray(this.position, vec(0, 0, -1)); }
    getDirection() { return vec(0, 1, 0); }
    setTarget(t) { this.target = t; }
}
const BABYLON = {
    Engine: class { constructor() {} setHardwareScalingLevel() {} runRenderLoop(fn) { setTimeout(() => { fn(); fn(); }, 0); } resize() {} },
    Scene: class { constructor() {} render() {} },
    Color4: class { constructor(r, g, b, a) { this.r = r; this.g = g; this.b = b; this.a = a; } },
    Color3: class { constructor(r, g, b) { this.r = r; this.g = g; this.b = b; } },
    Vector3: vec,
    Ray,
    Axis: { X: 'x', Y: 'y' },
    ArcRotateCamera: Camera,
    HemisphericLight: class { constructor(n, d, s) {} set intensity(v) {} },
    Mesh: class { constructor(name, scene) { this.name = name; this.isPickable = true; } dispose() {} setVerticesData() {} },
    VertexData: class { constructor() {} applyToMesh(mesh) { mesh._vd = this; } },
    StandardMaterial: class { constructor() { this.specularColor = null; this.backFaceCulling = false; this.useVertexColors = false; } },
    MeshBuilder: { CreateLineSystem(name, options, scene) { assert.ok(options.lines.every(s => s.length === 2)); return new BABYLON.LinesMesh(name, options.lines, scene); } },
    LinesMesh: class { constructor(name, lines, scene) { this.name = name; this.lines = lines; } dispose() {} },
    VertexBuffer: { ColorKind: 'color' },
};

function makeFile(buf) {
    return { name: 'test.bloxdschem', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
}

function run() {
    for (const k of Object.keys(elements)) delete elements[k];
    documentStub._listeners = {};
    const context = {
        console, document: documentStub, BABYLON, performance: { now: () => Date.now() },
        localStorage: { getItem: () => null, setItem() {} },
        window: { devicePixelRatio: 1, addEventListener() {}, top: null },
        fetch: async () => ({ ok: false }),
        Blob: class { constructor(parts) { this.parts = parts; } },
        URL: { createObjectURL: b => { lastBlob = b; return 'blob:x'; }, revokeObjectURL() {} },
        alert: () => {}, setTimeout, clearTimeout,
        TextDecoder, TextEncoder,
        BloxdSchemConverter: C,
        JSZip: class { constructor() { this.files = {}; lastZip = this; } file(name, data) { this.files[name] = data; } generateAsync() { return Promise.resolve(new Blob([this])); } },
    };
    context.window = context.window;
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, 'schem_chunk.js'), 'utf8'), context);
    // DOMContentLoaded → boot()
    (documentStub._listeners.DOMContentLoaded || []).forEach(fn => fn());
    return context;
}

test('boot wires the UI and loads a schematic', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    const fileInput = el('file-input');
    assert.ok(fileInput._listeners.change, 'change handler registered');
    assert.ok(el('sg-import')._listeners.click, 'start-guide button wired');
    assert.ok(el('btn-download')._listeners.click, 'download wired');
    assert.ok(el('top-view-canvas')._listeners.click, 'top-view click wired');

    const buf = fs.readFileSync(path.join(root, 'schems/house001.bloxdschem'));
    fileInput.dispatch('change', { target: { files: [makeFile(buf)] } });
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 20));

    const info = el('info-panel');
    assert.ok(/house001/.test(info.innerHTML), 'info panel shows the file name');
    assert.ok(!/No block/.test(info.innerHTML), 'blocks were found');
    const dl = el('btn-download');
    assert.equal(dl.disabled, false, 'download enabled');
    assert.ok(el('start-guide').classList.contains('hidden'), 'start guide hidden');
    assert.ok(el('top-view-status').textContent.length > 0, 'top view status filled');
});

test('selecting a column toggles every Y of the column', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    const fileInput = el('file-input');
    const buf = fs.readFileSync(path.join(root, 'schems/house001.bloxdschem'));
    fileInput.dispatch('change', { target: { files: [makeFile(buf)] } });
    await new Promise(r => setTimeout(r, 20));

    // Deselect everything, then click a column in the top view.
    el('btn-deselect-all').dispatch('click');
    const info = el('info-panel');
    assert.ok(/<b>0<\/b> selected/.test(info.innerHTML), 'nothing selected after deselect-all');
    el('top-view-canvas').dispatch('click', { clientX: 170, clientY: 100 });
    assert.ok(!/<b>0<\/b> selected/.test(el('info-panel').innerHTML), 'a column was re-selected');
});

test('export modal picks a mode and downloads the selection', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    const fileInput = el('file-input');
    const buf = fs.readFileSync(path.join(root, 'schems/house001.bloxdschem'));
    fileInput.dispatch('change', { target: { files: [makeFile(buf)] } });
    await new Promise(r => setTimeout(r, 20));

    el('btn-download').dispatch('click');
    const modal = el('export-modal');
    assert.ok(modal.classList.contains('active'), 'modal opens');
    assert.ok(el('export-summary').innerHTML.includes('chunks'), 'summary filled');
    assert.equal(el('export-summary').innerHTML.includes('partie'), false, 'single part expected');

    el('btn-export-go').dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.ok(!modal.classList.contains('active'), 'modal closes on export');
});

test('export drops the deselected chunks', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    const fileInput = el('file-input');
    const buf = fs.readFileSync(path.join(root, 'schems/house001.bloxdschem'));
    const original = C.parseBloxdschem(buf);
    fileInput.dispatch('change', { target: { files: [makeFile(buf)] } });
    await new Promise(r => setTimeout(r, 20));
    el('btn-deselect-all').dispatch('click');
    el('top-view-canvas').dispatch('click', { clientX: 170, clientY: 100 });
    el('btn-download').dispatch('click');
    el('btn-export-go').dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.ok(lastBlob, 'a file was downloaded');
    const exported = C.parseBloxdschemChunks(lastBlob.parts[0]);
    assert.ok(exported.totalBlocks > 0, 'some blocks remain');
    assert.ok(exported.totalBlocks < original.totalBlocks, 'deselected chunks are excluded');
});

test('split export produces parts; single export keeps one file', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    const grid = new C.BloxdGrid(10 * 32, 32, 20 * 32);
    for (let x = 0; x < 10; x++) for (let z = 0; z < 20; z++) grid.setBlock(x * 32 + 1, 1, z * 32 + 1, 2, 'stone');
    const bytes = C.singleOutput(grid.chunks, grid.width, grid.height, grid.length, 'wide').bytes;
    const fileInput = el('file-input');
    fileInput.dispatch('change', { target: { files: [makeFile(bytes)] } });
    await new Promise(r => setTimeout(r, 20));

    el('btn-download').dispatch('click');
    el('btn-export-go').dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.ok(lastZip, 'a ZIP was generated');
    assert.equal(Object.keys(lastZip.files).length, 3, 'two parts + GUIDE.txt');
    assert.ok(lastZip.files['wide_selection_x0_z0.bloxdschem'], 'first part');
    assert.ok(lastZip.files['wide_selection_x0_z512.bloxdschem'], 'second part');

    el('btn-download').dispatch('click');
    radioSingle.checked = true;
    radioSplit.checked = false;
    el('btn-export-go').dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.ok(lastBlob, 'a single file was downloaded');
    const exported = C.parseBloxdschemChunks(lastBlob.parts[0]);
    assert.equal(exported.totalBlocks, 200);
});

test('a schematic taller than 160 chunks cannot split', async () => {
    const context = run();
    await new Promise(r => setTimeout(r, 0));
    // 1 × 161 × 1 chunks, one block each.
    const grid = new C.BloxdGrid(32, 161 * 32, 32);
    for (let y = 0; y < 161; y++) grid.setBlock(1, y * 32 + 1, 1, 2, 'stone');
    const bytes = C.singleOutput(grid.chunks, grid.width, grid.height, grid.length, 'tall');
    const fileInput = el('file-input');
    fileInput.dispatch('change', { target: { files: [makeFile(bytes.bytes)] } });
    await new Promise(r => setTimeout(r, 20));

    el('btn-download').dispatch('click');
    const summary = el('export-summary').innerHTML;
    assert.ok(/impossib|too tall|分割でき|나눌 수 없|แยกไม่ได้/.test(summary), 'split is reported impossible: ' + summary);
    assert.ok(el('export-modal').classList.contains('active'));
});
