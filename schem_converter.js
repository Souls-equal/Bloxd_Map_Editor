/**
 * schem_converter.js — UI du 5ᵉ outil : Minecraft schem → .bloxdschem
 * Déposez un .schem (Sponge), .schematic (MCEdit) ou .litematic (Litematica),
 * l'outil le convertit en .bloxdschem (découpe automatique en ZIP si > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE chunks).
 *
 * Logique de conversion : schem_converter-core.js (basé sur M2B & hansdiewurst).
 * Bilingue+ (lit bloxdTools.lang), clavier ZQSD/WASD partagé (bloxdTools.keyboard).
 */
(function () {
'use strict';

// ─── i18n ───
const LANG_KEY = 'bloxdTools.lang';
const KB_KEY = 'bloxdTools.keyboard';
const MC_MAP_KEY = 'bloxdTools.mcMap';   // correspondances manuelles { mc_name: bloxd_name }

const T = {
    en: {
        import: 'Import Minecraft schem', mappings: 'Mappings', download: 'Download',
        drop: 'Drop .schem / .schematic / .litematic here',
        dims: 'Dimensions', blocks: 'blocks', chunks: 'chunks',
        single_file: '1 .bloxdschem file', parts_zip: 'part(s) → ZIP (Bloxd {chunkLimit}-chunk limit)',
        export_single: 'One .bloxdschem file',
        export_split: 'Split for Bloxd',
        export_single_note: "At most {chunkLimit} covered chunks per file, INCLUDING AIR. Single-file requests fail above this limit. Auto-split uses compact regions; paste each at its listed XYZ offset.",
        export_split_note: "At most {chunkLimit} covered chunks per file, INCLUDING AIR. Single-file requests fail above this limit. Auto-split uses compact regions; paste each at its listed XYZ offset.",
        export_choose: 'Choose the output format',
        export_summary: '{chunks} chunks · {blocks} blocks',
        export_parts: '{n} part(s) → ZIP',
        export_oversize: '⚠ {n} chunks: above the Bloxd limit (~{chunkLimit} per file).',
        export_single_small: '≤{chunkLimit} chunks: both options produce a single .bloxdschem.',
        export_ok: 'OK', export_cancel: 'Cancel', export_go: 'Download', file: 'file', units: 'files',
        err_huge: 'Too large: {n} chunks',
        unmapped: 'block type(s) without Bloxd equivalent → Dirt', adjust: 'Adjust mappings',
        map_title: 'Block mappings',
        map_note: 'These Minecraft blocks have no Bloxd equivalent and were replaced with Dirt. Choose a Bloxd block for each (the choice is remembered), then re-convert.',
        map_placeholder: 'Bloxd block name…', reset: 'Reset', close: 'Close', save_reconvert: 'Save & re-convert',
        no_unknown: 'No unmapped block — everything has a Bloxd equivalent. ✔',
        err_read: 'Unreadable file', err_format: 'Unrecognized format (expected .schem, .schematic or .litematic)',
        converted: 'converted', nothing: 'Nothing loaded',
        preview_too_big: 'Preview hidden (too many faces)',
        preview: 'Map', preview_off: 'Map off',
        preview_hidden: '3D preview hidden. Click “Map” to show it.',
        preview_auto_hidden: '⚠ Preview hidden: {n} chunks (> 300). Click “Map” to load it (may lag).',
        attribution: 'Conversion logic & block mappings from M2B (RealSlothuLT3) and hansdiewurst/converter',
        guide: 'Schem parts exported by Schem Converter. Import them all at once in Schem Placer: they are re-merged automatically using the _x…_z… offsets in the file names.',
        sg_title: 'Minecraft → Bloxd',
        sg_1: 'Drop a .schem (Sponge), a .schematic (MCEdit) or a .litematic (Litematica).',
        sg_2: 'Blocks with no Bloxd equivalent become Dirt — change them in Mappings.',
        sg_3: 'Download a .bloxdschem, or split it for Bloxd (ZIP above {chunkLimit} chunks). Choose the format at export.',
        sg_note: 'This is not a terrain editor. To sculpt, open Terrain Editor next and import the .bloxdschem.',
        sg_btn: 'Choose a Minecraft file',
    },
    fr: {
        import: 'Importer schem Minecraft', mappings: 'Correspondances', download: 'Télécharger',
        drop: 'Déposez votre .schem / .schematic / .litematic ici',
        dims: 'Dimensions', blocks: 'blocs', chunks: 'chunks',
        single_file: '1 fichier .bloxdschem', parts_zip: 'partie(s) → ZIP (limite de {chunkLimit} chunks Bloxd)',
        export_single: 'Un seul .bloxdschem',
        export_split: 'Découpé pour Bloxd',
        export_single_note: "Maximum {chunkLimit} chunks couverts par fichier, AIR COMPRIS. Le mode fichier unique refuse tout dépassement. La découpe utilise des régions compactes : coller chacune à sa position XYZ indiquée.",
        export_split_note: "Maximum {chunkLimit} chunks couverts par fichier, AIR COMPRIS. Le mode fichier unique refuse tout dépassement. La découpe utilise des régions compactes : coller chacune à sa position XYZ indiquée.",
        export_choose: 'Choisir le format de sortie',
        export_summary: '{chunks} chunks · {blocks} blocs',
        export_parts: '{n} partie(s) → ZIP',
        export_oversize: '⚠ {n} chunks : au-delà de la limite Bloxd (~{chunkLimit} par fichier).',
        export_single_small: '≤{chunkLimit} chunks : les deux options donnent un seul .bloxdschem.',
        export_ok: 'OK', export_cancel: 'Annuler', export_go: 'Télécharger', file: 'fichier', units: 'fichiers',
        err_huge: 'Trop volumineux : {n} chunks',
        unmapped: 'type(s) de bloc sans équivalent Bloxd → Dirt', adjust: 'Ajuster les correspondances',
        map_title: 'Correspondances de blocs',
        map_note: 'Ces blocs Minecraft n\'ont pas d\'équivalent Bloxd et ont été remplacés par de la Dirt. Choisissez un bloc Bloxd pour chacun (le choix est mémorisé), puis re-convertissez.',
        map_placeholder: 'Nom du bloc Bloxd…', reset: 'Réinitialiser', close: 'Fermer', save_reconvert: 'Enregistrer & re-convertir',
        no_unknown: 'Aucun bloc sans équivalent — tout est converti. ✔',
        err_read: 'Fichier illisible', err_format: 'Format non reconnu (attendu .schem, .schematic ou .litematic)',
        converted: 'converti', nothing: 'Rien de chargé',
        preview_too_big: 'Aperçu masqué (trop de faces)',
        preview: 'Carte', preview_off: 'Carte masquée',
        preview_hidden: 'Aperçu 3D masqué. Cliquez sur « Carte » pour l’afficher.',
        preview_auto_hidden: '⚠ Aperçu masqué : {n} chunks (> 300). Cliquez sur « Carte » pour le recharger (peut ralentir).',
        attribution: 'Logique de conversion et tables de blocs issues de M2B (RealSlothuLT3) et hansdiewurst/converter',
        guide: 'Parties de schem exportées par Schem Converter. Importez-les toutes en même temps dans Schem Placer : elles sont refusionnées automatiquement grâce aux offsets _x…_z… des noms de fichiers.',
        sg_title: 'Minecraft → Bloxd',
        sg_1: 'Dépose un .schem (Sponge), un .schematic (MCEdit) ou un .litematic (Litematica).',
        sg_2: 'Les blocs sans équivalent deviennent de la Dirt — tu peux les changer dans Correspondances.',
        sg_3: 'Télécharge un .bloxdschem, ou découpe-le pour Bloxd (ZIP au-delà de {chunkLimit} chunks). Le format se choisit à l\'export.',
        sg_note: 'Ce n’est pas un éditeur de terrain. Pour sculpter, ouvre ensuite Terrain Editor et importe le .bloxdschem.',
        sg_btn: 'Choisir un fichier Minecraft',
    },
    ja: {
        import: 'Minecraft スケマをインポート', mappings: 'ブロック対応', download: 'ダウンロード',
        drop: '.schem / .schematic / .litematic をドロップ',
        dims: 'サイズ', blocks: 'ブロック', chunks: 'チャンク',
        single_file: '.bloxdschem 1ファイル', parts_zip: '分割 → ZIP（Bloxdの{chunkLimit}チャンク制限）',
        export_single: '.bloxdschem 1ファイル',
        export_split: 'Bloxd用に分割',
        export_single_note: "空気を含む範囲全体で1ファイル最大{chunkLimit}チャンクです。超過時は単一ファイル出力を拒否します。自動分割した各パーツは指定のXYZ座標に貼り付けてください。",
        export_split_note: "空気を含む範囲全体で1ファイル最大{chunkLimit}チャンクです。超過時は単一ファイル出力を拒否します。自動分割した各パーツは指定のXYZ座標に貼り付けてください。",
        export_choose: '出力形式を選択',
        export_summary: '{chunks}チャンク · {blocks}ブロック',
        export_parts: '{n}パート → ZIP',
        export_oversize: '⚠ {n}チャンク：Bloxdの上限（1ファイル約{chunkLimit}）を超えています。',
        export_single_small: '{chunkLimit}チャンク以下では、どちらも1ファイルになります。',
        export_ok: 'OK', export_cancel: 'キャンセル', export_go: 'ダウンロード', file: 'ファイル', units: 'ファイル',
        err_huge: '大きすぎます：{n}チャンク',
        unmapped: '対応するBloxdブロックがないタイプ → Dirt', adjust: '対応を調整',
        map_title: 'ブロック対応',
        map_note: 'これらのMinecraftブロックにはBloxdでの対応がなくDirtに置き換えられました。それぞれBloxdブロックを選択（保存されます）して再変換してください。',
        map_placeholder: 'Bloxdブロック名…', reset: 'リセット', close: '閉じる', save_reconvert: '保存して再変換',
        no_unknown: '未対応ブロックなし — すべて変換済み ✔',
        err_read: '読み込み失敗', err_format: '未対応の形式（.schem / .schematic / .litematic のみ）',
        converted: '変換済み', nothing: '未読込',
        preview_too_big: 'プレビュー非表示（面が多すぎ）',
        preview: 'マップ', preview_off: 'マップ非表示',
        preview_hidden: '3Dプレビューを隠しています。「マップ」で表示できます。',
        preview_auto_hidden: '⚠ {n} チャンク（300超）のためプレビューを隠しました。「マップ」で読み込むと重くなる場合があります。',
        attribution: '変換ロジック・ブロック表：M2B (RealSlothuLT3) と hansdiewurst/converter より',
        guide: 'Schem Converterが分割出力したパーツ。Schem Placerにまとめてインポートすると、ファイル名の _x…_z… オフセットで自動再結合されます。',
        sg_title: 'Minecraft → Bloxd',
        sg_1: '.schem（Sponge）/ .schematic（MCEdit）/ .litematic（Litematica）をドロップ。',
        sg_2: '対応のないブロックは Dirt になります。「ブロック対応」で変更できます。',
        sg_3: '.bloxdschem をダウンロード、または Bloxd 用に分割（{chunkLimit}チャンク超は ZIP）。形式はエクスポート時に選択。',
        sg_note: '地形エディタではありません。削るなら Terrain Editor で .bloxdschem をインポート。',
        sg_btn: 'Minecraftファイルを選ぶ',
    },
    ko: {
        import: '마인크래프트 스케매 가져오기', mappings: '블록 매핑', download: '내려받기',
        drop: '.schem / .schematic / .litematic 파일을 드롭',
        dims: '크기', blocks: '블록', chunks: '청크',
        single_file: '.bloxdschem 1개 파일', parts_zip: '분할 → ZIP (Bloxd {chunkLimit}청크 제한)',
        export_single: '.bloxdschem 1개 파일',
        export_split: 'Bloxd용으로 분할',
        export_single_note: "공기를 포함한 전체 범위가 파일당 최대 {chunkLimit}청크입니다. 초과 시 단일 파일 요청은 거부됩니다. 자동 분할한 각 파트를 표시된 XYZ 좌표에 붙여 넣으세요.",
        export_split_note: "공기를 포함한 전체 범위가 파일당 최대 {chunkLimit}청크입니다. 초과 시 단일 파일 요청은 거부됩니다. 자동 분할한 각 파트를 표시된 XYZ 좌표에 붙여 넣으세요.",
        export_choose: '출력 형식 선택',
        export_summary: '{chunks}청크 · {blocks}블록',
        export_parts: '{n}개 파트 → ZIP',
        export_oversize: '⚠ {n}청크: Bloxd 제한(파일당 약 {chunkLimit})을 초과합니다.',
        export_single_small: '{chunkLimit}청크 이하에서는 두 옵션 모두 단일 파일입니다.',
        export_ok: 'OK', export_cancel: '취소', export_go: '다운로드', file: '파일', units: '파일',
        err_huge: '너무 큼: {n}청크',
        unmapped: 'Bloxd 대응 블록 없는 유형 → Dirt', adjust: '매핑 조정',
        map_title: '블록 매핑',
        map_note: '이 마인크래프트 블록들은 Bloxd 대응이 없어 Dirt로 대체되었습니다. 각각 Bloxd 블록을 선택(저장됨)한 뒤 다시 변환하세요.',
        map_placeholder: 'Bloxd 블록 이름…', reset: '초기화', close: '닫기', save_reconvert: '저장 후 다시 변환',
        no_unknown: '매핑 안 된 블록 없음 — 모두 변환됨 ✔',
        err_read: '읽을 수 없는 파일', err_format: '인식할 수 없는 형식 (.schem / .schematic / .litematic 필요)',
        converted: '변환됨', nothing: '로드 없음',
        preview_too_big: '미리보기 숨김 (면이 너무 많음)',
        preview: '맵', preview_off: '맵 숨김',
        preview_hidden: '3D 미리보기가 숨겨져 있습니다. 「맵」을 눌러 표시하세요.',
        preview_auto_hidden: '⚠ {n}청크(300 초과)로 미리보기를 숨겼습니다. 「맵」을 누르면 불러오지만 느려질 수 있습니다.',
        attribution: '변환 로직·블록 표: M2B (RealSlothuLT3) 및 hansdiewurst/converter',
        guide: 'Schem Converter가 분할 출력한 파트입니다. Schem Placer에 모두 가져오면 파일명의 _x…_z… 오프셋으로 자동 병합됩니다.',
        sg_title: 'Minecraft → Bloxd',
        sg_1: '.schem(Sponge) / .schematic(MCEdit) / .litematic(Litematica)을 드롭하세요.',
        sg_2: '대응 없는 블록은 Dirt가 됩니다. «블록 매핑»에서 바꿀 수 있습니다.',
        sg_3: '.bloxdschem을 받거나 Bloxd용으로 분할합니다({chunkLimit}청크 초과는 ZIP). 형식은 내보내기 때 선택합니다.',
        sg_note: '지형 에디터가 아닙니다. 깎으려면 Terrain Editor에서 .bloxdschem을 가져오세요.',
        sg_btn: '마인크래프트 파일 선택',
    },
    th: {
        import: 'นำเข้าสเคม Minecraft', mappings: 'การจับคู่บล็อก', download: 'ดาวน์โหลด',
        drop: 'วางไฟล์ .schem / .schematic / .litematic ที่นี่',
        dims: 'ขนาด', blocks: 'บล็อก', chunks: 'ชังก์',
        single_file: 'ไฟล์ .bloxdschem 1 ไฟล์', parts_zip: 'ส่วน → ZIP (จำกัด {chunkLimit} ชังก์ต่อไฟล์)',
        export_single: '.bloxdschem ไฟล์เดียว',
        export_split: 'แยกสำหรับ Bloxd',
        export_single_note: "แต่ละไฟล์ครอบคลุมได้ไม่เกิน {chunkLimit} ชังก์ รวมอากาศ หากเกินจะปฏิเสธไฟล์เดียว การแบ่งอัตโนมัติใช้พื้นที่กะทัดรัด วางแต่ละส่วนตามพิกัด XYZ ที่ระบุ",
        export_split_note: "แต่ละไฟล์ครอบคลุมได้ไม่เกิน {chunkLimit} ชังก์ รวมอากาศ หากเกินจะปฏิเสธไฟล์เดียว การแบ่งอัตโนมัติใช้พื้นที่กะทัดรัด วางแต่ละส่วนตามพิกัด XYZ ที่ระบุ",
        export_choose: 'เลือกรูปแบบการส่งออก',
        export_summary: '{chunks} ชังก์ · {blocks} บล็อก',
        export_parts: '{n} ส่วน → ZIP',
        export_oversize: '⚠ {n} ชังก์: เกินขีดจำกัด Bloxd (ประมาณ {chunkLimit} ต่อไฟล์)',
        export_single_small: 'เมื่อ ≤{chunkLimit} ชังก์ ทั้งสองทางจะได้ไฟล์เดียว',
        export_ok: 'OK', export_cancel: 'ยกเลิก', export_go: 'ดาวน์โหลด', file: 'ไฟล์', units: 'ไฟล์',
        err_huge: 'ใหญ่เกิน: {n} ชังก์',
        unmapped: 'ชนิดบล็อกที่ไม่มีตัวเทียบใน Bloxd → Dirt', adjust: 'ปรับการจับคู่',
        map_title: 'การจับคู่บล็อก',
        map_note: 'บล็อก Minecraft เหล่านี้ไม่มีตัวเทียบใน Bloxd จึงถูกแทนด้วย Dirt เลือกบล็อก Bloxd สำหรับแต่ละอัน (จะจดจำไว้) แล้วแปลงใหม่',
        map_placeholder: 'ชื่อบล็อก Bloxd…', reset: 'รีเซ็ต', close: 'ปิด', save_reconvert: 'บันทึก & แปลงใหม่',
        no_unknown: 'ไม่มีบล็อกที่ไม่ถูกแมป — แปลงครบแล้ว ✔',
        err_read: 'อ่านไฟล์ไม่ได้', err_format: 'รูปแบบไม่รู้จัก (ต้องเป็น .schem, .schematic หรือ .litematic)',
        converted: 'แปลงแล้ว', nothing: 'ยังไม่โหลด',
        preview_too_big: 'ซ่อนพรีวิว (หน้าเยอะเกิน)',
        preview: 'แผนที่', preview_off: 'ซ่อนแผนที่',
        preview_hidden: 'ซ่อนตัวอย่าง 3D คลิก “แผนที่” เพื่อแสดง',
        preview_auto_hidden: '⚠ ซ่อนตัวอย่าง: {n} ชังก์ (เกิน 300) คลิก “แผนที่” เพื่อโหลด (อาจช้า)',
        attribution: 'ตรรกะการแปลงและตารางบล็อกจาก M2B (RealSlothuLT3) และ hansdiewurst/converter',
        guide: 'ชิ้นส่วนสเคมที่ Schem Converter แยกออก นำเข้าทั้งหมดใน Schem Placer จะรวมกลับอัตโนมัติด้วยออฟเซ็ต _x…_z… ในชื่อไฟล์',
        sg_title: 'Minecraft → Bloxd',
        sg_1: 'วางไฟล์ .schem (Sponge) / .schematic (MCEdit) / .litematic (Litematica)',
        sg_2: 'บล็อกที่ไม่มีตัวเทียบกลายเป็น Dirt — เปลี่ยนได้ที่การจับคู่บล็อก',
        sg_3: 'ดาวน์โหลด .bloxdschem หรือแยกสำหรับ Bloxd (ZIP เมื่อเกิน {chunkLimit} ชังก์) เลือกรูปแบบตอนส่งออก',
        sg_note: 'นี่ไม่ใช่เครื่องมือปั้นภูมิประเทศ ถ้าจะปั้น เปิด Terrain Editor แล้วนำเข้า .bloxdschem',
        sg_btn: 'เลือกไฟล์ Minecraft',
    },
};
function t(k) {
    const l = (typeof localStorage !== 'undefined' && localStorage.getItem(LANG_KEY)) || 'en';
    return BloxdChunkPolicy.limitText((T[l] || T.en)[k] || (T.en[k] || k));
}
function fmt(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, (_, n) => vars[n] !== undefined ? vars[n] : '{' + n + '}');
}

// ─── État ───
let RESULTS = [];        // [{ name, format, result, parts, error }]
let selected = -1;       // index du résultat affiché dans l'aperçu
let NAME_TO_ID = null, ID_TO_NAME = {};
let USER_MAP = {};
let mapsReady = false;

const $ = id => document.getElementById(id);
const panel = () => $('info-panel');

function loadUserMap() {
    try { USER_MAP = JSON.parse(localStorage.getItem(MC_MAP_KEY) || '{}') || {}; }
    catch (e) { USER_MAP = {}; }
}
function saveUserMap() {
    try { localStorage.setItem(MC_MAP_KEY, JSON.stringify(USER_MAP)); } catch (e) {}
}

// ─── Couleurs de blocs (aperçu 3D) ───
// Palette partagée avec le Schem Placer (block_colors.js) ; repli heuristique
// si le module n'a pas pu être chargé.
const _hasSharedColors = typeof BloxdBlockColors !== 'undefined';
function blockColorHex(id) {
    if (_hasSharedColors) return BloxdBlockColors.hex(id);
    // repli minimal (ne devrait pas arriver : block_colors.js est local)
    const name = (ID_TO_NAME[id] || '').toLowerCase();
    if (name.includes('grass') || name.includes('leaves')) return '#4ea64e';
    if (name.includes('dirt')) return '#6e4b2a';
    if (name.includes('stone')) return '#7d7d7d';
    if (name.includes('sand')) return '#e0d190';
    if (name.includes('glass')) return '#bcd8e8';
    if (name.includes('water')) return '#3d6edb';
    let h = id; h = ((h >>> 16) ^ h) * 0x45d9f3b; h = ((h >>> 16) ^ h) * 0x45d9f3b; h = (h >>> 16) ^ h;
    const v = 0x60 + (h & 0x3f);
    return '#' + [v, v, v].map(x => x.toString(16).padStart(2, '0')).join('');
}
function hexToRGB(hex) {
    return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

// ─── Aperçu 3D (Babylon) ───
let engine, scene, camera, previewMesh = null;
const FACES = [
    { d: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], n: [1, 0, 0] },
    { d: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], n: [-1, 0, 0] },
    { d: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], n: [0, 1, 0] },
    { d: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], n: [0, -1, 0] },
    { d: [0, 0, 1], c: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], n: [0, 0, 1] },
    { d: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], n: [0, 0, -1] },
];
const FACE_CAP = 1600000;
const PREVIEW_CHUNK_LIMIT = 300;
let buildJob = null;
let previewVisible = true, previewUserHidden = false, previewAutoHidden = false;
let currentPreviewResult = null;

