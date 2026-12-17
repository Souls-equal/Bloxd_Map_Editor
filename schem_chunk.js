/**
 * schem_chunk.js — Schem Chunk Editor
 * Importe un .bloxdschem, affiche ses chunks 32³ en 3D (wireframes + blocs),
 * permet de désélectionner des chunks et exporte uniquement la sélection.
 * La vue du haut manipule une colonne (x,z) entière : tous ses chunks Y basculent.
 */
(function () {
'use strict';

const CHUNK = 32, CHUNK_VOL = 32768, AIR = 0;
const LANG_KEY = 'bloxdTools.lang';
const MAX_EDITOR_CHUNKS = 20000;
const FACE_CAP = 160000; // quads exposés ; au-delà, l'aperçu 3D s'arrête proprement

// ─── i18n ───
const T = {
    en: {
        import: 'Import .bloxdschem', download: 'Export', selectAll: 'Select all', deselectAll: 'Deselect all', invert: 'Invert',
        view2d: 'Top view', topView: 'Top view — columns (x,z)', legendSelected: 'Selected', legendDeselected: 'Deselected', legendEmpty: 'Empty',
        clickHint: 'Click a chunk in 3D — or a column in the top view — to toggle it.',
        drop: 'Drop your .bloxdschem here',
        sg_title: 'Choose the chunks to export',
        sg_1: 'Import a .bloxdschem. Every 32×32×32 chunk is outlined in 3D.',
        sg_2: 'Deselect the chunks to remove. The top view toggles a whole column (x,z) at once.',
        sg_3: 'Export only the selected chunks — one file or a ZIP of parts.',
        sg_note: 'Empty chunks stay visible in the grid; only blocks in selected chunks are exported.',
        sg_btn: 'Choose a .bloxdschem',
        err_read: 'Unreadable file', too_many_chunks: 'Too many chunks ({n}) for this editor (limit 20,000).',
        preview_limited: '3D preview limited (too many exposed faces). Selection and export remain complete.',
        export_choose: 'Export the selection', export_single: 'One .bloxdschem', export_split: 'Split for Bloxd',
        export_single_note: "At most {chunkLimit} covered chunks per file, INCLUDING AIR. Single-file requests fail above this limit. Auto-split uses compact regions; paste each at its listed XYZ offset.",
        export_split_note: "At most {chunkLimit} covered chunks per file, INCLUDING AIR. Single-file requests fail above this limit. Auto-split uses compact regions; paste each at its listed XYZ offset.",
        export_summary: '{chunks} chunks selected · {blocks} blocks',
        export_parts: '{n} part(s) → ZIP',
        export_oversize: '⚠ {n} chunks: above the Bloxd limit (~{chunkLimit} per file).',
        export_single_small: '≤{chunkLimit} chunks: both options produce a single file.',
        export_cancel: 'Cancel', export_go: 'Download',
        file: 'file', chunks: 'chunks', blocks: 'blocks', dims: 'Dimensions',
        selected: 'selected', column: 'column', topViewHover: 'Column ({cx}, {cz}) · {n}/{total} chunks{empty}', topViewSelected: '{n} / {total} chunks selected', topViewEmpty: ' · empty', topViewHint: 'One cell = one column (x,z); a click selects or deselects all its chunks.',
        noSelection: 'No chunk with blocks selected.', emptySchem: 'No block in this schematic.',
        tooMany: 'Too many chunks', export_guide: "At most {chunkLimit} covered chunks per file, INCLUDING AIR. Single-file requests fail above this limit. Auto-split uses compact regions; paste each at its listed XYZ offset."
    },
    fr: {
        import: 'Importer .bloxdschem', download: 'Exporter', selectAll: 'Tout sélectionner', deselectAll: 'Tout désélectionner', invert: 'Inverser',
        view2d: 'Vue du haut', topView: 'Vue du haut — colonnes (x,z)', legendSelected: 'Sélectionné', legendDeselected: 'Désélectionné', legendEmpty: 'Vide',
        clickHint: 'Clique un chunk en 3D — ou une colonne en vue du haut — pour basculer sa sélection.',
        drop: 'Déposez votre .bloxdschem ici',
        sg_title: 'Choisir les chunks à exporter',
        sg_1: 'Importe un .bloxdschem. Chaque chunk 32×32×32 est encadré en 3D.',
        sg_2: 'Désélectionne les chunks à retirer. La vue du haut bascule une colonne entière (x,z).',
        sg_3: 'Exporte uniquement les chunks sélectionnés — un fichier ou un ZIP de parties.',
        sg_note: 'Les chunks vides restent visibles dans la grille ; seuls les blocs des chunks sélectionnés sont exportés.',
        sg_btn: 'Choisir un .bloxdschem',
        err_read: 'Fichier illisible', too_many_chunks: 'Trop de chunks ({n}) pour cet éditeur (limite 20 000).',
        preview_limited: 'Aperçu 3D limité (trop de faces exposées). La sélection et l\'export restent complets.',
        export_choose: 'Exporter la sélection', export_single: 'Un seul .bloxdschem', export_split: 'Découpé pour Bloxd',
        export_single_note: "Maximum {chunkLimit} chunks couverts par fichier, AIR COMPRIS. Le mode fichier unique refuse tout dépassement. La découpe utilise des régions compactes : coller chacune à sa position XYZ indiquée.",
        export_split_note: "Maximum {chunkLimit} chunks couverts par fichier, AIR COMPRIS. Le mode fichier unique refuse tout dépassement. La découpe utilise des régions compactes : coller chacune à sa position XYZ indiquée.",
        export_summary: '{chunks} chunks sélectionnés · {blocks} blocs',
        export_parts: '{n} partie(s) → ZIP',
        export_oversize: '⚠ {n} chunks : au-delà de la limite Bloxd (~{chunkLimit} par fichier).',
        export_single_small: '≤{chunkLimit} chunks : les deux options donnent un seul fichier.',
        export_cancel: 'Annuler', export_go: 'Télécharger',
        file: 'fichier', chunks: 'chunks', blocks: 'blocs', dims: 'Dimensions',
        selected: 'sélectionnés', column: 'colonne', topViewHover: 'Colonne ({cx}, {cz}) · {n}/{total} chunks{empty}', topViewSelected: '{n} / {total} chunks sélectionnés', topViewEmpty: ' · vide', topViewHint: 'Une cellule = une colonne (x,z) ; un clic sélectionne ou désélectionne tous ses chunks.',
        noSelection: 'Aucun chunk contenant des blocs n’est sélectionné.', emptySchem: 'Aucun bloc dans ce schematic.',
        tooMany: 'Trop de chunks', export_guide: "Maximum {chunkLimit} chunks couverts par fichier, AIR COMPRIS. Le mode fichier unique refuse tout dépassement. La découpe utilise des régions compactes : coller chacune à sa position XYZ indiquée."
    },
    ja: {
        import: '.bloxdschem を読込', download: '書き出し', selectAll: 'すべて選択', deselectAll: 'すべて解除', invert: '反転',
        view2d: '上から見る', topView: '上から見る — 列 (x,z)', legendSelected: '選択', legendDeselected: '解除', legendEmpty: '空',
        clickHint: '3D のチャンク、または上から見る列をクリックして選択を切り替えます。',
        drop: '.bloxdschem をドロップ',
        sg_title: '書き出すチャンクを選択', sg_1: '.bloxdschem を読み込むと、各 32×32×32 チャンクが3Dで枠線表示されます。',
        sg_2: '書き出さないチャンクを解除。上から見るでは列 (x,z) 全体を一括で切り替えます。',
        sg_3: '選択したチャンクだけを書き出します（1ファイルまたは分割ZIP）。',
        sg_note: '空のチャンクもグリッドに表示されます。書き出されるのは選択したチャンク内のブロックのみです。',
        sg_btn: '.bloxdschem を選択',
        err_read: '読み込めません', too_many_chunks: 'チャンク数が多くすぎます（{n} / 上限20,000）。',
        preview_limited: '3Dプレビューは面数の上限で省略されました。選択と書き出しは完全に機能します。',
        export_choose: '選択を書き出し', export_single: '.bloxdschem 1ファイル', export_split: 'Bloxd用に分割',
        export_single_note: "空気を含む範囲全体で1ファイル最大{chunkLimit}チャンクです。超過時は単一ファイル出力を拒否します。自動分割した各パーツは指定のXYZ座標に貼り付けてください。",
        export_split_note: "空気を含む範囲全体で1ファイル最大{chunkLimit}チャンクです。超過時は単一ファイル出力を拒否します。自動分割した各パーツは指定のXYZ座標に貼り付けてください。",
        export_summary: '{chunks} チャンク選択 · {blocks} ブロック',
        export_parts: '{n} パート → ZIP',
        export_oversize: '⚠ {n} チャンク：Bloxd の上限（1ファイル約{chunkLimit}）を超えています。',
        export_single_small: '{chunkLimit}チャンク以下では、どちらも1ファイルになります。',
        export_cancel: 'キャンセル', export_go: 'ダウンロード',
        file: 'ファイル', chunks: 'チャンク', blocks: 'ブロック', dims: 'サイズ',
        selected: '選択', column: '列', topViewHint: '1セル = 1列 (x,z)。クリックでその列の全チャンクを切り替えます。',
        noSelection: 'ブロックを含むチャンクが未選択です。', emptySchem: 'このスケマにはブロックがありません。',
        tooMany: 'チャンク過多', export_guide: "空気を含む範囲全体で1ファイル最大{chunkLimit}チャンクです。超過時は単一ファイル出力を拒否します。自動分割した各パーツは指定のXYZ座標に貼り付けてください。"
    },
    ko: {
        import: '.bloxdschem 가져오기', download: '내보내기', selectAll: '모두 선택', deselectAll: '모두 해제', invert: '반전',
        view2d: '상단 보기', topView: '상단 보기 — 열 (x,z)', legendSelected: '선택', legendDeselected: '해제', legendEmpty: '빈 칸',
        clickHint: '3D의 청크 또는 상단 보기의 열을 클릭해 선택을 전환합니다.',
        drop: '.bloxdschem 파일을 여기에 놓으세요',
        sg_title: '내보낼 청크 선택', sg_1: '.bloxdschem을 가져오면 32×32×32 청크마다 3D 외곽선이 표시됩니다.',
        sg_2: '제외할 청크를 해제하세요. 상단 보기에서는 열 (x,z) 전체를 한 번에 전환합니다.',
        sg_3: '선택한 청크만 내보냅니다 — 단일 파일 또는 분할 ZIP.',
        sg_note: '빈 청크도 그리드에 표시됩니다. 내보낼 때는 선택한 청크의 블록만 포함됩니다.',
        sg_btn: '.bloxdschem 선택',
        err_read: '파일을 읽을 수 없음', too_many_chunks: '청크가 너무 많습니다({n} / 최대 20,000).',
        preview_limited: '3D 미리보기는 면 수 제한으로 생략되었습니다. 선택과 내보내기는 정상 동작합니다.',
        export_choose: '선택 내보내기', export_single: '.bloxdschem 1개 파일', export_split: 'Bloxd용으로 분할',
        export_single_note: "공기를 포함한 전체 범위가 파일당 최대 {chunkLimit}청크입니다. 초과 시 단일 파일 요청은 거부됩니다. 자동 분할한 각 파트를 표시된 XYZ 좌표에 붙여 넣으세요.",
        export_split_note: "공기를 포함한 전체 범위가 파일당 최대 {chunkLimit}청크입니다. 초과 시 단일 파일 요청은 거부됩니다. 자동 분할한 각 파트를 표시된 XYZ 좌표에 붙여 넣으세요.",
        export_summary: '{chunks}청크 선택 · {blocks}블록',
        export_parts: '{n}개 파트 → ZIP',
        export_oversize: '⚠ {n}청크: Bloxd 제한(파일당 약 {chunkLimit})을 초과합니다.',
        export_single_small: '{chunkLimit}청크 이하에서는 두 옵션 모두 단일 파일입니다.',
        export_cancel: '취소', export_go: '다운로드',
        file: '파일', chunks: '청크', blocks: '블록', dims: '크기',
        selected: '선택', column: '열', topViewHint: '한 셀 = 한 열 (x,z). 클릭하면 그 열의 모든 청크가 전환됩니다.',
        noSelection: '블록이 있는 청크가 선택되지 않았습니다.', emptySchem: '이 스케마에는 블록이 없습니다.',
        tooMany: '청크 과다', export_guide: "공기를 포함한 전체 범위가 파일당 최대 {chunkLimit}청크입니다. 초과 시 단일 파일 요청은 거부됩니다. 자동 분할한 각 파트를 표시된 XYZ 좌표에 붙여 넣으세요."
    },
    th: {
        import: 'นำเข้า .bloxdschem', download: 'ส่งออก', selectAll: 'เลือกทั้งหมด', deselectAll: 'ยกเลิกทั้งหมด', invert: 'กลับด้าน',
        view2d: 'มุมมองจากบน', topView: 'มุมมองจากบน — คอลัมน์ (x,z)', legendSelected: 'เลือก', legendDeselected: 'ยกเลิก', legendEmpty: 'ว่าง',
        clickHint: 'คลิกชังก์ใน 3D หรือคอลัมน์ในมุมมองจากบนเพื่อสลับการเลือก',
        drop: 'วางไฟล์ .bloxdschem ที่นี่',
        sg_title: 'เลือกชังก์สำหรับส่งออก', sg_1: 'นำเข้า .bloxdschem แต่ละชังก์ 32×32×32 จะแสดงเส้นกรอบใน 3D',
        sg_2: 'ยกเลิกชังก์ที่ต้องกำจัด มุมมองจากบนสลับทั้งคอลัมน์ (x,z) ได้ทีละคอลัมน์',
        sg_3: 'ส่งออกเฉพาะชังก์ที่เลือก — ไฟล์เดียวหรือ ZIP หลายส่วน',
        sg_note: 'ชังก์ว่างยังแสดงในกริด แต่จะส่งออกเฉพาะบล็อกในชังก์ที่เลือก',
        sg_btn: 'เลือก .bloxdschem',
        err_read: 'อ่านไฟล์ไม่ได้', too_many_chunks: 'ชังก์เกินจำกัด ({n} / สูงสุด 20,000)',
        preview_limited: 'ตัวอย่าง 3D ถูกย่นเพื่อข้อจำกัดจำนวนหน้า การเลือกและส่งออกยังทำงานครบ',
        export_choose: 'ส่งออกที่เลือก', export_single: '.bloxdschem ไฟล์เดียว', export_split: 'แยกสำหรับ Bloxd',
        export_single_note: "แต่ละไฟล์ครอบคลุมได้ไม่เกิน {chunkLimit} ชังก์ รวมอากาศ หากเกินจะปฏิเสธไฟล์เดียว การแบ่งอัตโนมัติใช้พื้นที่กะทัดรัด วางแต่ละส่วนตามพิกัด XYZ ที่ระบุ",
        export_split_note: "แต่ละไฟล์ครอบคลุมได้ไม่เกิน {chunkLimit} ชังก์ รวมอากาศ หากเกินจะปฏิเสธไฟล์เดียว การแบ่งอัตโนมัติใช้พื้นที่กะทัดรัด วางแต่ละส่วนตามพิกัด XYZ ที่ระบุ",
        export_summary: 'เลือกแล้ว {chunks} ชังก์ · {blocks} บล็อก',
        export_parts: '{n} ส่วน → ZIP',
        export_oversize: '⚠ {n} ชังก์: เกินขีดจำกัด Bloxd (ประมาณ {chunkLimit} ต่อไฟล์)',
        export_single_small: 'เมื่อ ≤{chunkLimit} ชังก์ ทั้งสองทางจะได้ไฟล์เดียว',
        export_cancel: 'ยกเลิก', export_go: 'ดาวน์โหลด',
        file: 'ไฟล์', chunks: 'ชังก์', blocks: 'บล็อก', dims: 'ขนาด',
        selected: 'เลือก', column: 'คอลัมน์', topViewHint: 'หนึ่งเซลล์ = หนึ่งคอลัมน์ (x,z) คลิกเพื่อเลือกหรือยกเลิกทั้งคอลัมน์',
        noSelection: 'ยังไม่มีชังก์ที่มีบล็อกถูกเลือก', emptySchem: 'สเคมาหนึ่งนี้ไม่มีบล็อก',
        tooMany: 'ชังก์เกิน', export_guide: "แต่ละไฟล์ครอบคลุมได้ไม่เกิน {chunkLimit} ชังก์ รวมอากาศ หากเกินจะปฏิเสธไฟล์เดียว การแบ่งอัตโนมัติใช้พื้นที่กะทัดรัด วางแต่ละส่วนตามพิกัด XYZ ที่ระบุ"
    }
};
function t(k) {
    const l = (typeof localStorage !== 'undefined' && localStorage.getItem(LANG_KEY)) || 'en';
    return BloxdChunkPolicy.limitText((T[l] || T.en)[k] || T.en[k] || k);
}
function fmt(s, vars) { return String(s).replace(/\{(\w+)\}/g, (_, n) => vars[n] !== undefined ? vars[n] : '{' + n + '}'); }
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ─── État ───
let current = null;                 // { name, pos, size, chunks, nCX,nCY,nCZ, selection, columnSelected, columnHasBlocks, ... }
let engine = null, scene = null, camera = null, canvas = null;
let previewMesh = null, meshJob = null, buildJob = null;
let chunkMeta = [], chunkIndex = new Map();
let lineMeshes = { selected: null, deselected: null, empty: null };
let linesTimer = null;
let buildLimited = false;
let hoverCell = null;
let topViewGeom = null;
let topViewOpen = true;

// ─── Helpers ───
function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
// Keep the existing dense selector for small grids. Large sparse bounds use
// default-valued vectors: neither selections nor columns allocate the empty box.
function sparseVector(length, initial) {
    const values=new Map();let base=initial;
    return new Proxy({length,fill(v){base=v;values.clear();},invert(total){base=total-base;for(const[k,v]of values)values.set(k,total-v);}}, {
        get(o,k){if(k in o)return o[k];return values.has(k)?values.get(k):base;},
        set(o,k,v){if(v===base)values.delete(k);else values.set(k,v);return true;}
    });
}
function visitGrid(fn) {
    if(current.sparseUI){for(const m of chunkMeta)fn(m.cx,m.cy,m.cz);return;}
    for(let cz=0;cz<current.nCZ;cz++)for(let cy=0;cy<current.nCY;cy++)for(let cx=0;cx<current.nCX;cx++)fn(cx,cy,cz);
}
function columnYs(cx,cz) {
    return current.sparseUI?chunkMeta.filter(m=>m.cx===cx&&m.cz===cz).map(m=>m.cy):Array.from({length:current.nCY},(_,i)=>i);
}
function chunkKey(cx, cy, cz) { return cx + ',' + cy + ',' + cz; }
function chunkIndex3(cx, cy, cz) { return cx + cy * current.nCX + cz * current.nCX * current.nCY; }
function chunkHas(cx, cy, cz) { return current && hasOwn(current.chunks, chunkKey(cx, cy, cz)); }
function countChunkBlocks(arr) { let n = 0; for (let i = 0; i < arr.length; i++) if (arr[i] !== AIR) n++; return n; }

function blockColorHex(id) {
    if (typeof BloxdBlockColors !== 'undefined' && BloxdBlockColors.hex) return BloxdBlockColors.hex(id);
    let h = (id | 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h ^= h >>> 16;
    const v = 0x5a + (h & 0x3f);
    return '#' + [v, v, v].map(x => x.toString(16).padStart(2, '0')).join('');
}
function hexToRgb01(hex) {
    return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}
function colorFor(id) {
    if (typeof BloxdBlockColors !== 'undefined' && BloxdBlockColors.rgb) {
        const c = BloxdBlockColors.rgb(id);
        return [c[0], c[1], c[2], 1];
    }
    const rgb = hexToRgb01(blockColorHex(id));
    return [rgb[0], rgb[1], rgb[2], 1];
}

// ─── 3D ───
const FACES = [
    { d: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], n: [1, 0, 0] },
    { d: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], n: [-1, 0, 0] },
    { d: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], n: [0, 1, 0] },
    { d: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], n: [0, -1, 0] },
    { d: [0, 0, 1], c: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], n: [0, 0, 1] },
    { d: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], n: [0, 0, -1] }
];

