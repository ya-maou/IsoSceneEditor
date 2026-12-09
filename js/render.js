// Canvas 繪製：地板 → 格線 → 依前後排序的牆面與物件 → 編輯輔助
import { TILE_W, TILE_H, cellCenter, cellBottom, diamondPath } from './iso.js';
import { getImage, alphaAt } from './assets.js';

// 物件的繪製幾何（世界座標）
export function objectGeom(o, asset) {
  const dw = asset.w * o.scale, dh = asset.h * o.scale;
  const cc = cellCenter(o.c, o.r);
  const px = cc.x + o.ox, py = cc.y + o.oy;
  const left = o.flip ? px - (1 - o.ax) * dw : px - o.ax * dw;
  return { px, py, dw, dh, x0: left, y0: py - o.ay * dh };
}

export function hitObject(o, asset, wx, wy) {
  const g = objectGeom(o, asset);
  if (wx < g.x0 || wx > g.x0 + g.dw || wy < g.y0 || wy > g.y0 + g.dh) return false;
  const lx = (o.flip ? g.px - wx : wx - g.px) + o.ax * g.dw;
  const ly = wy - g.y0;
  return alphaAt(asset.id, lx / g.dw, ly / g.dh);
}

// 依地面前後位置排序（c + r 越大越靠前），同深度時牆在前、再看 z
export function sortedDrawables(S) {
  const { cols, rows, wall } = S.project.map;
  const list = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const id = wall[r * cols + c];
    if (id && S.assets.has(id)) list.push({ type: 'wall', c, r, z: 0, k: 0, assetId: id });
  }
  S.project.objects.forEach((o, i) => {
    if (S.assets.has(o.assetId)) list.push({ type: 'obj', c: o.c, r: o.r, z: o.z || 0, k: 1, i, o });
  });
  list.sort((a, b) => (a.c + a.r) - (b.c + b.r) || a.z - b.z || a.k - b.k || a.c - b.c || (a.i ?? 0) - (b.i ?? 0));
  return list;
}

function drawFloor(ctx, img, asset, c, r) {
  const cc = cellCenter(c, r);
  if (asset.isoProject) {
    // 選用：把方形貼圖投影成菱形
    ctx.save();
    ctx.translate(cc.x, cc.y);
    ctx.scale(1.02, 1.02);
    ctx.transform(32 / img.naturalWidth, 16 / img.naturalWidth, -32 / img.naturalHeight, 16 / img.naturalHeight, 0, -16);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
    return;
  }
  const dw = TILE_W + 1, dh = dw * asset.h / asset.w;
  ctx.drawImage(img, cc.x - dw / 2, cc.y - dh / 2, dw, dh);
}

function drawWall(ctx, img, asset, c, r) {
  const b = cellBottom(c, r);
  const dw = TILE_W + 1, dh = dw * asset.h / asset.w;
  ctx.drawImage(img, b.x - dw / 2, b.y - dh + 0.5, dw, dh);
}

function drawObject(ctx, img, asset, o, alpha = 1) {
  const g = objectGeom(o, asset);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(g.px, g.py);
  if (o.flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -o.ax * g.dw, -o.ay * g.dh, g.dw, g.dh);
  ctx.restore();
}

function ghostObjectFromAsset(asset, c, r) {
  return { c, r, scale: asset.scale, ax: asset.ax, ay: asset.ay, ox: asset.ox, oy: asset.oy, flip: false };
}