function initPreview() {
    const canvas = $('converter-canvas');
    if (typeof BABYLON === 'undefined') return;
    engine = new BABYLON.Engine(canvas, true, { powerPreference: 'high-performance' }, true);
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
    scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.07, 0.08, 0.1, 1);
    camera = new BABYLON.ArcRotateCamera('cam', -Math.PI / 3, Math.PI / 3.2, 30, new BABYLON.Vector3(4, 2, 4), scene);
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 2; camera.upperRadiusLimit = 900;
    camera.wheelPrecision = 12; camera.panningSensibility = 40;
    const light = new BABYLON.HemisphericLight('l1', new BABYLON.Vector3(0.3, 1, 0.2), scene);
    light.intensity = 1.05;
    const l2 = new BABYLON.HemisphericLight('l2', new BABYLON.Vector3(-0.4, -0.5, -0.3), scene);
    l2.intensity = 0.35;
    engine.runRenderLoop(() => {
        if (!previewVisible) return;
        applyFlyKeys();
        if (buildJob) processBuildJob();
        scene.render();
    });
    window.addEventListener('resize', () => engine.resize());
}

function clearPreview() {
    if (previewMesh) { previewMesh.dispose(false, true); previewMesh = null; }
    buildJob = null;
    currentPreviewResult = null;
}