function getNeighborId(x, y, z) {
    if (!current || x < 0 || y < 0 || z < 0 || x >= current.size.x || y >= current.size.y || z >= current.size.z) return 0;
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), cz = Math.floor(z / CHUNK);
    const arr = current.chunks[chunkKey(cx, cy, cz)];
    if (!arr) return 0;
    return arr[((x - cx * CHUNK) << 10) + ((y - cy * CHUNK) << 5) + (z - cz * CHUNK)];
}

function initPreview() {
    canvas = $('chunk-canvas');
    if (!canvas || typeof BABYLON === 'undefined') return;
    engine = new BABYLON.Engine(canvas, true, { powerPreference: 'high-performance' }, true);
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
    scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.07, 0.08, 0.1, 1);
    camera = new BABYLON.ArcRotateCamera('cam', -Math.PI / 3, Math.PI / 3.2, 30, new BABYLON.Vector3(0, 0, 0), scene);
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 2;
    camera.upperRadiusLimit = 10000;
    camera.wheelPrecision = 12;
    const light = new BABYLON.HemisphericLight('h', new BABYLON.Vector3(0.3, 1, 0.2), scene);
    light.intensity = 1.1;
    const l2 = new BABYLON.HemisphericLight('h2', new BABYLON.Vector3(-0.4, -0.5, -0.3), scene);
    l2.intensity = 0.35;
    engine.runRenderLoop(() => {
        if (buildJob) processBuildJob(12);
        scene.render();
    });
    window.addEventListener('resize', () => { if (engine) engine.resize(); drawTopView(); });

    // Clic sans glisser = basculer un chunk. Le clic-glissé reste la caméra.
    let down = false, downX = 0, downY = 0, moved = false;
    canvas.addEventListener('pointerdown', e => {
        if (e.button === 0) { down = true; downX = e.clientX; downY = e.clientY; moved = false; }
    });
    canvas.addEventListener('pointermove', e => {
        if (down && (Math.abs(e.clientX - downX) > 5 || Math.abs(e.clientY - downY) > 5)) moved = true;
    });
    canvas.addEventListener('pointerup', e => {
        if (e.button === 0 && down) {
            if (!moved) pickChunkAt(e.clientX, e.clientY);
            down = false;
        }
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
}

function startBuild() {
    chunkMeta.forEach(m => { m.faceStart = 0; m.faceEnd = 0; });
    if (!current || !chunkMeta.length) { buildJob = null; meshJob = null; return; }
    buildJob = { cursor: 0, pos: [], nor: [], col: [], ids: [], idx: [], facesChunk: [], faceBase: [], faces: 0, limited: false };
    meshJob = null;
}

function processBuildJob(budgetMs) {
    const j = buildJob;
    if (!j || !current) return;
    const t0 = performance.now();
    while (j.cursor < chunkMeta.length) {
        if (j.limited) break;
        const meta = chunkMeta[j.cursor];
        const arr = current.chunks[meta.key];
        if (arr) buildChunk(j, meta, arr, j.cursor);
        j.cursor++;
        if (performance.now() - t0 > budgetMs) break;
    }
    if (j.limited || j.cursor >= chunkMeta.length) finalizeMesh(j);
}

function buildChunk(j, meta, arr, metaIndex) {
    meta.faceStart = j.facesChunk.length;
    let stopped = false;
    for (let lx = 0; lx < CHUNK && !stopped; lx++) {
        for (let ly = 0; ly < CHUNK && !stopped; ly++) {
            for (let lz = 0; lz < CHUNK && !stopped; lz++) {
                const id = arr[(lx << 10) + (ly << 5) + lz];
                if (id === AIR) continue;
                const x = meta.cx * CHUNK + lx, y = meta.cy * CHUNK + ly, z = meta.cz * CHUNK + lz;
                for (let fi = 0; fi < FACES.length; fi++) {
                    const f = FACES[fi];
                    if (getNeighborId(x + f.d[0], y + f.d[1], z + f.d[2]) !== 0) continue;
                    if (j.faces >= FACE_CAP) { j.limited = true; stopped = true; break; }
                    const base = j.pos.length / 3;
                    for (let c = 0; c < 4; c++) {
                        const corner = f.c[c];
                        j.pos.push(x + corner[0], y + corner[1], z + corner[2]);
                        j.nor.push(f.n[0], f.n[1], f.n[2]);
                        j.ids.push(id);
                    }
                    const col = colorFor(id);
                    for (let v = 0; v < 4; v++) j.col.push(col[0], col[1], col[2], 1);
                    j.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
                    j.faceBase.push(col[0], col[1], col[2], 1);
                    j.facesChunk.push(metaIndex);
                    j.faces++;
                }
            }
        }
    }
    meta.faceEnd = j.facesChunk.length;
}

function finalizeMesh(j) {
    buildJob = null;
    if (j.faces === 0) { meshJob = null; return; }
    const mesh = new BABYLON.Mesh('chunkblocks', scene);
    const vd = new BABYLON.VertexData();
    vd.positions = new Float32Array(j.pos);
    vd.normals = new Float32Array(j.nor);
    vd.colors = new Float32Array(j.col);
    vd.indices = new Uint32Array(j.idx);
    vd.applyToMesh(mesh);
    if(window.BloxdTextures)BloxdTextures.apply(mesh,vd,j.ids);
    const mat = new BABYLON.StandardMaterial('chunkmat' + Date.now(), scene);
    mat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
    mat.backFaceCulling = true;
    mat.useVertexColors = true;
    if(window.BloxdTextures)BloxdTextures.install(mat);
    mesh.material = mat;
    mesh.isPickable = false;
    previewMesh = mesh;
    meshJob = j;
    if (j.limited) { buildLimited = true; updateInfo(); }
    // La sélection peut avoir changé pendant le build : applique l'état courant.
    applyAllSelectionToMesh();
}

function applyFaceColors(j, meta, selected) {
    if (!meta || meta.faceEnd <= meta.faceStart) return;
    const factor = selected ? 1 : 0.13;
    for (let f = meta.faceStart; f < meta.faceEnd; f++) {
        const b = f * 4, v0 = f * 16;
        for (let v = 0; v < 4; v++) {
            const ci = v0 + v * 4;
            j.col[ci] = j.faceBase[b] * factor;
            j.col[ci + 1] = j.faceBase[b + 1] * factor;
            j.col[ci + 2] = j.faceBase[b + 2] * factor;
            j.col[ci + 3] = 1;
        }
    }
}

function applyAllSelectionToMesh() {
    const j = meshJob;
    if (!j || !current) return;
    for (let mi = 0; mi < chunkMeta.length; mi++) {
        const meta = chunkMeta[mi];
        applyFaceColors(j, meta, current.selection[chunkIndex3(meta.cx, meta.cy, meta.cz)] === 1);
    }
    if (previewMesh) previewMesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, new Float32Array(j.col));
}

