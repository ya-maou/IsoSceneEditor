// 斜上俯視場景編輯器 — 主程式
import { TILE_W, cellCenter, worldToCell, mapBounds } from './iso.js';
import { db } from './db.js';
import {
  ACCEPT_TYPES, uid, loadImage, unloadImage, getImageURL, createAssetFromFile,
  installDemoAssets, blobToDataURL, dataURLToBlob,
} from './assets.js';
import { render, sortedDrawables, hitObject } from './render.js';
import { DialogBox, DEFAULT_LAYOUT } from './dialog.js';
import { buildDemoScene } from './demo.js';

const $ = sel => document.querySelector(sel);
const KIND_LABEL = { floor: '地板', wall: '牆面', object: '物件' };

const S = {
  project: null,
  assets: new Map(),
  camera: { zoom: 1, panX: 0, panY: 0 },
  mode: 'edit',
  tool: 'select',
  eraseLayer: 'all',
  activeAssetId: null,
  selectedId: null,
  hoverCell: null,
  hoverObjId: null,
  dropPreview: null,
  dragAssetId: null,
  filter: 'all',
  layoutEditing: false,
  clipboard: null,
  published: false, // 發布模式：從網站上的 scene.json 唯讀載入，不寫入瀏覽器
};

const canvas = $('#canvas');
const ctx = canvas.getContext('2d');
const stage = $('#stage');
const view = { w: 1, h: 1, dpr: 1 };
let dialog;

// ───────────────────────── 專案資料 ─────────────────────────
function emptyProject(cols = 10, rows = 10) {
  return {
    version: 1,
    map: { cols, rows, floor: new Array(cols * rows).fill(null), wall: new Array(cols * rows).fill(null) },
    objects: [],
    dialogLayout: { ...DEFAULT_LAYOUT },
    showGrid: true,
    camera: null,
  };
}

function normalizeProject(p) {
  const base = emptyProject();
  const proj = { ...base, ...p };
  const m = proj.map || base.map;
  m.cols = Math.max(1, Math.min(100, m.cols | 0 || 10));
  m.rows = Math.max(1, Math.min(100, m.rows | 0 || 10));
  const n = m.cols * m.rows;
  for (const k of ['floor', 'wall']) {
    const a = Array.isArray(m[k]) ? m[k].slice(0, n) : [];
    while (a.length < n) a.push(null);
    m[k] = a.map(id => (id && S.assets.has(id) ? id : null));
  }
  proj.map = m;
  proj.dialogLayout = { ...DEFAULT_LAYOUT, ...(p.dialogLayout || {}) };
  proj.objects = (p.objects || []).filter(o => S.assets.has(o.assetId)).map(o => normalizeObject(o));
  proj.showGrid = p.showGrid !== false;
  return proj;
}

function normalizeObject(o) {
  const a = S.assets.get(o.assetId) || {};
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  return {
    id: o.id || uid('o'),
    assetId: o.assetId,
    c: o.c | 0, r: o.r | 0,
    scale: num(o.scale, a.scale ?? 1),
    ax: num(o.ax, a.ax ?? 0.5), ay: num(o.ay, a.ay ?? 1),
    ox: num(o.ox, a.ox ?? 0), oy: num(o.oy, a.oy ?? 0),
    z: num(o.z, 0),
    flip: !!o.flip,
    name: o.name || '',
    dialog: { title: o.dialog?.title || '', body: o.dialog?.body || '' },
  };
}

function newObject(asset, c, r) {
  return normalizeObject({ id: uid('o'), assetId: asset.id, c, r });
}

const inMap = (c, r) => c >= 0 && r >= 0 && c < S.project.map.cols && r < S.project.map.rows;
const selectedObj = () => S.project.objects.find(o => o.id === S.selectedId) || null;
const hasDialog = o => !!((o.dialog?.title || '').trim() || (o.dialog?.body || '').trim());

// ───────────────────────── 儲存 ─────────────────────────
let saveTimer = null;
const saveStatus = $('#saveStatus');

function scheduleSave() {
  if (S.published) return;
  saveStatus.textContent = '尚未儲存…';
  saveStatus.classList.add('dirty');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}

async function saveNow() {
  clearTimeout(saveTimer);
  if (S.published) return;
  try {
    await db.set('project', JSON.parse(JSON.stringify({ ...S.project, camera: S.camera })));
    const t = new Date();
    saveStatus.textContent = `已儲存 ${t.toLocaleTimeString('zh-TW', { hour12: false })}`;
    saveStatus.classList.remove('dirty');
  } catch (err) {
    console.error(err);
    saveStatus.textContent = '儲存失敗';
    toast('儲存失敗：' + (err?.message || err));
  }
}

const assetSaveTimers = new Map();
function saveAsset(rec) {
  clearTimeout(assetSaveTimers.get(rec.id));
  assetSaveTimers.set(rec.id, setTimeout(() => db.putAsset(rec).catch(e => toast('素材儲存失敗：' + e.message)), 250));
}

window.addEventListener('beforeunload', () => { if (saveStatus.classList.contains('dirty')) saveNow(); });

// ───────────────────────── 復原／重做 ─────────────────────────
const undoStack = [], redoStack = [];
const snapshot = () => JSON.stringify({ map: S.project.map, objects: S.project.objects });

function pushUndo() {
  const s = snapshot();
  if (undoStack[undoStack.length - 1] === s) return;
  undoStack.push(s);
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}

function restore(s) {
  const d = JSON.parse(s);
  S.project.map = d.map;
  S.project.objects = d.objects;
  if (!selectedObj()) S.selectedId = null;
  afterChange(true);
}

function undo() {
  if (!undoStack.length) return;
  const cur = snapshot();
  let s = undoStack.pop();
  if (s === cur && undoStack.length) s = undoStack.pop();
  else if (s === cur) { updateUndoButtons(); return; }
  redoStack.push(cur);
  restore(s);
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
}

function updateUndoButtons() {
  $('#btnUndo').disabled = !undoStack.length;
  $('#btnRedo').disabled = !redoStack.length;
}