function countBloxdChunks(result) {
    return BloxdChunkPolicy.count(result.grid.chunks);
}

function applyPreviewChrome() {
    const canvas = $('converter-canvas');
    if (canvas) canvas.classList.toggle('preview-off', !previewVisible);
    const btn = $('btn-preview');
    if (btn) {
        btn.classList.toggle('off', !previewVisible);
        btn.setAttribute('aria-pressed', String(previewVisible));
    }
    const lbl = $('lbl-preview');
    if (lbl) lbl.textContent = previewVisible ? t('preview') : t('preview_off');
    const note = $('preview-note');
    if (!note) return;
    if (!previewVisible) {
        const n = currentPreviewResult ? countBloxdChunks(currentPreviewResult) : 0;
        note.textContent = previewAutoHidden ? fmt(t('preview_auto_hidden'), { n: n }) : t('preview_hidden');
        note.classList.remove('hidden');
    } else {
        note.classList.add('hidden');
    }
}

function startPreviewBuild(result) {
    const grid = result.grid;
    const isSolid = (x, y, z) => {
        if (x < 0 || y < 0 || z < 0 || x >= grid.width || y >= grid.height || z >= grid.length) return false;
        const cx = x >> 5, cy = y >> 5, cz = z >> 5;
        const a = grid.chunks[cx + ',' + cy + ',' + cz];
        if (!a) return false;
        return a[((x & 31) << 10) + ((y & 31) << 5) + (z & 31)] !== 0;
    };
    const keys = Object.keys(grid.chunks);
    buildJob = { grid, isSolid, keys, ki: 0, pos: [], nor: [], col: [], ids: [], idx: [], base: 0, faces: 0, tooBig: false, done: false };
    // cadre caméra
    const cxm = grid.width / 2, cym = grid.height / 2, czm = grid.length / 2;
    camera.target.set(cxm, cym, czm);
    camera.radius = Math.max(grid.width, grid.height, grid.length) * 1.35 + 4;
}