function applyChunkSelectionToMesh(metaIndex, selected) {
    if (metaIndex === undefined || metaIndex === null) return;
    const j = buildJob || meshJob;
    if (!j || !current) return;
    applyFaceColors(j, chunkMeta[metaIndex], selected);
    if (!buildJob && previewMesh) previewMesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, new Float32Array(j.col));
}

function clearPreview() {
    if (previewMesh) { previewMesh.dispose(false, true); previewMesh = null; }
    buildJob = null;
    meshJob = null;
}

// ─── Wireframes des chunks ───
const BOX_CORNERS = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const BOX_EDGES = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];

function addBoxEdges(lines, x0, y0, z0) {
    for (let e = 0; e < BOX_EDGES.length; e++) {
        const a = BOX_CORNERS[BOX_EDGES[e][0]], b = BOX_CORNERS[BOX_EDGES[e][1]];
        lines.push(new BABYLON.Vector3(x0 + a[0] * CHUNK, y0 + a[1] * CHUNK, z0 + a[2] * CHUNK));
        lines.push(new BABYLON.Vector3(x0 + b[0] * CHUNK, y0 + b[1] * CHUNK, z0 + b[2] * CHUNK));
    }
}

function makeLinesMesh(name, lines, color, alpha) {
    if (!lines.length) return null;
    const segments = [];
    for (let i = 0; i < lines.length; i += 2) segments.push([lines[i], lines[i + 1]]);
    const mesh = BABYLON.MeshBuilder.CreateLineSystem(name, { lines: segments }, scene);
    mesh.color = new BABYLON.Color3(color[0], color[1], color[2]);
    if ('alpha' in mesh) mesh.alpha = alpha;
    mesh.isPickable = false;
    return mesh;
}

