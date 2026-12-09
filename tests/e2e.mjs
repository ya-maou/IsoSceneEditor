// 端對端驗收測試：上傳透明 PNG → 拖到指定格子 → 設定對話 → 預覽並點開 → 重新整理後確認保留
// 另外驗證：透明處可點穿、匯出備份 → 在全新瀏覽器設定檔匯入後內容一致。
// 執行：npm test（需要已安裝 Chrome 或 Edge）
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, readFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(here, 'output');
mkdirSync(out, { recursive: true });
const PORT = 5199;
const URL_BASE = `http://localhost:${PORT}/`;
const TARGET = { c: 5, r: 6 };

// ── 產生測試用透明 PNG（160×160，透明背景＋不透明圓形）──
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const pngPath = path.join(out, '測試透明圖.png');
writeFileSync(pngPath, makePng(160, 160, (x, y) => {
  const d = Math.hypot(x - 80, y - 80);
  if (d < 50) return [140, 80, 220, 255];
  if (d < 56) return [255, 255, 255, 255];
  return [0, 0, 0, 0];
}));

// ── 啟動伺服器與瀏覽器 ──
const server = spawn(process.execPath, [path.join(root, 'server.js'), String(PORT)], { stdio: 'pipe' });
await new Promise((res, rej) => {
  server.stdout.on('data', d => { if (String(d).includes('http://')) res(); });
  server.on('error', rej);
  setTimeout(() => rej(new Error('伺服器啟動逾時')), 8000);
});

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: true }); } catch { /* 試下一個 */ }
  }
  throw new Error('找不到 Chrome 或 Edge');
}
const browser = await launch();
const errors = [];
let step = 0;
const ok = msg => console.log(`  ✔ ${++step}. ${msg}`);
function assert(cond, msg) { if (!cond) throw new Error('驗收失敗：' + msg); }

async function newPage(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  return page;
}
const ready = page => page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
const waitSaved = page => page.waitForFunction(() => document.querySelector('#saveStatus').textContent.startsWith('已儲存'), null, { timeout: 5000 });

// 物件在畫面上的點（以圖片像素座標 ix, iy 計算）
const objPoint = (page, id, ix, iy) => page.evaluate(([id, ix, iy]) => {
  const { S } = window.isoApp;
  const o = S.project.objects.find(o => o.id === id);
  const a = S.assets.get(o.assetId);
  const P = { x: (o.c - o.r) * 32 + o.ox, y: (o.c + o.r) * 16 + 16 + o.oy };
  const x = P.x + (ix - o.ax * a.w) * o.scale;
  const y = P.y + (iy - o.ay * a.h) * o.scale;
  return window.isoApp.worldToClient(x, y);
}, [id, ix, iy]);