function setPreviewVisible(visible, userAction) {
    previewVisible = visible;
    if (userAction) previewUserHidden = !visible;
    applyPreviewChrome();
    if (visible && currentPreviewResult && !previewMesh && !buildJob && !previewAutoHidden) {
        startPreviewBuild(currentPreviewResult);
    }
}

function showPreview(result) {
    clearPreview();
    currentPreviewResult = result || null;
    previewAutoHidden = false;
    if (!scene || !result || result.error) {
        if (!previewUserHidden) previewVisible = true;
        applyPreviewChrome();
        return;
    }
    const nChunks = countBloxdChunks(result);
    if (nChunks > PREVIEW_CHUNK_LIMIT) {
        previewAutoHidden = true;
        previewVisible = false;
        applyPreviewChrome();
        return;
    }
    if (previewUserHidden) {
        previewVisible = false;
        applyPreviewChrome();
        return;
    }
    previewVisible = true;
    applyPreviewChrome();
    startPreviewBuild(result);
}

const COLOR_CACHE = {};
function colorFor(id) {
    let c = COLOR_CACHE[id];
    if (!c) {
        // IMPORTANT : couleurs de sommets Babylon = RGBA (4 composantes, alpha=1)
        const rgb = _hasSharedColors ? BloxdBlockColors.rgb(id) : hexToRGB(blockColorHex(id));
        c = [rgb[0], rgb[1], rgb[2], 1];
        COLOR_CACHE[id] = c;
    }
    return c;
}