function rebuildChunkLines() {
    if (!current || !scene) return;
    if (lineMeshes.selected) lineMeshes.selected.dispose();
    if (lineMeshes.deselected) lineMeshes.deselected.dispose();
    if (lineMeshes.empty) lineMeshes.empty.dispose();
    lineMeshes = { selected: null, deselected: null, empty: null };
    const selLines = [], desLines = [], emptyLines = [];
    visitGrid((cx,cy,cz)=>{
                const has = chunkHas(cx, cy, cz);
                const selected = current.selection[chunkIndex3(cx, cy, cz)] === 1;
                if (!has) addBoxEdges(emptyLines, cx * CHUNK, cy * CHUNK, cz * CHUNK);
                else if (selected) addBoxEdges(selLines, cx * CHUNK, cy * CHUNK, cz * CHUNK);
                else addBoxEdges(desLines, cx * CHUNK, cy * CHUNK, cz * CHUNK);
    });
    lineMeshes.selected = makeLinesMesh('chunklines-selected', selLines, [0.23, 0.83, 0.55], 1);
    lineMeshes.deselected = makeLinesMesh('chunklines-deselected', desLines, [0.88, 0.34, 0.34], 1);
    lineMeshes.empty = makeLinesMesh('chunklines-empty', emptyLines, [0.44, 0.49, 0.63], 0.42);
}