function afterChange(refreshInspector = false) {
  scheduleSave();
  requestRender();
  updateUndoButtons();
  if (refreshInspector) renderInspector();
}

// ───────────────────────── 畫面與相機 ─────────────────────────
let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (S.project) render(ctx, S, view);
  });
}

function resizeCanvas() {
  const w = stage.clientWidth, h = stage.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (view.w > 1 && view.h > 1) {
    S.camera.panX += (w - view.w) / 2;
    S.camera.panY += (h - view.h) / 2;
  }
  Object.assign(view, { w, h, dpr });
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  requestRender();
}

function fitView() {
  const { cols, rows } = S.project.map;
  const b = mapBounds(cols, rows);
  const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
  const zoom = Math.max(0.25, Math.min(3, Math.min((view.w - 60) / bw, (view.h - 60) / bh)));
  S.camera.zoom = zoom;
  S.camera.panX = view.w / 2 - (b.minX + b.maxX) / 2 * zoom;
  S.camera.panY = view.h / 2 - (b.minY + b.maxY) / 2 * zoom;
  updateZoomLabel();
  requestRender();
  scheduleSave();
}

function zoomAt(sx, sy, z) {
  const { zoom, panX, panY } = S.camera;
  const nz = Math.max(0.25, Math.min(5, z));
  const wx = (sx - panX) / zoom, wy = (sy - panY) / zoom;
  S.camera.zoom = nz;
  S.camera.panX = sx - wx * nz;
  S.camera.panY = sy - wy * nz;
  updateZoomLabel();
  requestRender();
  scheduleSave();
}

function updateZoomLabel() { $('#zoomLabel').textContent = Math.round(S.camera.zoom * 100) + '%'; }

function localPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
const toWorld = p => ({ x: (p.x - S.camera.panX) / S.camera.zoom, y: (p.y - S.camera.panY) / S.camera.zoom });
const cellAt = p => { const w = toWorld(p); return worldToCell(w.x, w.y); };

function topObjectAt(p, interactiveOnly = false) {
  const w = toWorld(p);
  const list = sortedDrawables(S);
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    if (d.type !== 'obj') continue;
    if (interactiveOnly && !hasDialog(d.o)) continue;
    if (hitObject(d.o, S.assets.get(d.o.assetId), w.x, w.y)) return d.o;
  }
  return null;
}

// ───────────────────────── 編輯操作 ─────────────────────────
function paintCell(c, r, asset) {
  if (!inMap(c, r)) return false;
  const m = S.project.map, i = r * m.cols + c;
  const layer = asset.kind === 'wall' ? m.wall : m.floor;
  if (layer[i] === asset.id) return false;
  layer[i] = asset.id;
  return true;
}

function eraseCell(c, r) {
  if (!inMap(c, r)) return false;
  const m = S.project.map, i = r * m.cols + c, L = S.eraseLayer;
  let changed = false;
  if ((L === 'all' || L === 'object')) {
    const before = S.project.objects.length;
    S.project.objects = S.project.objects.filter(o => !(o.c === c && o.r === r));
    if (S.project.objects.length !== before) { changed = true; if (!selectedObj()) S.selectedId = null; }
    if (L === 'object') return changed;
  }
  if ((L === 'all' || L === 'wall') && m.wall[i]) { m.wall[i] = null; changed = true; }
  if ((L === 'all' || L === 'floor') && m.floor[i]) { m.floor[i] = null; changed = true; }
  return changed;
}

function placeAsset(asset, c, r) {
  if (!inMap(c, r)) { toast('請放在地圖的格子內'); return; }
  pushUndo();
  if (asset.kind === 'object') {
    const o = newObject(asset, c, r);
    S.project.objects.push(o);
    S.selectedId = o.id;
    S.activeAssetId = asset.id;
    setTool('select');
    renderLibrary();
  } else {
    paintCell(c, r, asset);
  }
  afterChange(true);
}

function findFreeNear(c, r) {
  const occupied = new Set(S.project.objects.map(o => o.c + ',' + o.r));
  const offs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2]];
  for (const [dc, dr] of offs) {
    if (inMap(c + dc, r + dr) && !occupied.has(c + dc + ',' + (r + dr))) return { c: c + dc, r: r + dr };
  }
  return { c, r };
}

function duplicateSelected() {
  const o = selectedObj();
  if (!o) return;
  pushUndo();
  const pos = findFreeNear(o.c, o.r);
  const copy = { ...structuredClone(o), id: uid('o'), ...pos };
  S.project.objects.push(copy);
  S.selectedId = copy.id;
  afterChange(true);
  toast('已複製物件');
}

function deleteSelected() {
  const o = selectedObj();
  if (!o) return;
  pushUndo();
  S.project.objects = S.project.objects.filter(x => x.id !== o.id);
  S.selectedId = null;
  afterChange(true);
}

function pasteClipboard() {
  if (!S.clipboard || !S.assets.has(S.clipboard.assetId)) return;
  pushUndo();
  const hc = S.hoverCell;
  const pos = hc && inMap(hc.c, hc.r) ? hc : findFreeNear(S.clipboard.c, S.clipboard.r);
  const copy = { ...structuredClone(S.clipboard), id: uid('o'), c: pos.c, r: pos.r };
  S.project.objects.push(copy);
  S.selectedId = copy.id;
  afterChange(true);
}

function moveSelected(dc, dr) {
  const o = selectedObj();
  if (!o || !inMap(o.c + dc, o.r + dr)) return;
  pushUndo();
  o.c += dc; o.r += dr;
  afterChange(true);
}

function resizeMap(cols, rows) {
  cols = Math.max(1, Math.min(100, cols | 0));
  rows = Math.max(1, Math.min(100, rows | 0));
  const m = S.project.map;
  if (cols === m.cols && rows === m.rows) return;
  const outside = S.project.objects.filter(o => o.c >= cols || o.r >= rows);
  if (outside.length && !confirm(`縮小地圖會移除 ${outside.length} 個位於範圍外的物件，確定嗎？`)) {
    syncMapInputs();
    return;
  }
  pushUndo();
  const remap = arr => {
    const out = new Array(cols * rows).fill(null);
    for (let r = 0; r < Math.min(rows, m.rows); r++) for (let c = 0; c < Math.min(cols, m.cols); c++) out[r * cols + c] = arr[r * m.cols + c];
    return out;
  };
  S.project.map = { cols, rows, floor: remap(m.floor), wall: remap(m.wall) };
  S.project.objects = S.project.objects.filter(o => o.c < cols && o.r < rows);
  if (!selectedObj()) S.selectedId = null;
  afterChange(true);
  syncMapInputs();
  toast(`地圖已調整為 ${cols} × ${rows}`);
}