function processBuildJob() {
    const j = buildJob;
    const t0 = performance.now();
    while (j.ki < j.keys.length && performance.now() - t0 < 12) {
        const key = j.keys[j.ki++];
        const p = key.split(','), cx = +p[0], cy = +p[1], cz = +p[2];
        const arr = j.grid.chunks[key];
        for (let lx = 0; lx < 32; lx++) for (let ly = 0; ly < 32; ly++) for (let lz = 0; lz < 32; lz++) {
            const id = arr[(lx << 10) + (ly << 5) + lz];
            if (id === 0) continue;
            const x = cx * 32 + lx, y = cy * 32 + ly, z = cz * 32 + lz;
            const col = colorFor(id);
            for (const f of FACES) {
                if (j.isSolid(x + f.d[0], y + f.d[1], z + f.d[2])) continue;
                if (j.faces >= FACE_CAP) { j.tooBig = true; j.done = true; finalizeMesh(j); return; }
                const P = j.pos, N = j.nor, C = j.col, I = j.idx, b = j.base;
                for (const corner of f.c) { P.push(x + corner[0], y + corner[1], z + corner[2]); N.push(f.n[0], f.n[1], f.n[2]); C.push(col[0], col[1], col[2], col[3]); j.ids.push(id); }
                I.push(b, b + 1, b + 2, b, b + 2, b + 3);
                j.base += 4; j.faces += 2;
            }
        }
    }
    if (j.ki >= j.keys.length) { j.done = true; finalizeMesh(j); }
}

function finalizeMesh(j) {
    buildJob = null;
    if (j.faces === 0) return;
    const mesh = new BABYLON.Mesh('preview', scene);
    const vd = new BABYLON.VertexData();
    vd.positions = j.pos; vd.normals = j.nor; vd.colors = j.col; vd.indices = j.idx;
    const textureNormals = j.nor.slice();
    BABYLON.VertexData.ComputeNormals(vd.positions, vd.indices, vd.normals);
    vd.applyToMesh(mesh);
    if(window.BloxdTextures)BloxdTextures.apply(mesh,{positions:vd.positions,normals:textureNormals,colors:vd.colors},j.ids);
    const mat = new BABYLON.StandardMaterial('m', scene);
    mat.specularColor = new BABYLON.Color3(0.04, 0.04, 0.04);
    mat.backFaceCulling = false;
    mat.useVertexColors = true;      // comme le Schem Splitter
    if(window.BloxdTextures)BloxdTextures.install(mat);
    mesh.material = mat;
    previewMesh = mesh;
    if (j.tooBig) consoleWarn(t('preview_too_big'));
}