function scheduleLinesRebuild(immediate) {
    if (immediate) { rebuildChunkLines(); return; }
    if (linesTimer) return;
    linesTimer = setTimeout(() => { linesTimer = null; if (current) rebuildChunkLines(); }, 28);
}

// ─── Camera / picking ───
function frameCamera() {
    if (!camera || !current) return;
    const cx = current.size.x / 2, cy = current.size.y / 2, cz = current.size.z / 2;
    const radius = Math.max(4, Math.min(4000, Math.max(current.size.x, current.size.y, current.size.z) * 1.4 + 4));
    camera.setTarget(new BABYLON.Vector3(cx, cy, cz));
    camera.radius = radius;
    camera.alpha = -Math.PI / 3;
    camera.beta = Math.PI / 3.2;
}

function rayBox(ray, minX, minY, minZ, maxX, maxY, maxZ) {
    let tmin = -Infinity, tmax = Infinity;
    const o = [ray.origin.x, ray.origin.y, ray.origin.z], d = [ray.direction.x, ray.direction.y, ray.direction.z];
    const mn = [minX, minY, minZ], mx = [maxX, maxY, maxZ];
    for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]) < 1e-8) { if (o[a] < mn[a] || o[a] > mx[a]) return null; continue; }
        let t1 = (mn[a] - o[a]) / d[a], t2 = (mx[a] - o[a]) / d[a];
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
    }
    return tmax >= 0 ? Math.max(0, tmin) : null;
}

function pickChunkAt(clientX, clientY) {
    if (!current || !camera || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const dir = camera.getForwardRay().direction.clone();
    const right = camera.getDirection(BABYLON.Axis.X).normalize();
    const up = camera.getDirection(BABYLON.Axis.Y).normalize();
    const tan = Math.tan((camera.fov || 0.8) / 2);
    dir.addInPlace(right.scale(ndcX * tan * (rect.width / rect.height)));
    dir.addInPlace(up.scale(ndcY * tan));
    dir.normalize();
    const ray = new BABYLON.Ray(camera.position, dir);
    let best = null, bestT = Infinity;
    visitGrid((cx,cy,cz)=>{
                const t = rayBox(ray, cx * CHUNK, cy * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cy + 1) * CHUNK, (cz + 1) * CHUNK);
                if (t !== null && t < bestT) { bestT = t; best = {cx: cx, cy: cy, cz: cz}; }
    });
    if (best) toggleChunk(best.cx, best.cy, best.cz);
}

// ─── Sélection ───
function setChunkSelected(cx, cy, cz, value, silent) {
    if (!current) return;
    const idx = chunkIndex3(cx, cy, cz);
    if (idx < 0 || idx >= current.selection.length) return;
    const old = current.selection[idx];
    if (old === value) return;
    current.selection[idx] = value;
    const delta = value ? 1 : -1;
    current.selectedCount += delta;
    current.deselectedCount -= delta;
    const ci = cx + cz * current.nCX;
    current.columnSelected[ci] += delta;
    if (chunkHas(cx, cy, cz)) {
        current.selectedBlockChunks += delta;
    }
    if (!silent) {
        applyChunkSelectionToMesh(chunkIndex.get(chunkKey(cx, cy, cz)), value === 1);
        scheduleLinesRebuild();
        drawTopView();
        updateInfo();
    }
}

function toggleChunk(cx, cy, cz) { setChunkSelected(cx, cy, cz, current.selection[chunkIndex3(cx, cy, cz)] ? 0 : 1, false); }

function applyColumnColors(cx, cz, selected) {
    const j = buildJob || meshJob;
    if (!j) return;
    for (const cy of columnYs(cx,cz)) {
        const mi = chunkIndex.get(chunkKey(cx, cy, cz));
        if (mi !== undefined) applyFaceColors(j, chunkMeta[mi], selected);
    }
    if (!buildJob && previewMesh) previewMesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, new Float32Array(j.col));
}

function toggleColumn(cx, cz) {
    if (!current) return;
    const ci = cx + cz * current.nCX;
    let allSelected = true;
    for (const cy of columnYs(cx,cz)) {
        if (current.selection[chunkIndex3(cx, cy, cz)] !== 1) { allSelected = false; break; }
    }
    const value = allSelected ? 0 : 1;
    for (const cy of columnYs(cx,cz)) setChunkSelected(cx, cy, cz, value, true);
    applyColumnColors(cx, cz, value === 1);
    scheduleLinesRebuild();
    drawTopView();
    updateInfo();
}