function syncMapInputs() {
  $('#mapCols').value = S.project.map.cols;
  $('#mapRows').value = S.project.map.rows;
}

async function deleteAsset(id) {
  const a = S.assets.get(id);
  if (!a) return;
  const m = S.project.map;
  const uses = m.floor.filter(x => x === id).length + m.wall.filter(x => x === id).length + S.project.objects.filter(o => o.assetId === id).length;
  if (!confirm(uses ? `「${a.name}」正被使用 ${uses} 次，刪除後地圖上的相關內容也會移除（無法復原）。確定刪除？` : `確定刪除素材「${a.name}」？`)) return;
  m.floor = m.floor.map(x => (x === id ? null : x));
  m.wall = m.wall.map(x => (x === id ? null : x));
  S.project.objects = S.project.objects.filter(o => o.assetId !== id);
  if (!selectedObj()) S.selectedId = null;
  S.assets.delete(id);
  unloadImage(id);
  await db.deleteAsset(id);
  if (S.activeAssetId === id) S.activeAssetId = null;
  undoStack.length = 0; redoStack.length = 0;
  renderLibrary();
  afterChange(true);
}

// ───────────────────────── 上傳 ─────────────────────────
async function uploadFiles(fileList) {
  const files = [...fileList];
  const ok = [], errs = [];
  for (const f of files) {
    if (!ACCEPT_TYPES.includes(f.type)) { errs.push(`${f.name}（格式不支援）`); continue; }
    try {
      const rec = await createAssetFromFile(f);
      S.assets.set(rec.id, rec);
      ok.push(rec);
    } catch (e) {
      errs.push(e.message);
    }
  }
  if (ok.length) {
    S.activeAssetId = ok[0].id;
    S.selectedId = null;
    if (S.filter !== 'all' && !ok.some(a => a.kind === S.filter)) setFilter('all');
    renderLibrary();
    renderInspector();
  }
  toast([ok.length ? `已上傳 ${ok.length} 張圖片` : '', errs.length ? `無法上傳：${errs.join('、')}` : ''].filter(Boolean).join('；'));
  return ok;
}