// ─── Caméra : vol clavier (ZQSD/WASD selon le réglage partagé) ───
const keysDown = {};
function isTyping() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
}
window.addEventListener('keydown', e => {
    if (isTyping()) return;
    keysDown[e.key.toLowerCase()] = true;
    if (e.key === ' ') e.preventDefault();
});
window.addEventListener('keyup', e => { keysDown[e.key.toLowerCase()] = false; });
window.addEventListener('blur', () => { for (const k in keysDown) keysDown[k] = false; });

function applyFlyKeys() {
    if (!camera) return;
    const kb = (localStorage.getItem(KB_KEY) || 'azerty') === 'qwerty' ? 'qwerty' : 'azerty';
    const fwd = kb === 'qwerty' ? 'w' : 'z';
    const left = kb === 'qwerty' ? 'a' : 'q';
    const back = 's', right = 'd';
    const speed = (keysDown['shift'] ? 1.6 : 0.55) * Math.max(2, camera.radius * 0.12);
    let mx = 0, mz = 0;
    if (keysDown[fwd] || keysDown['arrowup']) mz += 1;
    if (keysDown[back] || keysDown['arrowdown']) mz -= 1;
    if (keysDown[left] || keysDown['arrowleft']) mx -= 1;
    if (keysDown[right] || keysDown['arrowright']) mx += 1;
    let my = 0;
    if (keysDown[' ']) my += 1;
    if (keysDown['control'] || keysDown['c']) my -= 1;
    if (!mx && !my && !mz) return;
    const dir = camera.getDirection(new BABYLON.Vector3(0, 0, 1));
    const dirXZ = new BABYLON.Vector3(dir.x, 0, dir.z).normalize();
    const rightXZ = new BABYLON.Vector3(dirXZ.z, 0, -dirXZ.x);
    camera.target.addInPlace(dirXZ.scale(mz * speed));
    camera.target.addInPlace(rightXZ.scale(-mx * speed));
    camera.target.y += my * speed;
}

// ─── Conversion ───
async function convertFile(file) {
    const base = file.name.replace(/\.[^.]+$/, '');
    try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const result = await BloxdSchemConverter.convertBytes(buf, base, { userMap: USER_MAP });
        // garde-fou taille (comme Schem Placer : > 100 000 chunks refusé)
        const nCX = Math.ceil(result.width / 32), nCY = Math.ceil(result.height / 32), nCZ = Math.ceil(result.length / 32);
        if (BloxdChunkPolicy.count(result.grid.chunks) > 100000) throw new Error(fmt(t('err_huge'), { n: BloxdChunkPolicy.count(result.grid.chunks) }));
        // enlève des "unknown" ceux qui ont un mapping utilisateur
        for (const k in result.unknown) if (USER_MAP[k]) delete result.unknown[k];
        RESULTS.push({ name: base, displayName: file.name, file, result });
        selected = RESULTS.length - 1;
        showPreview(result);
    } catch (e) {
        console.error(e);
        let msg = (e && e.message) || String(e);
        if (/Format non reconnu|not a valid|Pas un fichier NBT/i.test(msg)) msg = t('err_format');
        RESULTS.push({ name: base, displayName: file.name, error: true, message: msg });
    }
    renderPanel();
}

function reconvertAll() {
    const files = RESULTS.filter(r => !r.error).map(r => r.file);
    RESULTS = [];
    selected = -1;
    clearPreview();
    let chain = Promise.resolve();
    for (const f of files) chain = chain.then(() => convertFile(f));
}

// ─── Panneau d'infos ───
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function syncStartGuide() {
    const g = document.getElementById('start-guide');
    if (g) g.classList.toggle('hidden', RESULTS.length > 0);
}

function renderPanel() {
    const p = panel();
    syncStartGuide();
    if (!RESULTS.length) { p.innerHTML = ''; p.style.display = 'none'; $('btn-download').disabled = true; return; }
    let html = '';
    RESULTS.forEach((r, i) => {
        if (r.error) {
            html += `<div class="file-block"><div class="file-name">📁 ${esc(r.displayName || r.name)}</div>
                <div class="file-meta" style="color:var(--danger)">✗ ${esc(r.message)}</div></div>`;
            return;
        }
        const res = r.result;
        const nCX = Math.ceil(res.width / 32), nCY = Math.ceil(res.height / 32), nCZ = Math.ceil(res.length / 32);
        const nChunks = BloxdChunkPolicy.coveredCount({x:res.grid.width,y:res.grid.height,z:res.grid.length});
        const nUnknown = Object.keys(res.unknown).length;
        const active = i === selected ? ' style="outline:1px solid var(--accent)"' : '';
        let partsLine;
        if (nChunks <= BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) {
            partsLine = '📄 ' + t('single_file');

        } else {
            const nParts = BloxdSchemConverter.partitionGridChunks(res.grid.chunks, nCX, nCY, nCZ, BloxdChunkPolicy.MAX_CHUNKS_PER_FILE);
            partsLine = nParts && nParts.length > 1 ? '📦 <b>' + nParts.length + '</b> ' + t('export_parts') : '📄 ' + t('single_file');
        }
        html += `<div class="file-block" data-sel="${i}" style="cursor:pointer"${active}>
            <div class="file-name">📁 ${esc(r.displayName || r.name)}<span class="badge ok">${res.format}</span></div>
            <div class="file-meta"><b>${t('dims')}:</b> ${res.width} × ${res.height} × ${res.length} · 🧱 <b>${res.totalBlocks.toLocaleString()}</b> ${t('blocks')} · ${nChunks} ${t('chunks')}</div>
            <div class="file-meta">${partsLine}</div>`;
        if (nUnknown > 0) {
            html += `<div class="warn-line">⚠ <b>${nUnknown}</b> ${t('unmapped')} — <a data-adjust="1">${t('adjust')}</a></div>`;
        }
        html += `</div>`;
    });
    html += `<div class="attribution">${t('attribution')}<br>
        <a href="https://github.com/Quentin-X/M2B" target="_blank" rel="noopener">Quentin-X/M2B</a> ·
        <a href="https://github.com/hansdiewurst/converter" target="_blank" rel="noopener">hansdiewurst/converter</a></div>`;
    p.innerHTML = html;
    p.style.display = 'block';

    p.querySelectorAll('[data-sel]').forEach(el => {
        el.addEventListener('click', () => {
            const r = RESULTS[+el.dataset.sel];
            if (r && !r.error) { selected = +el.dataset.sel; showPreview(r.result); renderPanel(); }
        });
    });
    p.querySelectorAll('[data-adjust]').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); openMappingModal(); }));

    const hasOutput = RESULTS.some(r => !r.error);
    $('btn-download').disabled = !hasOutput;
    const dlCount = RESULTS.filter(r => !r.error).length;
    $('lbl-download').textContent = t('download') + (dlCount > 1 ? ' (ZIP)' : '');
}