function selectAllChunks() {
    if (!current) return;
    current.selection.fill(1);
    current.selectedCount = current.selection.length;
    current.deselectedCount = 0;
    current.columnSelected.fill(current.nCY);
    current.selectedBlockChunks = current.totalBlockChunks;
    applyAllSelectionToMesh();
    scheduleLinesRebuild();
    drawTopView();
    updateInfo();
}

function deselectAllChunks() {
    if (!current) return;
    current.selection.fill(0);
    current.selectedCount = 0;
    current.deselectedCount = current.selection.length;
    current.columnSelected.fill(0);
    current.selectedBlockChunks = 0;
    applyAllSelectionToMesh();
    scheduleLinesRebuild();
    drawTopView();
    updateInfo();
}

function invertSelection() {
    if (!current) return;
    if(current.sparseUI){
        current.selection.invert(1);current.columnSelected.invert(current.nCY);
        const old=current.selectedCount;current.selectedCount=current.deselectedCount;current.deselectedCount=old;
    } else {
    for (let i = 0; i < current.selection.length; i++) current.selection[i] = current.selection[i] ? 0 : 1;
    current.selectedCount = 0;
    for (let i = 0; i < current.selection.length; i++) if (current.selection[i]) current.selectedCount++;
    current.deselectedCount = current.selection.length - current.selectedCount;
    current.columnSelected.fill(0);
    for (let cz = 0; cz < current.nCZ; cz++) for (let cx = 0; cx < current.nCX; cx++) {
        let n = 0;
        for (let cy = 0; cy < current.nCY; cy++) if (current.selection[chunkIndex3(cx, cy, cz)]) n++;
        current.columnSelected[cx + cz * current.nCX] = n;
    }
    }
    current.selectedBlockChunks = 0;
    for (let mi = 0; mi < chunkMeta.length; mi++) {
        const meta = chunkMeta[mi];
        if (current.selection[chunkIndex3(meta.cx, meta.cy, meta.cz)]) current.selectedBlockChunks++;
    }
    applyAllSelectionToMesh();
    scheduleLinesRebuild();
    drawTopView();
    updateInfo();
}

// ─── Panneau d'information ───
function updateInfo() {
    const el = $('info-panel');
    if (!el) return;
    if (!current) { el.innerHTML = ''; el.style.display = 'none'; return; }
    const total = current.nCX * current.nCY * current.nCZ;
    let html = `<div class="file-block">
        <div class="file-name">📁 ${esc(current.name)}</div>
        <div class="file-meta"><b>${t('dims')}:</b> ${current.size.x} × ${current.size.y} × ${current.size.z} · <b>${current.totalBlocks.toLocaleString()}</b> ${t('blocks')}</div>
        <div class="file-meta"><b>${t('chunks')}:</b> ${current.totalBlockChunks.toLocaleString()} · <b>${current.selectedBlockChunks.toLocaleString()}</b> ${t('selected')}</div>
        <div class="file-meta">${t('dims')}: ${current.nCX}×${current.nCY}×${current.nCZ} = ${total.toLocaleString()} grid cells (including unstored air)</div>
        ${buildLimited ? `<div class="warn-line">⚠ ${t('preview_limited')}</div>` : ''}
    </div>`;
    html += `<hr><div class="legend-row"><i class="legend-sw selected"></i>${t('legendSelected')}</div>
        <div class="legend-row"><i class="legend-sw deselected"></i>${t('legendDeselected')}</div>
        <div class="legend-row"><i class="legend-sw empty"></i>${t('legendEmpty')}</div>`;
    html += `<div class="click-hint">💡 ${t('clickHint')}</div>`;
    if (!current.selectedBlockChunks) html += `<div class="warn-line">⚠ ${t('noSelection')}</div>`;
    el.innerHTML = html;
    el.style.display = 'block';
    const dl = $('btn-download');
    if (dl) dl.disabled = !current.selectedBlockChunks;
}

// ─── Vue du haut ───
function drawTopView() {
    const cv = $('top-view-canvas');
    if (!cv || !current) return;
    const rect = cv.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.floor(rect.width * dpr)), ph = Math.max(1, Math.floor(rect.height * dpr));
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#101218';
    ctx.fillRect(0, 0, W, H);
    const pad = 10;
    const gw = Math.max(1, W - pad * 2), gh = Math.max(1, H - pad * 2);
    const cell = current.sparseUI?Math.min(gw/current.nCX,gh/current.nCZ):Math.max(1, Math.floor(Math.min(gw / current.nCX, gh / current.nCZ)));
    const gridW = cell * current.nCX, gridH = cell * current.nCZ;
    const gx = pad + (gw - gridW) / 2, gy = pad + (gh - gridH) / 2;
    topViewGeom = { gx: gx, gy: gy, cell: cell };
    const columns=current.sparseUI?Array.from(new Set(chunkMeta.map(m=>m.cx+','+m.cz))).map(k=>k.split(',').map(Number)):null;
    const paint=(cx,cz)=>{
            const x = gx + cx * cell, y = gy + cz * cell;
            const ci = cx + cz * current.nCX;
            const has = current.columnHasBlocks[ci];
            const selCount = current.columnSelected[ci];
            if (!has) {
                ctx.fillStyle = '#232838';
            } else if (selCount === current.nCY) {
                ctx.fillStyle = 'rgba(61,212,138,0.55)';
            } else if (selCount === 0) {
                ctx.fillStyle = 'rgba(224,85,85,0.45)';
            } else {
                ctx.fillStyle = 'rgba(255,176,32,0.42)';
                ctx.fillRect(x, y, cell, cell);
                const frac = selCount / current.nCY;
                ctx.fillStyle = 'rgba(61,212,138,0.75)';
                ctx.fillRect(x + cell * 0.78, y + cell * (1 - frac), Math.max(1, cell * 0.16), Math.max(1, cell * frac));
            }
            ctx.strokeStyle = 'rgba(255,255,255,0.055)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, cell - 1), Math.max(1, cell - 1));
    };
    if(columns)for(const[cx,cz]of columns)paint(cx,cz);
    else for(let cz=0;cz<current.nCZ;cz++)for(let cx=0;cx<current.nCX;cx++)paint(cx,cz);
    if (hoverCell) {
        const hx = gx + hoverCell.cx * cell, hy = gy + hoverCell.cz * cell;
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2;
        ctx.strokeRect(hx + 1, hy + 1, Math.max(2, cell - 2), Math.max(2, cell - 2));
    }
    const status = $('top-view-status');
    if (status) {
        if (hoverCell) {
            const ci = hoverCell.cx + hoverCell.cz * current.nCX;
            const n = current.columnSelected[ci];
            const has = current.columnHasBlocks[ci];
            status.textContent = fmt(t('topViewHover'), { cx: hoverCell.cx, cz: hoverCell.cz, n: n, total: current.nCY, empty: has ? '' : t('topViewEmpty') });
        } else {
            status.textContent = fmt(t('topViewSelected'), { n: current.selectedBlockChunks.toLocaleString(), total: current.totalBlockChunks.toLocaleString() });
        }
    }
}