export function render(ctx, S, view) {
  const { w, h, dpr } = view;
  const { zoom, panX, panY } = S.camera;
  const edit = S.mode === 'edit';
  const { cols, rows, floor } = S.project.map;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w * dpr, h * dpr);
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * panX, dpr * panY);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 空白格底色（僅編輯模式）
  if (edit) {
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!floor[r * cols + c]) diamondPath(ctx, c, r);
    ctx.fill();
  }

  // 地板
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const id = floor[r * cols + c];
    if (!id) continue;
    const a = S.assets.get(id), img = getImage(id);
    if (a && img) drawFloor(ctx, img, a, c, r);
  }

  // 格線
  if (edit && S.project.showGrid) {
    ctx.beginPath();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) diamondPath(ctx, c, r);
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 1 / zoom;
    ctx.stroke();
  }

  const hc = S.hoverCell;
  const inMap = cell => cell && cell.c >= 0 && cell.r >= 0 && cell.c < cols && cell.r < rows;

  // 選取物件的所在格
  const sel = edit ? S.project.objects.find(o => o.id === S.selectedId) : null;
  if (sel) {
    ctx.beginPath(); diamondPath(ctx, sel.c, sel.r);
    ctx.fillStyle = 'rgba(86,182,255,0.28)'; ctx.fill();
  }

  // 游標高亮
  const dp = S.dropPreview;
  const hl = dp ? { c: dp.c, r: dp.r } : (edit && S.tool !== 'pan' ? hc : null);
  if (inMap(hl)) {
    ctx.beginPath(); diamondPath(ctx, hl.c, hl.r);
    const erase = S.tool === 'erase' && !dp;
    ctx.fillStyle = erase ? 'rgba(255,90,90,0.25)' : 'rgba(255,220,120,0.25)';
    ctx.fill();
    ctx.strokeStyle = erase ? '#ff6b6b' : '#ffd66b';
    ctx.lineWidth = 2 / zoom; ctx.stroke();
  }

  // 繪製工具的筆刷預覽（地板）
  const brush = S.tool === 'paint' && edit && !dp ? S.assets.get(S.activeAssetId) : null;
  if (brush && brush.kind === 'floor' && inMap(hc)) {
    ctx.globalAlpha = 0.6; drawFloor(ctx, getImage(brush.id), brush, hc.c, hc.r); ctx.globalAlpha = 1;
  }
  if (dp && inMap(dp)) {
    const a = S.assets.get(dp.assetId);
    if (a && a.kind === 'floor') { ctx.globalAlpha = 0.65; drawFloor(ctx, getImage(a.id), a, dp.c, dp.r); ctx.globalAlpha = 1; }
  }

  // 牆面與物件（依前後排序）
  const ghostWall = (brush && brush.kind === 'wall' && inMap(hc)) ? { asset: brush, c: hc.c, r: hc.r }
    : (dp && inMap(dp) && S.assets.get(dp.assetId)?.kind === 'wall') ? { asset: S.assets.get(dp.assetId), c: dp.c, r: dp.r } : null;
  const ghostObj = (dp && inMap(dp) && S.assets.get(dp.assetId)?.kind === 'object') ? S.assets.get(dp.assetId) : null;

  const list = sortedDrawables(S);
  if (ghostWall) list.push({ type: 'ghostWall', c: ghostWall.c, r: ghostWall.r, z: 0, k: 0.5 });
  if (ghostObj) list.push({ type: 'ghostObj', c: dp.c, r: dp.r, z: 0, k: 2 });
  if (ghostWall || ghostObj) list.sort((a, b) => (a.c + a.r) - (b.c + b.r) || a.z - b.z || a.k - b.k || a.c - b.c);

  for (const d of list) {
    if (d.type === 'wall') {
      drawWall(ctx, getImage(d.assetId), S.assets.get(d.assetId), d.c, d.r);
    } else if (d.type === 'ghostWall') {
      ctx.globalAlpha = 0.55; drawWall(ctx, getImage(ghostWall.asset.id), ghostWall.asset, d.c, d.r); ctx.globalAlpha = 1;
    } else if (d.type === 'ghostObj') {
      drawObject(ctx, getImage(ghostObj.id), ghostObj, ghostObjectFromAsset(ghostObj, d.c, d.r), 0.6);
    } else {
      const a = S.assets.get(d.o.assetId);
      const hover = !edit && S.hoverObjId === d.o.id;
      if (hover) {
        ctx.save();
        ctx.shadowColor = 'rgba(255,225,120,0.95)';
        ctx.shadowBlur = 16 * dpr;
        drawObject(ctx, getImage(a.id), a, d.o);
        ctx.restore();
      } else {
        drawObject(ctx, getImage(a.id), a, d.o);
      }
    }
  }

  // 選取框
  if (sel && S.assets.has(sel.assetId)) {
    const g = objectGeom(sel, S.assets.get(sel.assetId));
    ctx.save();
    ctx.setLineDash([5 / zoom, 4 / zoom]);
    ctx.strokeStyle = '#56b6ff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.strokeRect(g.x0, g.y0, g.dw, g.dh);
    ctx.setLineDash([]);
    ctx.fillStyle = '#56b6ff';
    ctx.beginPath(); ctx.arc(g.px, g.py, 3 / zoom, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}