function consoleWarn(msg) {
    // simple : dans le panneau s'il existe
    const p = panel();
    if (p) {
        const d = document.createElement('div');
        d.className = 'warn-line';
        d.textContent = '⚠ ' + msg;
        p.prepend(d);
        setTimeout(() => d.remove(), 6000);
    }
}

// ─── Téléchargement ───
function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function chunksOf(res) {
    return BloxdChunkPolicy.coveredCount({x:res.grid.width,y:res.grid.height,z:res.grid.length});
}

// Number of meaningful-record groups under the shared strict limit.
function splitCountOf(r) {
    const res = r.result;
    const nCX = Math.ceil(res.width / 32), nCY = Math.ceil(res.height / 32), nCZ = Math.ceil(res.length / 32);
    const rects = BloxdSchemConverter.partitionGridChunks(res.grid.chunks, nCX, nCY, nCZ, BloxdChunkPolicy.MAX_CHUNKS_PER_FILE);
    return rects.length;
}

function selectedExportMode() {
    const el = document.querySelector('input[name="export-mode"]:checked');
    return el ? el.value : 'split';
}

function openExportModal() {
    const ok = RESULTS.filter(r => !r.error);
    if (!ok.length) return;
    let totalChunks = 0, totalBlocks = 0, splitParts = 0;
    for (const r of ok) {
        const res = r.result;
        totalChunks += chunksOf(res);
        totalBlocks += res.totalBlocks || 0;
        splitParts += splitCountOf(r);
    }
    let summary = `<b>${ok.length}</b> ${ok.length > 1 ? t('units') : t('file')} · <b>${totalChunks}</b> ${t('chunks')} · 🧱 <b>${totalBlocks.toLocaleString()}</b> ${t('blocks')}`;
    if (totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) summary += `<div class="warn">${fmt(t('export_oversize'), { n: totalChunks })}</div>`;
    if (totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE) summary += `<div>${t('export_split')} : <b>${splitParts}</b> ${t('export_parts')}</div>`;
    $('export-summary').innerHTML = summary;
    $('lbl-export-note').textContent = totalChunks <= BloxdChunkPolicy.MAX_CHUNKS_PER_FILE ? t('export_single_small') : t('export_choose');

    const radios = document.querySelectorAll('input[name="export-mode"]');
    radios.forEach(r => { r.checked = false; });
    const splitRadio = document.querySelector('input[name="export-mode"][value="split"]');
    splitRadio.disabled = false;
    splitRadio.closest('.radio-label').classList.remove('disabled');
    splitRadio.checked = totalChunks > BloxdChunkPolicy.MAX_CHUNKS_PER_FILE;
    if (!splitRadio.checked) document.querySelector('input[name="export-mode"][value="single"]').checked = true;
    $('export-modal').classList.add('active');
}

function closeExportModal() {
    $('export-modal').classList.remove('active');
}

async function doExport(mode) {
    try { return await performExport(mode); }
    catch (error) { alert(error.message || String(error)); }
}
async function performExport(mode) {
    closeExportModal();
    const ok = RESULTS.filter(r => !r.error);
    if (!ok.length) return;
    const allParts = [];
    for (const r of ok) {
        const parts = BloxdSchemConverter.buildOutputs(r.result, { mode: mode });
        for (const p of parts) allParts.push(p);
    }
    if (!allParts.length) return;
    if (ok.length === 1 && allParts.length === 1) {
        downloadBlob(new Blob([allParts[0].bytes], { type: 'application/octet-stream' }), allParts[0].filename);
        return;
    }
    if (typeof JSZip === 'undefined') { alert('JSZip indisponible (CDN)'); return; }
    const zip = new JSZip();
    const lines = [t('guide'), ''];
    const used = {};
    for (const p of allParts) {
        let fn = p.filename;
        if (used[fn]) { const m = fn.match(/^(.*?)(\.bloxdschem)$/); fn = m[1] + '_' + (used[fn] + 1) + m[2]; }
        used[p.filename] = (used[p.filename] || 0) + 1;
        zip.file(fn, p.bytes);
        if (allParts.length > 1) lines.push('  • ' + fn + ' → offset (' + p.ox + ', ' + p.oy + ', ' + p.oz + ')');
    }
    if (allParts.length > 1) zip.file('GUIDE.txt', lines.join('\n'));
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    downloadBlob(blob, (ok.length === 1 ? ok[0].name : 'bloxd_schems') + '.zip');
}

// ─── Modale mappings ───
let datalistBuilt = false;
function buildDatalist() {
    if (datalistBuilt) return;
    const dl = document.createElement('datalist');
    dl.id = 'bloxd-names';
    const names = Object.keys(NAME_TO_ID).sort((a, b) => a.localeCompare(b));
    for (const n of names) {
        const o = document.createElement('option');
        o.value = n;
        dl.appendChild(o);
    }
    document.body.appendChild(dl);
    datalistBuilt = true;
}

function currentUnknown() {
    const merged = {};
    for (const r of RESULTS) {
        if (r.error) continue;
        for (const k in r.result.unknown) merged[k] = (merged[k] || 0) + r.result.unknown[k];
    }
    return merged;
}