function cellFromEvent(e) {
    if (!current || !topViewGeom) return null;
    const cv = $('top-view-canvas');
    const rect = cv.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const cx = Math.floor((x - topViewGeom.gx) / topViewGeom.cell);
    const cz = Math.floor((y - topViewGeom.gy) / topViewGeom.cell);
    if (cx < 0 || cx >= current.nCX || cz < 0 || cz >= current.nCZ) return null;
    return { cx: cx, cz: cz };
}

function showTopView(open) {
    topViewOpen = open;
    const panel = $('top-view-panel');
    const btn = $('btn-view-2d');
    if (panel) panel.classList.toggle('hidden', !open);
    if (btn) btn.classList.toggle('active', open);
    const btn3d = $('btn-view-3d');
    if (btn3d) btn3d.classList.toggle('active', !open);
    if (open) requestAnimationFrame(drawTopView);
}

// ─── Import ───
async function loadFile(file) {
    try {
        const buf = new Uint8Array(await file.arrayBuffer());
        let parsed = BloxdSchemConverter.parseBloxdschemChunks(buf);
        const normalized=BloxdChunkPolicy.plan(parsed.chunks,parsed.size),fileOffset=BloxdChunkPolicy.filenameOffset(file.name),sourceOrigin={x:parsed.pos.x+normalized.offset.x+fileOffset.x,y:parsed.pos.y+normalized.offset.y+fileOffset.y,z:parsed.pos.z+normalized.offset.z+fileOffset.z};
        if(Object.values(normalized.offset).some(n=>n!==0)||['x','y','z'].some(k=>normalized.size[k]!==parsed.size[k])){
            const shifted={};for(const group of normalized.groups)for(const r of group)shifted[r.pos.join(',')]=r.data;
            parsed={...parsed,size:normalized.size,chunks:shifted,nCX:Math.ceil(normalized.size.x/32),nCY:Math.ceil(normalized.size.y/32),nCZ:Math.ceil(normalized.size.z/32)};
        }
        if (!parsed.size.x || !parsed.size.y || !parsed.size.z) throw new Error(t('err_read'));
        const nCX = parsed.nCX, nCY = parsed.nCY, nCZ = parsed.nCZ;
        const total = nCX * nCY * nCZ;
        if (!Number.isSafeInteger(total) || Object.keys(parsed.chunks).length > MAX_EDITOR_CHUNKS) throw new Error(fmt(t('too_many_chunks'), { n: Object.keys(parsed.chunks).length }));
        const sparseUI=total>MAX_EDITOR_CHUNKS;

        // On ne garde que les chunks non vides et cohérents avec la grille.
        const chunks = {};
        let totalBlocks = 0;
        for (const k in parsed.chunks) {
            if (!hasOwn(parsed.chunks, k)) continue;
            const p = k.split(','), cx = +p[0], cy = +p[1], cz = +p[2];
            if (cx < 0 || cx >= nCX || cy < 0 || cy >= nCY || cz < 0 || cz >= nCZ) continue;
            const arr = parsed.chunks[k];
            let n = 0;
            for (let i = 0; i < arr.length; i++) if (arr[i] !== AIR) n++;
            if (!n) continue;
            chunks[k] = arr;
            totalBlocks += n;
        }

        const selection = sparseUI?sparseVector(total,1):new Uint8Array(total).fill(1);
        const columnSelected = sparseUI?sparseVector(nCX*nCZ,nCY):new Uint16Array(nCX * nCZ).fill(nCY);
        const columnHasBlocks = sparseUI?sparseVector(nCX*nCZ,0):new Uint8Array(nCX * nCZ);
        const meta = [];
        for (const k in chunks) {
            if (!hasOwn(chunks, k)) continue;
            const p = k.split(','), cx = +p[0], cy = +p[1], cz = +p[2];
            columnHasBlocks[cx + cz * nCX] = 1;
            meta.push({ key: k, cx: cx, cy: cy, cz: cz, faceStart: 0, faceEnd: 0 });
        }
        chunkIndex = new Map();
        meta.forEach((m, i) => chunkIndex.set(m.key, i));

        current = {
            name: parsed.name || file.name.replace(/\.[^.]+$/, ''),
            pos: parsed.pos, sourceOrigin, size: parsed.size, chunks: chunks,
            nCX: nCX, nCY: nCY, nCZ: nCZ, sparseUI,
            selection: selection, columnSelected: columnSelected, columnHasBlocks: columnHasBlocks,
            selectedCount: total, deselectedCount: 0,
            selectedBlockChunks: meta.length, totalBlockChunks: meta.length,
            totalBlocks: totalBlocks
        };
        chunkMeta = meta;
        hoverCell = null;
        buildLimited = false;
        clearPreview();
        renderAll();
        updateInfo();
        syncStartGuide();
    } catch (e) {
        console.error(e);
        showToast(t('err_read') + (e && e.message ? ' — ' + e.message : ''));
    }
}

function renderAll() {
    if (!current) return;
    rebuildChunkLines();
    startBuild();
    frameCamera();
    drawTopView();
    updateInfo();
}

function syncStartGuide() {
    const g = $('start-guide');
    if (g) g.classList.toggle('hidden', !!current);
}

function showToast(msg) {
    const el = $('info-panel');
    if (!el) return;
    el.style.display = 'block';
    const d = document.createElement('div');
    d.className = 'warn-line';
    d.style.color = 'var(--danger)';
    d.textContent = '⚠ ' + msg;
    el.prepend(d);
    setTimeout(() => d.remove(), 6000);
}

// ─── Export ───
function buildSelectedMap() {
    if (!current) return null;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -1, blocks = 0;
    const keys = [];
    for (const k in current.chunks) {
        if (!hasOwn(current.chunks, k)) continue;
        const p = k.split(','), cx = +p[0], cy = +p[1], cz = +p[2];
        if (current.selection[chunkIndex3(cx, cy, cz)] !== 1) continue;
        const nBlocks = countChunkBlocks(current.chunks[k]);
        if (!nBlocks) continue;
        keys.push(k);
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;
        if (cy > maxY) maxY = cy;
        blocks += nBlocks;
    }
    if (!keys.length) return null;
    const map = {};
    for (const k of keys) {
        const p = k.split(','), cx = +p[0], cy = +p[1], cz = +p[2];
        map[k] = current.chunks[k];
    }
    return {
        chunks: map, blocks: blocks,
        width: current.size.x,
        length: current.size.z,
        height: current.size.y,
        nCX: current.nCX,
        nCZ: current.nCZ
    };
}