try {
  console.log('開始端對端驗收…');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await newPage(ctx);
  await page.goto(URL_BASE);
  await ready(page);
  const demoCount = await page.evaluate(() => window.isoApp.S.assets.size);
  assert(demoCount >= 10, '首次啟動應載入示範素材');
  await page.screenshot({ path: path.join(out, '01-示範場景.png') });
  ok(`首次開啟載入示範場景（${demoCount} 張示範素材）`);

  // 1. 上傳透明 PNG
  await page.setInputFiles('#uploadInput', pngPath);
  const card = page.locator('.asset-card', { hasText: '測試透明圖' });
  await card.waitFor({ timeout: 5000 });
  const asset = await page.evaluate(async () => {
    const a = [...window.isoApp.S.assets.values()].find(a => a.name === '測試透明圖');
    const bmp = await createImageBitmap(a.blob);
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const cx = cv.getContext('2d'); cx.drawImage(bmp, 0, 0);
    return { id: a.id, type: a.type, kind: a.kind, w: a.w, h: a.h, cornerAlpha: cx.getImageData(2, 2, 1, 1).data[3], centerAlpha: cx.getImageData(80, 80, 1, 1).data[3] };
  });
  assert(asset.type === 'image/png' && asset.w === 160 && asset.cornerAlpha === 0 && asset.centerAlpha === 255, '透明 PNG 應保留透明度與原尺寸');
  ok(`上傳透明 PNG，素材庫出現縮圖（${asset.w}×${asset.h}，角落 alpha=${asset.cornerAlpha}，保留透明）`);

  // 2. 拖到指定格子
  const target = await page.evaluate(({ c, r }) => window.isoApp.cellToClient(c, r), TARGET);
  const box = await page.locator('#canvas').boundingBox();
  await card.dragTo(page.locator('#canvas'), { targetPosition: { x: target.x - box.x, y: target.y - box.y } });
  const placed = await page.evaluate(id => window.isoApp.S.project.objects.find(o => o.assetId === id), asset.id);
  assert(placed && placed.c === TARGET.c && placed.r === TARGET.r, `物件應放在 (${TARGET.c}, ${TARGET.r})，實際：${placed && `(${placed.c}, ${placed.r})`}`);
  ok(`從素材庫拖曳到格子 (${TARGET.c}, ${TARGET.r})，吸附成功`);

  // 2b. 縮放後拖曳仍對準格子：放大後把物件拖到 (6, 6)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(100);
  const zoom = await page.evaluate(() => window.isoApp.S.camera.zoom);
  const from = await objPoint(page, placed.id, 86, 92); // 避開格線邊界上的點
  // 抓住物件後保持相對位置，移動量 = 兩格中心的距離
  const [c56, c66] = await page.evaluate(() => [window.isoApp.cellToClient(5, 6), window.isoApp.cellToClient(6, 6)]);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + (c66.x - c56.x), from.y + (c66.y - c56.y), { steps: 8 });
  await page.mouse.up();
  let moved = await page.evaluate(id => window.isoApp.S.project.objects.find(o => o.id === id), placed.id);
  assert(moved.c === 6 && moved.r === 6, `縮放 ${Math.round(zoom * 100)}% 後拖曳應落在 (6, 6)，實際 (${moved.c}, ${moved.r})`);
  // 再用方向鍵移回指定格子
  await page.keyboard.press('ArrowLeft');
  moved = await page.evaluate(id => window.isoApp.S.project.objects.find(o => o.id === id), placed.id);
  assert(moved.c === TARGET.c && moved.r === TARGET.r, '方向鍵應移回指定格子');
  ok(`縮放到 ${Math.round(zoom * 100)}% 後拖曳物件，仍對準格子 (6, 6)；方向鍵移回 (${TARGET.c}, ${TARGET.r})`);
  await page.click('#zoomFit');

  // 3. 設定對話
  await page.fill('#dlgTitle', '我的測試物件');
  await page.fill('#dlgBody', '這是點擊後顯示的介紹文字。\n第二行：https://example.com');
  await waitSaved(page);
  await page.screenshot({ path: path.join(out, '02-編輯模式設定對話.png') });
  ok('在右側面板設定標題與內文');

  // 4. 預覽並點開
  await page.click('#modePreview');
  await page.waitForTimeout(150);
  assert(await page.locator('#library').isHidden(), '預覽模式應隱藏編輯工具');
  // 透明角落應可點穿（不開啟對話框）
  const corner = await objPoint(page, placed.id, 6, 6);
  await page.mouse.click(corner.x, corner.y);
  await page.waitForTimeout(150);
  assert(await page.locator('#dialog').isHidden(), '點擊透明區域不應開啟對話框');
  const center = await objPoint(page, placed.id, 80, 80);
  await page.mouse.click(center.x, center.y);
  await page.locator('#dialog').waitFor({ state: 'visible', timeout: 3000 });
  assert((await page.textContent('.dlg-title')) === '我的測試物件', '對話框標題不符');
  assert((await page.textContent('.dlg-body')).includes('這是點擊後顯示的介紹文字'), '對話框內文不符');
  assert(await page.locator('.dlg-body a[href="https://example.com"]').count() === 1, '網址應自動轉為連結');
  await page.screenshot({ path: path.join(out, '03-預覽點開對話框.png') });
  ok('切到預覽：點透明處不觸發、點圖片顯示對話框（含自動連結）');
  await page.click('.dlg-close-top');
  assert(await page.locator('#dialog').isHidden(), '關閉按鈕應關閉對話框');

  // 5. 重新整理後確認保留
  await waitSaved(page);
  await page.reload();
  await ready(page);
  const after = await page.evaluate(id => {
    const { S } = window.isoApp;
    const a = [...S.assets.values()].find(a => a.name === '測試透明圖');
    const o = S.project.objects.find(o => o.id === id);
    return { hasAsset: !!a, type: a?.type, size: a?.blob?.size, o, mode: S.mode };
  }, placed.id);
  assert(after.hasAsset && after.type === 'image/png' && after.size > 0, '重新整理後圖片應保留');
  assert(after.o && after.o.c === TARGET.c && after.o.r === TARGET.r, '重新整理後位置應保留');
  assert(after.o.dialog.title === '我的測試物件' && after.o.dialog.body.startsWith('這是點擊後'), '重新整理後對話內容應保留');
  const c2 = await objPoint(page, placed.id, 80, 80);
  await page.mouse.click(c2.x, c2.y);
  await page.locator('#dialog').waitFor({ state: 'visible', timeout: 3000 });
  assert((await page.textContent('.dlg-title')) === '我的測試物件', '重新整理後對話框標題不符');
  await page.screenshot({ path: path.join(out, '04-重新整理後.png') });
  ok(`重新整理後（${after.mode === 'preview' ? '預覽' : '編輯'}模式）圖片、位置 (${after.o.c}, ${after.o.r}) 與對話內容皆保留`);

  // 6. 匯出備份 → 全新瀏覽器設定檔匯入
  await page.click('#exitPreview');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const backupPath = path.join(out, 'backup.json');
  await download.saveAs(backupPath);
  const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
  assert(backup.assets.some(a => a.name === '測試透明圖' && a.data.startsWith('data:image/png;base64,')), '備份應包含上傳的圖片');
  ok(`匯出備份 ${download.suggestedFilename()}（${backup.assets.length} 張圖片、${backup.project.objects.length} 個物件）`);

  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page2 = await newPage(ctx2);
  await page2.goto(URL_BASE);
  await ready(page2);
  await page2.setInputFiles('#importInput', backupPath);
  await page2.waitForFunction(id => window.isoApp.S.project.objects.some(o => o.id === id), placed.id, { timeout: 8000 });
  const imported = await page2.evaluate(id => {
    const { S } = window.isoApp;
    const o = S.project.objects.find(o => o.id === id);
    return { o, assetType: S.assets.get(o.assetId)?.type, count: S.assets.size };
  }, placed.id);
  assert(imported.o.c === TARGET.c && imported.o.dialog.title === '我的測試物件' && imported.assetType === 'image/png', '匯入後內容應一致');
  await page2.reload();
  await ready(page2);
  const persisted = await page2.evaluate(id => !!window.isoApp.S.project.objects.find(o => o.id === id), placed.id);
  assert(persisted, '匯入後重新整理應保留');
  ok('在全新的瀏覽器設定檔匯入備份，內容一致且重新整理後保留');

  // 7. 對話框版面：拖曳移動與縮放
  await page.click('#btnLayout');
  const dlg = page.locator('#dialog');
  const b1 = await dlg.boundingBox();
  await page.mouse.move(b1.x + 60, b1.y + 40);
  await page.mouse.down();
  await page.mouse.move(b1.x + 60 - 200, b1.y + 40 - 300, { steps: 6 });
  await page.mouse.up();
  const b2 = await dlg.boundingBox();
  const rz = page.locator('.dlg-resize');
  const rb = await rz.boundingBox();
  await page.mouse.move(rb.x + 8, rb.y + 8);
  await page.mouse.down();
  await page.mouse.move(rb.x + 8 - 120, rb.y + 8 + 60, { steps: 6 });
  await page.mouse.up();
  const b3 = await dlg.boundingBox();
  assert(Math.abs(b2.y - b1.y) > 100 && b3.width < b2.width - 50 && b3.height > b2.height + 30, '對話框應可拖曳與縮放');
  await page.screenshot({ path: path.join(out, '05-對話框版面.png') });
  ok(`對話框可拖曳移動（上移 ${Math.round(b1.y - b2.y)}px）與調整大小（${Math.round(b2.width)}→${Math.round(b3.width)}px 寬）`);
  await page.click('#btnLayoutDone');

  // 8. 逐格繪製與擦除地板／牆面
  await page.locator('.asset-card', { hasText: '石磚地' }).click();
  assert(await page.evaluate(() => window.isoApp.S.tool) === 'paint', '點選地板素材應切到繪製工具');
  const p77 = await page.evaluate(() => window.isoApp.cellToClient(7, 7));
  const p76 = await page.evaluate(() => window.isoApp.cellToClient(7, 6));
  await page.mouse.move(p77.x, p77.y); await page.mouse.down();
  await page.mouse.move(p76.x, p76.y, { steps: 4 }); await page.mouse.up();
  await page.locator('.asset-card', { hasText: '紅磚牆' }).click();
  const p27 = await page.evaluate(() => window.isoApp.cellToClient(2, 7));
  await page.mouse.click(p27.x, p27.y);
  const painted = await page.evaluate(() => {
    const { S } = window.isoApp; const m = S.project.map; const name = id => S.assets.get(id)?.name;
    return { f77: name(m.floor[7 * m.cols + 7]), f76: name(m.floor[6 * m.cols + 7]), w27: name(m.wall[7 * m.cols + 2]) };
  });
  assert(painted.f77 === '石磚地' && painted.f76 === '石磚地' && painted.w27 === '紅磚牆', '繪製結果不符：' + JSON.stringify(painted));
  await page.click('#tools [data-tool="erase"]');
  await page.selectOption('#eraseLayer', 'wall');
  await page.mouse.click(p27.x, p27.y);
  const erased = await page.evaluate(() => { const m = window.isoApp.S.project.map; return { w: m.wall[7 * m.cols + 2], f: !!m.floor[7 * m.cols + 2] }; });
  assert(erased.w === null && erased.f, '擦除牆面應只移除牆面');
  await page.keyboard.press('Control+z');
  assert(await page.evaluate(() => { const m = window.isoApp.S.project.map; return !!m.wall[7 * m.cols + 2]; }), 'Ctrl+Z 應復原擦除');
  ok('點選地板／牆面素材逐格繪製（拖曳連續繪製）、依圖層擦除、Ctrl+Z 復原');

  // 9. 發布模式：匯出 scene.json 放到網站根目錄 → 訪客看到唯讀場景
  const scenePath = path.join(root, 'scene.json');
  const sceneBak = scenePath + '.test-backup';
  if (existsSync(scenePath)) renameSync(scenePath, sceneBak);
  try {
    await page.click('#btnMenu');
    const [pub] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="publish"]')]);
    assert(pub.suggestedFilename() === 'scene.json', '發布檔名應為 scene.json');
    await pub.saveAs(scenePath);

    const visitorCtx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
    const visitor = await newPage(visitorCtx);
    await visitor.goto(URL_BASE);
    await ready(visitor);
    const v = await visitor.evaluate(() => ({
      published: window.isoApp.S.published, mode: window.isoApp.S.mode,
      topbarHidden: getComputedStyle(document.querySelector('#topbar')).display === 'none',
      exitHidden: getComputedStyle(document.querySelector('#exitPreview')).display === 'none',
    }));
    assert(v.published && v.mode === 'preview' && v.topbarHidden && v.exitHidden, '訪客應看到唯讀展示畫面：' + JSON.stringify(v));
    const vp = await objPoint(visitor, placed.id, 80, 80);
    await visitor.mouse.click(vp.x, vp.y);
    await visitor.locator('#dialog').waitFor({ state: 'visible', timeout: 3000 });
    assert((await visitor.textContent('.dlg-title')) === '我的測試物件', '訪客點擊後應看到對話');
    await visitor.screenshot({ path: path.join(out, '06-發布模式訪客畫面.png') });
    const stored = await visitor.evaluate(() => new Promise(res => {
      const rq = indexedDB.open('iso-scene-editor');
      rq.onsuccess = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains('kv')) return res(null);
        const g = d.transaction('kv').objectStore('kv').get('project');
        g.onsuccess = () => res(g.result ?? null);
      };
      rq.onerror = () => res(null);
    }));
    assert(stored === null, '發布模式不應寫入訪客的瀏覽器儲存空間');
    // #edit 進入編輯器
    await visitor.goto(URL_BASE + '#edit');
    await visitor.reload();
    await ready(visitor);
    assert(await visitor.evaluate(() => !window.isoApp.S.published && window.isoApp.S.mode === 'edit'), '#edit 應進入編輯器');
    // 已有本機專案的作者開根網址仍是編輯器
    await page.goto(URL_BASE);
    await ready(page);
    assert(await page.evaluate(() => !window.isoApp.S.published), '已有本機專案時應開啟編輯器');
    await visitorCtx.close();
  } finally {
    if (existsSync(scenePath)) unlinkSync(scenePath);
    if (existsSync(sceneBak)) renameSync(sceneBak, scenePath);
  }
  ok('發布模式：網站上有 scene.json 時訪客看到唯讀場景、可點開對話、不寫入訪客瀏覽器；#edit 進入編輯器');

  const real = errors.filter(e => !/favicon/i.test(e));
  assert(!real.length, '瀏覽器主控台有錯誤：\n' + real.join('\n'));
  ok('瀏覽器主控台無錯誤');
  console.log(`\n全部通過 ✅  截圖在 ${out}`);
  await browser.close();
  server.kill();
  process.exit(0);
} catch (e) {
  console.error('\n❌ ' + e.message);
  if (errors.length) console.error('主控台錯誤：\n' + errors.join('\n'));
  await browser.close();
  server.kill();
  process.exit(1);
}