function openMappingModal() {
    buildDatalist();
    const unknown = currentUnknown();
    const list = $('map-list');
    const entries = Object.entries(unknown).sort((a, b) => b[1] - a[1]);
    if (!entries.length) {
        list.innerHTML = '<div class="map-note" style="color:var(--accent-2)">' + t('no_unknown') + '</div>';
    } else {
        list.innerHTML = entries.map(([mc, n]) => `
            <div class="map-row">
                <span class="mc" title="${esc(mc)}">${esc(mc)}</span>
                <span class="cnt">×${n}</span>
                <span class="arrow">→</span>
                <input data-mc="${esc(mc)}" list="bloxd-names" value="${esc(USER_MAP[mc] || 'Dirt')}" placeholder="${t('map_placeholder')}">
            </div>`).join('');
    }
    $('lbl-map-note').textContent = t('map_note');
    $('mapping-modal').classList.add('active');
}

function saveMappings() {
    $('map-list').querySelectorAll('input[data-mc]').forEach(inp => {
        const mc = inp.dataset.mc, v = inp.value.trim();
        if (v && NAME_TO_ID[v] !== undefined) USER_MAP[mc] = v;
        else delete USER_MAP[mc];
    });
    saveUserMap();
    BloxdSchemConverter.setUserMap(USER_MAP);
    $('mapping-modal').classList.remove('active');
    reconvertAll();
}

// ─── Boot ───
function fillStartGuide() {
    const title = $('sg-title'), a = $('sg-1'), b = $('sg-2'), c = $('sg-3'), note = $('sg-note'), btn = $('sg-import');
    if (title) title.textContent = t('sg_title');
    if (a) a.textContent = t('sg_1');
    if (b) b.textContent = t('sg_2');
    if (c) c.textContent = t('sg_3');
    if (note) note.textContent = t('sg_note');
    if (btn) btn.textContent = t('sg_btn');
    const dl = $('btn-download');
    if (dl) dl.title = t('sg_3');
}

window.BloxdApplyPrefs = function () { fillStartGuide(); if (RESULTS.length) renderPanel(); };

async function boot() {
    // libellés i18n
    $('lbl-import').textContent = t('import');
    $('lbl-mappings').textContent = t('mappings');
    $('lbl-preview').textContent = t('preview');
    $('lbl-download').textContent = t('download');
    $('lbl-export-title').textContent = t('export_choose');
    $('lbl-export-single-title').textContent = t('export_single');
    $('lbl-export-single-note').textContent = t('export_single_note');
    $('lbl-export-split-title').textContent = t('export_split');
    $('lbl-export-split-note').textContent = t('export_split_note');
    $('lbl-export-cancel').textContent = t('export_cancel');
    $('lbl-export-go').textContent = t('export_go');
    $('drop-msg').textContent = '📥 ' + t('drop');
    $('lbl-map-title').textContent = t('map_title');
    $('lbl-map-reset').textContent = t('reset');
    $('lbl-map-close').textContent = t('close');
    $('lbl-map-save').textContent = t('save_reconvert');
    fillStartGuide();
    const sgBtn = $('sg-import');
    if (sgBtn) sgBtn.addEventListener('click', () => $('file-input').click());

    loadUserMap();

    // charge les tables (mappings M2B + blocs Bloxd)
    try {
        const [mapRes, ntiRes] = await Promise.all([
            fetch('schem_converter-map.json', { cache: 'force-cache' }),
            fetch('nameToId.json', { cache: 'force-cache' })
        ]);
        if (!mapRes.ok || !ntiRes.ok) throw new Error('HTTP');
        const map = await mapRes.json();
        NAME_TO_ID = await ntiRes.json();
        for (const k in NAME_TO_ID) if (ID_TO_NAME[NAME_TO_ID[k]] === undefined) ID_TO_NAME[NAME_TO_ID[k]] = k;
        // palette de couleurs partagée avec le Schem Placer (aperçu 3D identique)
        if (typeof BloxdBlockColors !== 'undefined') BloxdBlockColors.init(NAME_TO_ID);
        BloxdSchemConverter.init({ map, nameToId: NAME_TO_ID, userMap: USER_MAP });
        mapsReady = true;
    } catch (e) {
        console.error(e);
        panel().innerHTML = '<div class="warn-line" style="color:var(--danger)">⚠ schem_converter-map.json / nameToId.json introuvables — ' + esc(e.message) + '</div>';
        panel().style.display = 'block';
    }

    initPreview();

    // import : bouton
    $('btn-import').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', e => {
        for (const f of e.target.files) convertFile(f);
        e.target.value = '';
    });

    // import : glisser-déposer
    const overlay = $('drop-overlay');
    let dragCount = 0;
    window.addEventListener('dragenter', e => { e.preventDefault(); dragCount++; overlay.classList.add('active'); });
    window.addEventListener('dragleave', e => { e.preventDefault(); if (--dragCount <= 0) { dragCount = 0; overlay.classList.remove('active'); } });
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => {
        e.preventDefault(); dragCount = 0; overlay.classList.remove('active');
        if (!mapsReady) return;
        for (const f of e.dataTransfer.files) convertFile(f);
    });

    $('btn-preview').addEventListener('click', () => {
        if (!currentPreviewResult) return;
        if (previewAutoHidden && !previewVisible) previewAutoHidden = false;
        setPreviewVisible(!previewVisible, true);
    });
    $('btn-download').addEventListener('click', openExportModal);
    $('btn-export-cancel').addEventListener('click', closeExportModal);
    $('btn-export-go').addEventListener('click', () => doExport(selectedExportMode()));
    $('export-modal').addEventListener('click', e => { if (e.target === $('export-modal')) closeExportModal(); });
    $('mapping-modal').addEventListener('click', e => { if (e.target === $('mapping-modal')) $('mapping-modal').classList.remove('active'); });
    $('btn-map-close').addEventListener('click', () => $('mapping-modal').classList.remove('active'));
    $('btn-map-save').addEventListener('click', saveMappings);
    $('btn-map-reset').addEventListener('click', () => {
        USER_MAP = {}; saveUserMap(); BloxdSchemConverter.setUserMap({});
        $('mapping-modal').classList.remove('active');
        reconvertAll();
    });
    $('mapping-modal').addEventListener('click', e => { if (e.target === $('mapping-modal')) $('mapping-modal').classList.remove('active'); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            $('mapping-modal').classList.remove('active');
            closeExportModal();
        }
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