function openExportModal() {
    if (!current) return;
    const sel = buildSelectedMap();
    if (!sel) { showToast(t('noSelection')); return; }
    const nCY = Math.ceil(sel.height / CHUNK);
    const totalChunks = BloxdChunkPolicy.coveredCount({x:sel.width,y:sel.height,z:sel.length});
    const rects = BloxdSchemConverter.partitionGridChunks(sel.chunks, sel.nCX, nCY, sel.nCZ, BloxdChunkPolicy.MAX_CHUNKS_PER_FILE);
    const splitParts = rects.length;

    let summary = `<b>${totalChunks.toLocaleString()}</b> ${t('chunks')} · 🧱 <b>${sel.blocks.toLocaleString()}</b> ${t('blocks')}`;
    if (totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) summary += `<div class="warn">${fmt(t('export_oversize'), { n: totalChunks })}</div>`;
    if (totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) summary += `<div>${t('export_split')} : ${fmt(t('export_parts'), { n: splitParts })}</div>`;
    $('export-summary').innerHTML = summary;
    $('lbl-export-note').textContent = totalChunks <= BloxdChunkPolicy.MAX_CHUNKS_PER_FILE ? t('export_single_small') : t('export_choose');

    const single = document.querySelector('input[name="export-mode"][value="single"]');
    const split = document.querySelector('input[name="export-mode"][value="split"]');
    const splitLabel = split.closest('.radio-label');
    if (totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) {
        split.checked = true;
        if (splitLabel) splitLabel.classList.remove('disabled');
    } else {
        single.checked = true;
        split.checked = false;
        if (splitLabel) splitLabel.classList.add('disabled');
    }
    split.disabled = false;
    $('export-modal').classList.add('active');
}

function closeExportModal() { $('export-modal').classList.remove('active'); }

function selectedExportMode() {
    const el = document.querySelector('input[name="export-mode"]:checked');
    return el ? el.value : 'single';
}

async function doExport(mode) {
    try { return await performExport(mode); }
    catch (error) { alert(error.message || String(error)); }
}
async function performExport(mode) {
    closeExportModal();
    if (!current) return;
    const sel = buildSelectedMap();
    if (!sel) { showToast(t('noSelection')); return; }
    const nCY = Math.ceil(sel.height / CHUNK);
    const baseName = (current.name.replace(/\.bloxdschem$/i, '') + '_selection').replace(/[^\w\-]+/g, '_') || 'selection';
    const parts=BloxdSchemConverter.buildOutputs({name:baseName,grid:{chunks:sel.chunks,width:sel.width,height:sel.height,length:sel.length}},{mode});
    for(const p of parts){const o=current.sourceOrigin||{x:0,y:0,z:0};p.ox+=o.x;p.oy+=o.y;p.oz+=o.z;if(o.x||o.y||o.z)p.filename=p.filename.replace(/(?:_x-?\d+(?:_y-?\d+)?_z-?\d+)?\.bloxdschem$/,`_x${p.ox}${p.oy?'_y'+p.oy:''}_z${p.oz}.bloxdschem`);}
    if (!parts.length) { showToast(t('noSelection')); return; }
    if (parts.length === 1) {
        downloadBlob(new Blob([parts[0].bytes], { type: 'application/octet-stream' }), parts[0].filename);
        return;
    }
    if (typeof JSZip === 'undefined') { alert('JSZip indisponible (CDN)'); return; }
    const zip = new JSZip();
    const lines = [t('export_guide'), ''];
    for (const p of parts) {
        zip.file(p.filename, p.bytes);
        lines.push(`  • ${p.filename} → offset (${p.ox}, ${p.oy}, ${p.oz})`);
    }
    zip.file('GUIDE.txt', lines.join('\n'));
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    downloadBlob(blob, baseName + '.zip');
}

function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ─── Boot ───
function applyI18n() {
    $('lbl-import').textContent = t('import');
    $('lbl-download').textContent = t('download');
    $('lbl-select-all').textContent = t('selectAll');
    $('lbl-deselect-all').textContent = t('deselectAll');
    $('lbl-invert').textContent = t('invert');
    $('lbl-view-2d').textContent = t('view2d');
    $('lbl-top-view').textContent = t('topView');
    $('lbl-legend-selected').textContent = t('legendSelected');
    $('lbl-legend-deselected').textContent = t('legendDeselected');
    $('lbl-legend-empty').textContent = t('legendEmpty');
    $('drop-msg').textContent = t('drop');
    $('lbl-export-title').textContent = t('export_choose');
    $('lbl-export-single-title').textContent = t('export_single');
    $('lbl-export-single-note').textContent = t('export_single_note');
    $('lbl-export-split-title').textContent = t('export_split');
    $('lbl-export-split-note').textContent = t('export_split_note');
    $('lbl-export-cancel').textContent = t('export_cancel');
    $('lbl-export-go').textContent = t('export_go');
    const sg = (id, key) => { const el = $(id); if (el) el.textContent = t(key); };
    sg('sg-title', 'sg_title'); sg('sg-1', 'sg_1'); sg('sg-2', 'sg_2'); sg('sg-3', 'sg_3'); sg('sg-note', 'sg_note'); sg('sg-import', 'sg_btn');
    if (current) updateInfo();
}

async function boot() {
    applyI18n();
    // Couleurs de blocs partagées (nameToId) — sans elles l'aperçu reste en gris.
    try {
        const res = await fetch('nameToId.json', { cache: 'force-cache' });
        if (res.ok) {
            const names = await res.json();
            if (typeof BloxdBlockColors !== 'undefined') BloxdBlockColors.init(names);
        }
    } catch (e) { /* palette par défaut */ }
    initPreview();

    $('btn-import').addEventListener('click', () => $('file-input').click());
    $('sg-import').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', e => {
        const f = e.target.files && e.target.files[0];
        if (f) loadFile(f);
        e.target.value = '';
    });
    $('btn-select-all').addEventListener('click', selectAllChunks);
    $('btn-deselect-all').addEventListener('click', deselectAllChunks);
    $('btn-invert').addEventListener('click', invertSelection);
    $('btn-download').addEventListener('click', openExportModal);
    $('btn-export-cancel').addEventListener('click', closeExportModal);
    $('btn-export-go').addEventListener('click', () => doExport(selectedExportMode()));
    $('export-modal').addEventListener('click', e => { if (e.target === $('export-modal')) closeExportModal(); });
    $('btn-view-2d').addEventListener('click', () => showTopView(!topViewOpen));
    $('btn-view-3d').addEventListener('click', () => showTopView(false));
    $('btn-top-view-close').addEventListener('click', () => showTopView(false));

    const cv = $('top-view-canvas');
    cv.addEventListener('pointermove', e => {
        const cell = cellFromEvent(e);
        const changed = !hoverCell !== !cell || (cell && hoverCell && (cell.cx !== hoverCell.cx || cell.cz !== hoverCell.cz));
        if (changed) { hoverCell = cell; drawTopView(); }
    });
    cv.addEventListener('pointerleave', () => { if (hoverCell) { hoverCell = null; drawTopView(); } });
    cv.addEventListener('click', e => {
        const cell = cellFromEvent(e);
        if (cell) toggleColumn(cell.cx, cell.cz);
    });

    const overlay = $('drop-overlay');
    canvas.addEventListener('dragover', e => { e.preventDefault(); overlay.classList.add('active'); });
    canvas.addEventListener('dragleave', () => overlay.classList.remove('active'));
    canvas.addEventListener('drop', async e => {
        e.preventDefault();
        overlay.classList.remove('active');
        const f = e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) loadFile(f);
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeExportModal();
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) e.preventDefault();
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
