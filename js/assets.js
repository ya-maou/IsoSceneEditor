// 素材：載入圖片、像素級點擊遮罩、上傳、示範素材安裝
import { db } from './db.js';
import { DEMO_ASSETS } from './demo.js';

export const ACCEPT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const images = new Map(); // id -> { img, url, mask, mw, mh }

export const uid = (p = 'a') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function getImage(id) {
  return images.get(id)?.img || null;
}

export function getImageURL(id) {
  return images.get(id)?.url || '';
}

export async function loadImage(rec) {
  const old = images.get(rec.id);
  if (old) return old.img;
  const url = URL.createObjectURL(rec.blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  images.set(rec.id, { img, url, mask: null });
  return img;
}

export function unloadImage(id) {
  const e = images.get(id);
  if (e) URL.revokeObjectURL(e.url);
  images.delete(id);
}

// 依 alpha 判斷是否點到不透明像素（透明處可點穿）
export function alphaAt(id, u, v) {
  const e = images.get(id);
  if (!e) return false;
  if (!e.mask) {
    try {
      const w = e.img.naturalWidth, h = e.img.naturalHeight;
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(e.img, 0, 0);
      const data = cx.getImageData(0, 0, w, h).data;
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) mask[i] = data[i * 4 + 3];
      e.mask = mask; e.mw = w; e.mh = h;
    } catch {
      e.mask = 'none';
    }
  }
  if (e.mask === 'none') return true;
  const x = Math.floor(u * e.mw), y = Math.floor(v * e.mh);
  if (x < 0 || y < 0 || x >= e.mw || y >= e.mh) return false;
  return e.mask[y * e.mw + x] > 24;
}

function guessKind(name) {
  const n = name.toLowerCase();
  if (/floor|tile|ground|地板|地磚|地面|草地/.test(n)) return 'floor';
  if (/wall|牆/.test(n)) return 'wall';
  return 'object';
}

// 上傳檔案 → 素材紀錄（保留原始檔案位元組，PNG/WebP 透明度不變）
export async function createAssetFromFile(file) {
  if (!ACCEPT_TYPES.includes(file.type)) throw new Error(`不支援的格式：${file.name}`);
  const blob = new Blob([await file.arrayBuffer()], { type: file.type });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new Error(`無法讀取圖片：${file.name}`); }
  const w = img.naturalWidth, h = img.naturalHeight;
  URL.revokeObjectURL(url);
  const target = 96; // 預設顯示寬度（世界像素），約 1.5 格
  const rec = {
    id: uid('a'),
    name: file.name.replace(/\.[^.]+$/, ''),
    kind: guessKind(file.name),
    type: file.type,
    blob, w, h,
    scale: w > target ? +(target / w).toFixed(4) : 1,
    ax: 0.5, ay: 1, ox: 0, oy: 0,
    isoProject: false,
    createdAt: Date.now(),
  };
  await db.putAsset(rec);
  await loadImage(rec);
  return rec;
}

async function svgToPng(svgText) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  cv.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  return { blob, w: cv.width, h: cv.height };
}

// 安裝示範素材，回傳 key → id 對照
export async function installDemoAssets(existing) {
  const ids = {};
  let t = Date.now();
  for (const d of DEMO_ASSETS) {
    const found = [...existing.values()].find(a => a.demoKey === d.key);
    if (found) { ids[d.key] = found.id; continue; }
    const { blob, w, h } = await svgToPng(d.make());
    const rec = {
      id: 'demo_' + d.key + '_' + Math.random().toString(36).slice(2, 6),
      demoKey: d.key, name: d.name, kind: d.kind, type: 'image/png', blob, w, h,
      scale: 0.5, ax: 0.5, ay: 1, ox: 0, oy: d.oy || 0, isoProject: false, createdAt: t++,
    };
    await db.putAsset(rec);
    await loadImage(rec);
    existing.set(rec.id, rec);
    ids[d.key] = rec.id;
  }
  return ids;
}

export function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

export async function dataURLToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}