// ───────────────────────── 匯出／匯入 ─────────────────────────
async function exportProject({ publish = false } = {}) {
  await saveNow();
  const assets = [];
  for (const a of S.assets.values()) {
    const { blob, ...meta } = a;
    assets.push({ ...meta, data: await blobToDataURL(blob) });
  }
  const data = {
    app: 'iso-scene-editor', version: 1, exportedAt: new Date().toISOString(),
    project: { ...S.project, camera: S.camera }, assets,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = publish ? 'scene.json'
    : `場景備份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  const mb = (blob.size / 1048576).toFixed(1);
  toast(publish
    ? `已匯出 scene.json（${mb} MB）。把它放到網站資料夾（與 index.html 同一層）再部署即可發布`
    : `已匯出 ${name}（含 ${assets.length} 張圖片）`);
}

function isBackup(data) {
  return data?.app === 'iso-scene-editor' && data.project && Array.isArray(data.assets);
}

// 備份檔中的圖片（data URL）→ 素材紀錄
async function backupToRecords(data) {
  const recs = [];
  for (const a of data.assets) {
    const { data: url, ...meta } = a;
    const blob = await dataURLToBlob(url);
    recs.push({ ...meta, blob, type: meta.type || blob.type });
  }
  return recs;
}

// 網站上若有 scene.json，就是已發布的場景
async function fetchPublished() {
  try {
    const res = await fetch('scene.json', { cache: 'no-cache' });
    if (res.status !== 200) return null;
    const data = await res.json();
    return isBackup(data) ? data : null;
  } catch {
    return null;
  }
}

// 以唯讀展示模式開啟已發布的場景（只放在記憶體，不動訪客的瀏覽器儲存空間）
async function startPublished(data) {
  S.published = true;
  document.body.classList.add('kiosk', 'published');
  for (const rec of await backupToRecords(data)) {
    try { await loadImage(rec); S.assets.set(rec.id, rec); } catch { /* 略過壞圖 */ }
  }
  S.project = normalizeProject(data.project);
  setMode('preview');
  fitView();
}

async function importProject(file, { skipConfirm = false } = {}) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('無法讀取備份檔：不是有效的 JSON'); return; }
  if (!isBackup(data)) { toast('這不是本編輯器的備份檔'); return; }
  if (!skipConfirm && !confirm('匯入會取代目前的專案與素材庫，確定嗎？（建議先匯出目前的備份）')) return;
  try {
    const recs = await backupToRecords(data);
    for (const id of S.assets.keys()) unloadImage(id);
    S.assets.clear();
    await db.clearAssets();
    for (const rec of recs) {
      await db.putAsset(rec);
      try { await loadImage(rec); S.assets.set(rec.id, rec); } catch { /* 略過壞圖 */ }
    }
    S.project = normalizeProject(data.project);
    S.selectedId = null; S.activeAssetId = null;
    undoStack.length = 0; redoStack.length = 0;
    if (data.project.camera) S.camera = { ...data.project.camera }; else fitView();
    updateZoomLabel();
    await saveNow();
    syncMapInputs();
    $('#gridToggle').checked = S.project.showGrid;
    renderLibrary(); renderInspector(); updateUndoButtons(); dialog.applyLayout(); requestRender();
    toast(`已匯入備份（${S.assets.size} 張圖片、${S.project.objects.length} 個物件）`);
  } catch (e) {
    console.error(e);
    toast('匯入失敗：' + e.message);
  }
}

async function loadDemo() {
  const ids = await installDemoAssets(S.assets);
  const scene = buildDemoScene(ids);
  S.project = normalizeProject({ ...emptyProject(), ...scene, dialogLayout: S.project?.dialogLayout });
}

// ───────────────────────── 模式與工具 ─────────────────────────
function setMode(mode) {
  if (S.layoutEditing) toggleLayoutEditing(false);
  S.mode = mode;
  document.body.classList.toggle('preview', mode === 'preview');
  $('#modeEdit').classList.toggle('active', mode === 'edit');
  $('#modePreview').classList.toggle('active', mode === 'preview');
  dialog.close();
  S.hoverObjId = null;
  S.dropPreview = null;
  const hash = mode === 'preview' ? (document.body.classList.contains('kiosk') ? '#play' : '#preview') : '';
  history.replaceState(null, '', location.pathname + location.search + hash);
  updateCursor();
  requestRender();
}

function setTool(tool) {
  S.tool = tool;
  document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  $('#eraseLayer').hidden = tool !== 'erase';
  updateBrushInfo();
  updateCursor();
  requestRender();
}

function updateBrushInfo() {
  const a = S.assets.get(S.activeAssetId);
  const el = $('#brushInfo');
  if (S.tool === 'paint') el.textContent = a && a.kind !== 'object' ? `筆刷：${a.name}（${KIND_LABEL[a.kind]}）` : '請在素材庫點選地板或牆面素材';
  else el.textContent = '';
  const hints = {
    select: '點選物件後可在右側設定；拖曳移動，Alt+拖曳複製；從素材庫拖曳物件到地圖放置',
    paint: '點擊或拖曳以繪製格子',
    erase: '點擊或拖曳以擦除格子內容',
    pan: '拖曳以平移畫面，滾輪縮放',
  };
  $('#hintInfo').textContent = hints[S.tool];
}

let spaceDown = false;
function updateCursor(p) {
  let cur = 'default';
  if (S.mode === 'preview') {
    cur = S.hoverObjId ? 'pointer' : 'grab';
  } else if (S.tool === 'pan' || spaceDown) cur = 'grab';
  else if (S.tool === 'paint' || S.tool === 'erase') cur = 'crosshair';
  else if (p && topObjectAt(p)) cur = 'move';
  if (drag?.type === 'pan') cur = 'grabbing';
  canvas.style.cursor = cur;
}

function setActiveAsset(id) {
  S.activeAssetId = id;
  S.selectedId = null;
  const a = S.assets.get(id);
  if (a && a.kind !== 'object' && S.tool !== 'erase') setTool('paint');
  else if (a && a.kind === 'object' && S.tool === 'paint') setTool('select');
  renderLibrary();
  renderInspector();
  updateBrushInfo();
  requestRender();
}

function setFilter(f) {
  S.filter = f;
  document.querySelectorAll('#filters button').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
  renderLibrary();
}

function toggleLayoutEditing(on = !S.layoutEditing) {
  if (S.mode !== 'edit' && on) return;
  S.layoutEditing = on;
  $('#btnLayout').classList.toggle('active', on);
  const o = selectedObj();
  dialog.setLayoutEditing(on, o && hasDialog(o) ? o.dialog : null);
  renderInspector();
}

// ───────────────────────── 滑鼠互動 ─────────────────────────
let drag = null;

canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  const p = localPos(e);
  canvas.setPointerCapture(e.pointerId);
  if (S.mode === 'edit' && dialog.isOpen && !S.layoutEditing) dialog.close();

  const wantPan = e.button === 1 || e.button === 2 || spaceDown || (S.mode === 'edit' && S.tool === 'pan');
  if (S.mode === 'preview') {
    if (e.button !== 0 && !wantPan) return;
    drag = { type: 'maybeClick', sx: p.x, sy: p.y, panX: S.camera.panX, panY: S.camera.panY, isButton0: e.button === 0 };
    return;
  }
  if (wantPan) {
    drag = { type: 'pan', sx: p.x, sy: p.y, panX: S.camera.panX, panY: S.camera.panY };
    updateCursor();
    return;
  }
  if (e.button !== 0) return;
  const cell = cellAt(p);

  if (S.tool === 'select') {
    const o = topObjectAt(p);
    if (o) {
      if (S.selectedId !== o.id) { S.selectedId = o.id; renderInspector(); }
      drag = { type: 'move', obj: o, offC: o.c - cell.c, offR: o.r - cell.r, moved: false, alt: e.altKey };
    } else if (S.selectedId) {
      S.selectedId = null;
      renderInspector();
    }
    requestRender();
  } else if (S.tool === 'paint') {
    const a = S.assets.get(S.activeAssetId);
    if (!a || a.kind === 'object') { toast('請先在素材庫點選「地板」或「牆面」素材'); return; }
    pushUndo();
    if (paintCell(cell.c, cell.r, a)) afterChange();
    drag = { type: 'paint', asset: a };
  } else if (S.tool === 'erase') {
    pushUndo();
    if (eraseCell(cell.c, cell.r)) afterChange(true);
    drag = { type: 'erase' };
  }
});

canvas.addEventListener('pointermove', e => {
  const p = localPos(e);
  const cell = cellAt(p);
  const prev = S.hoverCell;
  S.hoverCell = cell;
  $('#cellInfo').textContent = inMap(cell.c, cell.r) ? `格子：(${cell.c}, ${cell.r})` : '格子：—';

  if (drag?.type === 'maybeClick') {
    if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 5) drag.type = 'pan';
  }
  if (drag?.type === 'pan') {
    S.camera.panX = drag.panX + (p.x - drag.sx);
    S.camera.panY = drag.panY + (p.y - drag.sy);
    updateCursor();
    requestRender();
    return;
  }
  if (drag?.type === 'move') {
    const o = drag.obj;
    const nc = Math.max(0, Math.min(S.project.map.cols - 1, cell.c + drag.offC));
    const nr = Math.max(0, Math.min(S.project.map.rows - 1, cell.r + drag.offR));
    if (nc !== o.c || nr !== o.r) {
      if (!drag.moved) {
        pushUndo();
        if (drag.alt) S.project.objects.push({ ...structuredClone(o), id: uid('o') });
        drag.moved = true;
      }
      o.c = nc; o.r = nr;
      requestRender();
    }
    return;
  }
  if (drag?.type === 'paint') {
    if (paintCell(cell.c, cell.r, drag.asset)) afterChange();
  } else if (drag?.type === 'erase') {
    if (eraseCell(cell.c, cell.r)) afterChange(true);
  }

  if (S.mode === 'preview') {
    const o = topObjectAt(p, true);
    const id = o ? o.id : null;
    if (id !== S.hoverObjId) { S.hoverObjId = id; requestRender(); }
  } else if (!prev || prev.c !== cell.c || prev.r !== cell.r) {
    requestRender();
  }
  updateCursor(p);
});

function endDrag(e) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.type === 'maybeClick' && d.isButton0) {
    const p = localPos(e);
    const o = topObjectAt(p, true);
    if (o) dialog.open(o.dialog.title, o.dialog.body);
    else if (dialog.isOpen && S.project.dialogLayout.closeOnOutside) dialog.close();
  } else if (d.type === 'pan') {
    scheduleSave();
  } else if (d.type === 'move' && d.moved) {
    afterChange(true);
  }
  updateCursor(localPos(e));
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => {
  if (drag) return;
  S.hoverCell = null;
  S.hoverObjId = null;
  $('#cellInfo').textContent = '格子：—';
  requestRender();
});

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const p = localPos(e);
  const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
  zoomAt(p.x, p.y, S.camera.zoom * Math.exp(-dy * 0.0015));
}, { passive: false });

// 從素材庫拖進地圖（HTML5 拖放）＋ 直接拖入圖片檔
const isFileDrag = e => [...(e.dataTransfer?.types || [])].includes('Files');

canvas.addEventListener('dragover', e => {
  if (S.mode !== 'edit') return;
  if (!S.dragAssetId && !isFileDrag(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  const cell = cellAt(localPos(e));
  const dp = S.dropPreview;
  if (!dp || dp.c !== cell.c || dp.r !== cell.r || dp.assetId !== S.dragAssetId) {
    S.dropPreview = { assetId: S.dragAssetId, c: cell.c, r: cell.r };
    $('#cellInfo').textContent = inMap(cell.c, cell.r) ? `放置到：(${cell.c}, ${cell.r})` : '放置到：地圖外';
    requestRender();
  }
});
canvas.addEventListener('dragleave', () => { S.dropPreview = null; requestRender(); });
canvas.addEventListener('drop', async e => {
  if (S.mode !== 'edit') return;
  e.preventDefault();
  const cell = cellAt(localPos(e));
  S.dropPreview = null;
  if (e.dataTransfer.files?.length) {
    const recs = await uploadFiles(e.dataTransfer.files);
    const first = recs[0];
    if (first) placeAsset(first, cell.c, cell.r);
    return;
  }
  const id = e.dataTransfer.getData('text/x-iso-asset') || S.dragAssetId;
  S.dragAssetId = null;
  const a = S.assets.get(id);
  if (a) placeAsset(a, cell.c, cell.r);
  requestRender();
});

// ───────────────────────── 鍵盤 ─────────────────────────
window.addEventListener('keydown', e => {
  const t = e.target;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable;
  if (e.key === 'Escape') {
    if (!$('#helpModal').hidden) { $('#helpModal').hidden = true; return; }
    if (typing) { t.blur(); return; }
    if (S.layoutEditing) { toggleLayoutEditing(false); return; }
    if (dialog.isOpen && (S.mode === 'edit' || S.project.dialogLayout.closeOnEsc)) { dialog.close(); return; }
    if (S.selectedId) { S.selectedId = null; renderInspector(); requestRender(); }
    return;
  }
  if (typing) return;
  if (e.key === ' ') { spaceDown = true; updateCursor(); e.preventDefault(); return; }
  if (S.mode !== 'edit') return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (mod && k === 'c') { const o = selectedObj(); if (o) { S.clipboard = structuredClone(o); toast('已複製，按 Ctrl+V 貼上到游標所在格子'); } return; }
  if (mod && k === 'v') { e.preventDefault(); pasteClipboard(); return; }
  if (mod) return;
  if (k === 'v') setTool('select');
  else if (k === 'b') setTool('paint');
  else if (k === 'e') setTool('erase');
  else if (k === 'h') setTool('pan');
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelected(-1, 0); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); moveSelected(1, 0); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelected(0, -1); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); moveSelected(0, 1); }
});
window.addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; updateCursor(); } });

// ───────────────────────── 素材庫 UI ─────────────────────────
function renderLibrary() {
  const grid = $('#assetGrid');
  grid.textContent = '';
  const list = [...S.assets.values()]
    .filter(a => S.filter === 'all' || a.kind === S.filter)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!list.length) {
    grid.innerHTML = '<div class="empty-lib">還沒有素材，請上傳圖片</div>';
    return;
  }
  for (const a of list) {
    const card = document.createElement('div');
    card.className = 'asset-card' + (a.id === S.activeAssetId ? ' active' : '');
    card.draggable = true;
    card.dataset.id = a.id;
    card.title = `${a.name}（${KIND_LABEL[a.kind]}）\n${a.kind === 'object' ? '拖曳到地圖上放置' : '點選後在地圖上繪製，或拖曳到格子'}`;
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const img = document.createElement('img');
    img.src = getImageURL(a.id);
    img.alt = a.name;
    img.draggable = false;
    thumb.appendChild(img);
    const kind = document.createElement('span');
    kind.className = 'kind kind-' + a.kind;
    kind.textContent = KIND_LABEL[a.kind];
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = a.name;
    card.append(thumb, kind, name);
    card.addEventListener('click', () => setActiveAsset(a.id));
    card.addEventListener('dragstart', e => {
      S.dragAssetId = a.id;
      e.dataTransfer.setData('text/x-iso-asset', a.id);
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setDragImage(img, img.width / 2, img.height / 2);
    });
    card.addEventListener('dragend', () => { S.dragAssetId = null; S.dropPreview = null; requestRender(); });
    grid.appendChild(card);
  }
}

const library = $('#library');
library.addEventListener('dragover', e => { if (isFileDrag(e)) { e.preventDefault(); library.classList.add('dragover'); } });
library.addEventListener('dragleave', e => { if (!library.contains(e.relatedTarget)) library.classList.remove('dragover'); });
library.addEventListener('drop', e => {
  library.classList.remove('dragover');
  if (!isFileDrag(e)) return;
  e.preventDefault();
  uploadFiles(e.dataTransfer.files);
});

// ───────────────────────── 右側面板 ─────────────────────────
const getPath = (o, k) => k.split('.').reduce((v, p) => v?.[p], o);
const setPath = (o, k, v) => { const ps = k.split('.'); const last = ps.pop(); ps.reduce((x, p) => x[p], o)[last] = v; };

function bindFields(root, target, onChange) {
  root.querySelectorAll('[data-k]').forEach(el => {
    const k = el.dataset.k;
    const val = getPath(target, k);
    if (el.type === 'checkbox') el.checked = !!val;
    else el.value = val ?? '';
    const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number' || el.type === 'range') {
        v = parseFloat(el.value);
        if (!isFinite(v)) return;
        if (el.dataset.int !== undefined) v = Math.round(v);
      } else v = el.value;
      setPath(target, k, v);
      root.querySelectorAll(`[data-k="${k}"]`).forEach(o => { if (o !== el && o.type !== 'checkbox') o.value = v; });
      onChange(k, v, el);
    });
  });
}

const rangeField = (label, k, min, max, step, extra = '') => `
  <label class="field"><span>${label}</span>
    <div class="range-row"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" ${extra}><input type="number" data-k="${k}" min="${min}" max="${max}" step="${step}" ${extra}></div>
  </label>`;

const anchorFields = `
  ${rangeField('大小（縮放倍率）', 'scale', 0.02, 3, 0.01)}
  ${rangeField('對齊點 X（0 左 ~ 1 右）', 'ax', 0, 1, 0.01)}
  ${rangeField('對齊點 Y（0 上 ~ 1 底）', 'ay', 0, 1, 0.01)}
  ${rangeField('偏移 X（像素）', 'ox', -64, 64, 1)}
  ${rangeField('偏移 Y（像素）', 'oy', -64, 64, 1)}`;

function renderInspector() {
  const el = $('#inspector');
  el.textContent = '';
  el.onfocusin = null;
  if (S.layoutEditing) return renderLayoutPanel(el);
  const o = selectedObj();
  if (o) return renderObjectPanel(el, o);
  const a = S.assets.get(S.activeAssetId);
  if (a) return renderAssetPanel(el, a);
  renderScenePanel(el);
}

function renderObjectPanel(el, o) {
  const a = S.assets.get(o.assetId);
  el.innerHTML = `
    <h2>物件設定</h2>
    <div class="insp-thumb"><img alt=""></div>
    <label class="field"><span>名稱（僅供編輯辨識）</span><input type="text" data-k="name" placeholder=""></label>
    <h3>點擊時顯示的對話</h3>
    <label class="field"><span>標題</span><input type="text" id="dlgTitle" data-k="dialog.title" placeholder="例如：我的作品"></label>
    <label class="field"><span>內文（可換行，網址會自動變成連結）</span><textarea id="dlgBody" data-k="dialog.body" rows="7" placeholder="例如：點擊這裡介紹你的作品…"></textarea></label>
    <div class="btn-row"><button id="btnPreviewDlg">👁 預覽對話框</button><button id="btnLayout2">💬 調整版面</button></div>
    <p class="muted" id="dlgState"></p>
    <h3>位置</h3>
    <div class="row">
      <label class="field"><span>格子 c（欄）</span><input type="number" data-k="c" data-int min="0" max="${S.project.map.cols - 1}"></label>
      <label class="field"><span>格子 r（列）</span><input type="number" data-k="r" data-int min="0" max="${S.project.map.rows - 1}"></label>
    </div>
    <h3>外觀與對齊</h3>
    ${anchorFields}
    ${rangeField('前後順序（同一深度時，數字大者在前）', 'z', -10, 10, 1, 'data-int')}
    <label class="chk-field"><input type="checkbox" data-k="flip"> 左右翻轉</label>
    <div class="btn-row">
      <button id="btnResetDefaults" title="套用素材的預設大小與對齊">重設為素材預設</button>
      <button id="btnSaveDefaults" title="之後放置的同素材物件會使用這組設定">存成素材預設</button>
    </div>
    <h3>操作</h3>
    <div class="btn-row">
      <button id="btnDup">⧉ 複製 <kbd>Ctrl+D</kbd></button>
      <button id="btnDel" class="danger">🗑 刪除 <kbd>Del</kbd></button>
    </div>
    <p class="muted">素材：${escapeHtml(a?.name || '')}<br>提示：拖曳物件可移動，按住 Alt 拖曳會複製一份。</p>`;
  el.querySelector('.insp-thumb img').src = getImageURL(o.assetId);
  el.querySelector('[data-k=name]').placeholder = a?.name || '';
  const updateState = () => {
    el.querySelector('#dlgState').textContent = hasDialog(o) ? '✔ 預覽模式中點擊此物件會顯示對話框。' : '尚未設定對話，預覽模式中點擊不會有反應。';
  };
  updateState();
  el.onfocusin = () => pushUndo();
  bindFields(el, o, k => {
    if (k === 'c') o.c = Math.max(0, Math.min(S.project.map.cols - 1, o.c));
    if (k === 'r') o.r = Math.max(0, Math.min(S.project.map.rows - 1, o.r));
    if (k.startsWith('dialog')) updateState();
    afterChange();
  });
  el.querySelector('#btnPreviewDlg').onclick = () => {
    if (S.layoutEditing) toggleLayoutEditing(false);
    dialog.open(o.dialog.title || '（未設定標題）', o.dialog.body || '（未設定內文）');
  };
  el.querySelector('#btnLayout2').onclick = () => toggleLayoutEditing(true);
  el.querySelector('#btnDup').onclick = duplicateSelected;
  el.querySelector('#btnDel').onclick = deleteSelected;
  el.querySelector('#btnResetDefaults').onclick = () => {
    pushUndo();
    Object.assign(o, { scale: a.scale, ax: a.ax, ay: a.ay, ox: a.ox, oy: a.oy });
    afterChange(true);
  };
  el.querySelector('#btnSaveDefaults').onclick = () => {
    Object.assign(a, { scale: o.scale, ax: o.ax, ay: o.ay, ox: o.ox, oy: o.oy });
    saveAsset(a);
    toast(`已更新「${a.name}」的預設值`);
  };
}

function renderAssetPanel(el, a) {
  const kindHelp = {
    floor: '地板：以格子中心對齊，寬度符合一格。點選後用「繪製」工具在地圖上點擊或拖曳。',
    wall: '牆面：圖片底部中央對齊格子的前角，寬度符合一格，會和物件一起依前後排序。',
    object: '物件：把這張素材拖曳到地圖上放置。預設以圖片底部中央對齊格子中心，可微調。',
  };
  el.innerHTML = `
    <h2>素材設定</h2>
    <div class="insp-thumb"><img alt=""></div>
    <label class="field"><span>名稱</span><input type="text" data-k="name"></label>
    <label class="field"><span>類型</span>
      <select data-k="kind"><option value="floor">地板</option><option value="wall">牆面</option><option value="object">物件（可點擊、可設定對話）</option></select>
    </label>
    <p class="muted">${kindHelp[a.kind]}</p>
    <p class="muted">原始尺寸：${a.w} × ${a.h} px　格式：${escapeHtml((a.type || '').replace('image/', '').toUpperCase())}</p>
    ${a.kind === 'floor' ? '<label class="chk-field"><input type="checkbox" data-k="isoProject"> 把方形貼圖投影成菱形（選用，預設不變形）</label>' : ''}
    ${a.kind === 'object' ? `<h3>新放置物件的預設值</h3>${anchorFields}` : ''}
    <div class="btn-row"><button id="btnDelAsset" class="danger">🗑 刪除素材</button></div>`;
  el.querySelector('.insp-thumb img').src = getImageURL(a.id);
  bindFields(el, a, k => {
    saveAsset(a);
    if (k === 'kind') {
      if (a.kind === 'object') {
        // 原本畫在格子上的改為物件時，從地板／牆面移除
        const m = S.project.map;
        m.floor = m.floor.map(x => (x === a.id ? null : x));
        m.wall = m.wall.map(x => (x === a.id ? null : x));
      } else {
        S.project.objects = S.project.objects.filter(o => o.assetId !== a.id);
      }
      setActiveAsset(a.id);
      afterChange();
      return;
    }
    if (k === 'name') { renderLibrary(); updateBrushInfo(); }
    requestRender();
  });
  el.querySelector('#btnDelAsset').onclick = () => deleteAsset(a.id);
}

function renderLayoutPanel(el) {
  const L = S.project.dialogLayout;
  el.innerHTML = `
    <h2>對話框版面</h2>
    <p class="muted">直接在畫面上<b>拖曳對話框</b>移動位置，<b>拖曳右下角藍色三角</b>調整大小。所有物件共用這個版面。</p>
    ${rangeField('寬度（px）', 'w', 220, 1400, 1, 'data-int')}
    ${rangeField('高度（px）', 'h', 110, 900, 1, 'data-int')}
    ${rangeField('水平位置（0 左 ~ 1 右）', 'x', 0, 1, 0.01)}
    ${rangeField('垂直位置（0 上 ~ 1 下）', 'y', 0, 1, 0.01)}
    <label class="field"><span>外觀</span>
      <select data-k="theme"><option value="dark">深色 RPG</option><option value="light">淺色</option><option value="parchment">羊皮紙</option></select>
    </label>
    <h3>關閉按鈕</h3>
    <label class="chk-field"><input type="checkbox" data-k="closeShow"> 顯示關閉按鈕</label>
    <label class="field"><span>按鈕文字</span><input type="text" data-k="closeText" maxlength="12"></label>
    <label class="field"><span>按鈕位置</span>
      <select data-k="closePos"><option value="top-right">右上角</option><option value="bottom-right">右下角</option></select>
    </label>
    <label class="chk-field"><input type="checkbox" data-k="closeOnOutside"> 點擊對話框以外的地方也會關閉</label>
    <label class="chk-field"><input type="checkbox" data-k="closeOnEsc"> 按 Esc 關閉</label>
    <div class="btn-row"><button id="btnLayoutReset">恢復預設</button><button id="btnLayoutDone" class="active">完成</button></div>`;
  bindFields(el, L, () => { dialog.applyLayout(); scheduleSave(); });
  el.querySelector('#btnLayoutDone').onclick = () => toggleLayoutEditing(false);
  el.querySelector('#btnLayoutReset').onclick = () => {
    Object.assign(L, DEFAULT_LAYOUT);
    dialog.applyLayout(); scheduleSave(); renderInspector();
  };
}

function renderScenePanel(el) {
  const m = S.project.map;
  const interactive = S.project.objects.filter(hasDialog).length;
  el.innerHTML = `
    <h2>場景</h2>
    <p class="muted">地圖 ${m.cols} × ${m.rows} 格・物件 ${S.project.objects.length} 個（${interactive} 個有對話）・素材 ${S.assets.size} 張</p>
    <h3>快速上手</h3>
    <ol class="tip-list">
      <li>點選素材庫中的<b>地板／牆面</b>，在地圖上點擊或拖曳繪製。</li>
      <li>把<b>物件</b>從素材庫拖進地圖，放開後吸附到格子。</li>
      <li>點選地圖上的物件，在這裡設定<b>標題與內文</b>。</li>
      <li>按上方「<b>預覽</b>」，點擊物件就會顯示對話框。</li>
      <li>內容會自動存在瀏覽器；記得偶爾「<b>匯出備份</b>」。</li>
    </ol>
    <h3>快速鍵</h3>
    <p class="muted"><kbd>V</kbd> 選取 <kbd>B</kbd> 繪製 <kbd>E</kbd> 擦除 <kbd>H</kbd> 平移<br>
    <kbd>Del</kbd> 刪除 <kbd>Ctrl+D</kbd> 複製 <kbd>Ctrl+Z</kbd> 復原<br>
    滾輪縮放・空白鍵／中鍵／右鍵拖曳平移</p>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastTimer;
function toast(msg) {
  if (!msg) return;
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ───────────────────────── 綁定按鈕 ─────────────────────────
function bindUI() {
  $('#modeEdit').onclick = () => setMode('edit');
  $('#modePreview').onclick = () => setMode('preview');
  $('#exitPreview').onclick = () => setMode('edit');
  $('#btnUndo').onclick = undo;
  $('#btnRedo').onclick = redo;
  $('#btnExport').onclick = exportProject;
  $('#importInput').onchange = e => { const f = e.target.files[0]; if (f) importProject(f); e.target.value = ''; };
  $('#uploadInput').onchange = e => { uploadFiles(e.target.files); e.target.value = ''; };
  document.querySelectorAll('#tools button').forEach(b => { b.onclick = () => setTool(b.dataset.tool); });
  document.querySelectorAll('#filters button').forEach(b => { b.onclick = () => setFilter(b.dataset.filter); });
  $('#eraseLayer').onchange = e => { S.eraseLayer = e.target.value; };
  $('#gridToggle').onchange = e => { S.project.showGrid = e.target.checked; requestRender(); scheduleSave(); };
  $('#zoomIn').onclick = () => zoomAt(view.w / 2, view.h / 2, S.camera.zoom * 1.25);
  $('#zoomOut').onclick = () => zoomAt(view.w / 2, view.h / 2, S.camera.zoom / 1.25);
  $('#zoomLabel').onclick = () => zoomAt(view.w / 2, view.h / 2, 1);
  $('#zoomFit').onclick = fitView;
  $('#mapApply').onclick = () => resizeMap(+$('#mapCols').value, +$('#mapRows').value);
  for (const id of ['#mapCols', '#mapRows']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') $('#mapApply').click(); });
  $('#btnLayout').onclick = () => toggleLayoutEditing();
  const menu = $('#menu');
  $('#btnMenu').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  document.addEventListener('click', () => { menu.hidden = true; });
  menu.addEventListener('click', async e => {
    const act = e.target.closest('button')?.dataset.act;
    menu.hidden = true;
    if (act === 'new') {
      if (!confirm('建立空白專案？目前的地圖與物件會被清除（素材庫會保留，可用「復原」還原）。')) return;
      pushUndo();
      const layout = S.project.dialogLayout;
      const p = emptyProject(10, 10);
      S.project.map = p.map; S.project.objects = []; S.project.dialogLayout = layout;
      S.selectedId = null;
      syncMapInputs(); fitView(); afterChange(true);
    } else if (act === 'demo') {
      if (!confirm('載入示範場景？目前的地圖與物件會被取代（素材庫會保留，可用「復原」還原）。')) return;
      pushUndo();
      const ids = await installDemoAssets(S.assets);
      const scene = buildDemoScene(ids);
      S.project.map = normalizeProject({ ...emptyProject(), ...scene }).map;
      S.project.objects = scene.objects.map(normalizeObject);
      S.selectedId = null;
      renderLibrary(); syncMapInputs(); fitView(); afterChange(true);
    } else if (act === 'publish') {
      exportProject({ publish: true });
    } else if (act === 'help') {
      $('#helpModal').hidden = false;
    }
  });
  $('#helpClose').onclick = () => { $('#helpModal').hidden = true; };
  $('#helpModal').onclick = e => { if (e.target.id === 'helpModal') $('#helpModal').hidden = true; };
}

// ───────────────────────── 啟動 ─────────────────────────
async function init() {
  dialog = new DialogBox(stage, {
    getLayout: () => S.project?.dialogLayout || DEFAULT_LAYOUT,
    onLayoutChange: () => { scheduleSave(); if (S.layoutEditing) renderInspector(); },
  });
  bindUI();
  new ResizeObserver(resizeCanvas).observe(stage);
  resizeCanvas();

  // 發布模式：網站上有 scene.json 時，訪客（沒有本機專案者）或網址為 #play 時顯示已發布的場景；
  // 網址加上 #edit 一律進入編輯器。
  const hash = location.hash;
  if (hash !== '#edit') {
    const published = await fetchPublished();
    if (published && (hash === '#play' || !(await db.get('project')))) {
      await startPublished(published);
      requestRender();
      document.body.dataset.ready = '1';
      return;
    }
  }

  const recs = await db.getAllAssets();
  for (const rec of recs) {
    try { await loadImage(rec); S.assets.set(rec.id, rec); } catch (e) { console.warn('無法載入素材', rec.name, e); }
  }
  const saved = await db.get('project');
  if (saved) {
    S.project = normalizeProject(saved);
    if (saved.camera) S.camera = { ...saved.camera };
  } else {
    await loadDemo();
  }
  syncMapInputs();
  $('#gridToggle').checked = S.project.showGrid;
  renderLibrary();
  renderInspector();
  updateUndoButtons();
  setTool('select');
  if (!saved?.camera) fitView();
  updateZoomLabel();
  if (!saved) await saveNow(); else { saveStatus.textContent = '已載入'; }

  if (hash === '#edit') history.replaceState(null, '', location.pathname + location.search);
  if (hash === '#play') document.body.classList.add('kiosk');
  if (hash === '#preview' || hash === '#play') { setMode('preview'); fitView(); }
  requestRender();
  document.body.dataset.ready = '1';
}

// 供自動化測試與除錯使用
window.isoApp = {
  S,
  cellToClient(c, r) {
    const p = cellCenter(c, r);
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + p.x * S.camera.zoom + S.camera.panX, y: rect.top + p.y * S.camera.zoom + S.camera.panY };
  },
  worldToClient(x, y) {
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + x * S.camera.zoom + S.camera.panX, y: rect.top + y * S.camera.zoom + S.camera.panY };
  },
  saveNow,
  TILE_W,
};

init().catch(err => {
  console.error(err);
  saveStatus.textContent = '啟動失敗';
  toast('啟動失敗：' + err.message);
});
