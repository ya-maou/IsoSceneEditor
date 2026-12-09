// 原創示範素材：以程式產生 SVG，首次啟動時轉成透明 PNG 存入素材庫。
// 所有圖形皆為本專案自行繪製，可自由使用。

const f = n => +n.toFixed(2);
const pts = arr => arr.map(p => `${f(p[0])},${f(p[1])}`).join(' ');
const up = (p, h) => [p[0], p[1] - h];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 地面上的方塊四角：hc/hr 為沿 c 軸與 r 軸的半長（以格為單位）
function corners(cx, cy, hc, hr) {
  return {
    T: [cx - 32 * hc + 32 * hr, cy - 16 * hc - 16 * hr],
    R: [cx + 32 * hc + 32 * hr, cy + 16 * hc - 16 * hr],
    B: [cx + 32 * hc - 32 * hr, cy + 16 * hc + 16 * hr],
    L: [cx - 32 * hc - 32 * hr, cy - 16 * hc + 16 * hr],
  };
}

// 方塊：回傳 SVG 片段，以及可在三個面上繪圖的 transform
function box({ cx = 32, cy, sc = 1, sr = 1, elev = 0, h, top, left, right, leftFace = '', rightFace = '', topFace = '' }) {
  const k = corners(cx, cy - elev, sc / 2, sr / 2);
  const Lt = up(k.L, h), Bt = up(k.B, h), Rt = up(k.R, h), Tt = up(k.T, h);
  const lm = `matrix(${f(k.B[0] - k.L[0])},${f(k.B[1] - k.L[1])},0,1,${f(Lt[0])},${f(Lt[1])})`;
  const rm = `matrix(${f(k.R[0] - k.B[0])},${f(k.R[1] - k.B[1])},0,1,${f(Bt[0])},${f(Bt[1])})`;
  const tm = `matrix(${f(k.R[0] - k.T[0])},${f(k.R[1] - k.T[1])},${f(k.L[0] - k.T[0])},${f(k.L[1] - k.T[1])},${f(Tt[0])},${f(Tt[1])})`;
  return `
  <polygon points="${pts([k.L, k.B, Bt, Lt])}" fill="${left}"/>
  ${leftFace ? `<g transform="${lm}">${typeof leftFace === 'function' ? leftFace(h) : leftFace}</g>` : ''}
  <polygon points="${pts([k.B, k.R, Rt, Bt])}" fill="${right}"/>
  ${rightFace ? `<g transform="${rm}">${typeof rightFace === 'function' ? rightFace(h) : rightFace}</g>` : ''}
  <polygon points="${pts([Tt, Rt, Bt, Lt])}" fill="${top}"/>
  ${topFace ? `<g transform="${tm}">${topFace}</g>` : ''}`;
}

const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}" shape-rendering="geometricPrecision">${body}</svg>`;

// 地板（64×32 菱形），以單位正方形在地面座標中作畫
const FLOOR_M = 'matrix(32,16,-32,16,32,0)';
const floorSvg = inner => svg(64, 32, `<g transform="${FLOOR_M}">${inner}</g>`);

function woodFloor() {
  const R = rng(7);
  const shades = ['#b98352', '#ae7848', '#c18b58', '#a9733f'];
  let s = '';
  for (let i = 0; i < 4; i++) {
    s += `<rect x="0" y="${i * 0.25}" width="1" height="0.25" fill="${shades[i]}"/>`;
    s += `<rect x="0" y="${i * 0.25}" width="1" height="0.022" fill="#6e4524" opacity=".7"/>`;
    const u = 0.15 + R() * 0.7;
    s += `<rect x="${f(u)}" y="${i * 0.25}" width="0.02" height="0.25" fill="#6e4524" opacity=".6"/>`;
    s += `<rect x="${f(R() * 0.6)}" y="${f(i * 0.25 + 0.1)}" width="0.25" height="0.015" fill="#d9a774" opacity=".5"/>`;
  }
  return floorSvg(s);
}

function stoneFloor() {
  const R = rng(3);
  let s = '<rect width="1" height="1" fill="#6d7179"/>';
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const g = 150 + Math.floor(R() * 30);
    s += `<rect x="${i * 0.5 + 0.03}" y="${j * 0.5 + 0.03}" width="0.44" height="0.44" fill="rgb(${g},${g + 4},${g + 10})"/>`;
    s += `<rect x="${i * 0.5 + 0.03}" y="${j * 0.5 + 0.03}" width="0.44" height="0.05" fill="#fff" opacity=".18"/>`;
  }
  return floorSvg(s);
}

function carpetFloor() {
  return floorSvg(`
    <rect width="1" height="1" fill="#7d2f3a"/>
    <rect x="0.07" y="0.07" width="0.86" height="0.86" fill="#d7a64b"/>
    <rect x="0.11" y="0.11" width="0.78" height="0.78" fill="#9a3946"/>
    <polygon points="0.5,0.2 0.8,0.5 0.5,0.8 0.2,0.5" fill="#d7a64b"/>
    <polygon points="0.5,0.3 0.7,0.5 0.5,0.7 0.3,0.5" fill="#7d2f3a"/>`);
}

function grassFloor() {
  const R = rng(11);
  let blades = '';
  for (let i = 0; i < 26; i++) {
    const u = R(), v = R();
    const x = 32 + u * 32 - v * 32, y = u * 16 + v * 16;
    const col = R() > 0.5 ? '#3f8a3a' : '#7cc565';
    blades += `<path d="M${f(x)} ${f(y)} l${f(R() * 2 - 1)} -3" stroke="${col}" stroke-width="0.8" stroke-linecap="round"/>`;
  }
  return svg(64, 32, `
    <defs><clipPath id="d"><polygon points="32,0 64,16 32,32 0,16"/></clipPath></defs>
    <polygon points="32,0 64,16 32,32 0,16" fill="#5aa64a"/>
    <g clip-path="url(#d)">${blades}</g>`);
}

// 牆面（64×96，底部頂點對齊格子前角）
function plasterFaces(extraLeft = '', extraRight = '') {
  const base = '<rect x="0" y="54" width="1" height="10" fill="#7a5532"/><rect x="0" y="54" width="1" height="1.5" fill="#a77a4c"/>';
  return box({
    cy: 80, h: 64, top: '#f1e7d4', left: '#e0d1b4', right: '#c9b590',
    leftFace: base + extraLeft, rightFace: base + extraRight,
  });
}

function plasterWall() {
  return svg(64, 96, plasterFaces());
}

function brickWall() {
  const bricks = (seed, tone) => () => {
    const R = rng(seed);
    let s = `<rect width="1" height="64" fill="${tone.mortar}"/>`;
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? -0.125 : 0;
      for (let i = 0; i < 5; i++) {
        const x = off + i * 0.25;
        const shade = tone.base[Math.floor(R() * tone.base.length)];
        const x0 = Math.max(0, x + 0.015), x1 = Math.min(1, x + 0.25 - 0.015);
        if (x1 > x0) s += `<rect x="${f(x0)}" y="${row * 8 + 1}" width="${f(x1 - x0)}" height="6.4" fill="${shade}"/>`;
      }
    }
    return s;
  };
  return svg(64, 96, box({
    cy: 80, h: 64, top: '#c5694f', left: '#a7503b', right: '#8a3f2e',
    leftFace: bricks(5, { mortar: '#d9c7b2', base: ['#b3563f', '#a24c37', '#bd6248', '#9b4734'] }),
    rightFace: bricks(9, { mortar: '#bba895', base: ['#8f412f', '#7e3828', '#99493a', '#853b2c'] }),
  }));
}

function windowWall() {
  const win = `
    <rect x="0.2" y="12" width="0.6" height="30" fill="#f7f1e6"/>
    <rect x="0.25" y="15" width="0.5" height="24" fill="#8fd0ef"/>
    <rect x="0.25" y="15" width="0.5" height="9" fill="#c8ecfb"/>
    <rect x="0.485" y="15" width="0.03" height="24" fill="#f7f1e6"/>
    <rect x="0.25" y="26" width="0.5" height="2" fill="#f7f1e6"/>
    <rect x="0.17" y="42" width="0.66" height="3" fill="#a77a4c"/>`;
  return svg(64, 96, plasterFaces(win, win));
}

// 物件
function desk() {
  const H = 72, cy = H - 16;
  let s = '';
  const legs = [[-0.4, -0.25], [0.4, -0.25], [-0.4, 0.25], [0.4, 0.25]].sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (const [dc, dr] of legs) {
    s += box({ cx: 32 + 32 * dc - 32 * dr, cy: cy + 16 * dc + 16 * dr, sc: 0.07, sr: 0.07, h: 20, top: '#7a4a27', left: '#6d4323', right: '#5a361c' });
  }
  s += box({ cy, sc: 0.95, sr: 0.62, elev: 20, h: 4, top: '#b47a46', left: '#8d5a30', right: '#744822' });
  // 筆電
  s += box({ cx: 32 - 4, cy: cy - 2, sc: 0.34, sr: 0.24, elev: 24, h: 1.5, top: '#c9ced6', left: '#9aa1ab', right: '#868d97' });
  s += box({ cx: 32 - 4 + 7, cy: cy - 2 - 3.5, sc: 0.34, sr: 0.03, elev: 25.5, h: 13, top: '#9aa1ab', left: '#3b4252', right: '#c9ced6',
    leftFace: '<rect x="0.08" y="1.5" width="0.84" height="10" fill="#6fb6e8"/><rect x="0.15" y="3.5" width="0.5" height="1.2" fill="#e6f5ff"/><rect x="0.15" y="6" width="0.35" height="1.2" fill="#e6f5ff"/>' });
  // 馬克杯
  s += box({ cx: 32 + 16, cy: cy + 2, sc: 0.08, sr: 0.08, elev: 24, h: 5, top: '#5b3a22', left: '#f4f1ea', right: '#d9d3c7' });
  // 書本
  s += box({ cx: 32 - 20, cy: cy + 3, sc: 0.18, sr: 0.14, elev: 24, h: 2, top: '#e85d5d', left: '#c94444', right: '#a83a3a' });
  s += box({ cx: 32 - 20, cy: cy + 3, sc: 0.16, sr: 0.12, elev: 26, h: 2, top: '#4f8fdc', left: '#3a72b8', right: '#2f5e98' });
  return svg(64, H, s);
}

function bookshelf() {
  const H = 108, h = 76;
  const R = rng(21);
  const colors = ['#d9534f', '#f0ad4e', '#5bc0de', '#5cb85c', '#8e6cc7', '#e2e2d0', '#3f6fb5', '#c7663a'];
  let front = `<rect x="0.06" y="3" width="0.88" height="${h - 6}" fill="#4b2d17"/>`;
  const shelves = 4, gap = (h - 6) / shelves;
  for (let i = 0; i < shelves; i++) {
    const floorY = 3 + gap * (i + 1);
    front += `<rect x="0.06" y="${f(floorY - 2.5)}" width="0.88" height="2.5" fill="#9a6538"/>`;
    let u = 0.08;
    while (u < 0.9) {
      const w = 0.04 + R() * 0.05;
      if (u + w > 0.92) break;
      const bh = gap - 6 - R() * 5;
      const col = colors[Math.floor(R() * colors.length)];
      if (R() > 0.12) front += `<rect x="${f(u)}" y="${f(floorY - 2.5 - bh)}" width="${f(w - 0.006)}" height="${f(bh)}" fill="${col}"/><rect x="${f(u)}" y="${f(floorY - 2.5 - bh + 2)}" width="${f(w - 0.006)}" height="1" fill="#fff" opacity=".35"/>`;
      u += w;
    }
  }
  // 書架背靠 c=0 牆，正面朝 +c（右下方）
  return svg(64, H, box({
    cx: 32 - 32 * 0.25, cy: H - 16 - 16 * 0.25, sc: 0.36, sr: 0.92, h,
    top: '#b47a46', left: '#8d5a30', right: '#a86f3e', rightFace: front,
  }));
}

function door() {
  const doorFace = `
    <rect x="0.22" y="14" width="0.56" height="50" fill="#5e3a1d"/>
    <rect x="0.26" y="17" width="0.48" height="47" fill="#8d5a30"/>
    <rect x="0.31" y="21" width="0.38" height="16" fill="#7a4c27"/>
    <rect x="0.31" y="41" width="0.38" height="18" fill="#7a4c27"/>
    <rect x="0.64" y="38" width="0.05" height="3" fill="#f2c94c"/>
    <rect x="0.4" y="8" width="0.2" height="4" fill="#f2c94c"/>`;
  return svg(64, 96, plasterFaces(doorFace));
}

function character() {
  return svg(32, 56, `
    <ellipse cx="16" cy="52" rx="10" ry="4" fill="#000" opacity=".22"/>
    <rect x="11" y="38" width="4" height="13" rx="1.5" fill="#33415c"/>
    <rect x="17" y="38" width="4" height="13" rx="1.5" fill="#33415c"/>
    <rect x="10" y="49" width="5.5" height="3" rx="1.5" fill="#3a2a20"/>
    <rect x="16.5" y="49" width="5.5" height="3" rx="1.5" fill="#3a2a20"/>
    <rect x="8.5" y="25" width="15" height="16" rx="4" fill="#4aa3a2"/>
    <rect x="5.5" y="26" width="4" height="12" rx="2" fill="#4aa3a2"/>
    <rect x="22.5" y="26" width="4" height="12" rx="2" fill="#4aa3a2"/>
    <circle cx="7.5" cy="38.5" r="2" fill="#f3c9a4"/>
    <circle cx="24.5" cy="38.5" r="2" fill="#f3c9a4"/>
    <rect x="12" y="28" width="8" height="2" rx="1" fill="#f7f1e6" opacity=".8"/>
    <circle cx="16" cy="15" r="10" fill="#f3c9a4"/>
    <path d="M6 15 Q6 4 16 4 Q26 4 26 15 Q24 9 19 8.5 Q15 11 8 11 Q7 13 6 15Z" fill="#4a3026"/>
    <circle cx="12.5" cy="16.5" r="1.4" fill="#2b2b2b"/>
    <circle cx="19.5" cy="16.5" r="1.4" fill="#2b2b2b"/>
    <ellipse cx="10.5" cy="20" rx="1.8" ry="1" fill="#f19c9c" opacity=".7"/>
    <ellipse cx="21.5" cy="20" rx="1.8" ry="1" fill="#f19c9c" opacity=".7"/>
    <path d="M14 21 Q16 22.5 18 21" stroke="#8a4a3a" stroke-width="1" fill="none" stroke-linecap="round"/>`);
}

function plant() {
  const H = 76, cy = H - 16;
  const pot = box({ cy, sc: 0.36, sr: 0.36, h: 13, top: '#3e2a1a', left: '#c8673d', right: '#a8532f',
    leftFace: '<rect x="0" y="0" width="1" height="3" fill="#dd7a4c"/>', rightFace: '<rect x="0" y="0" width="1" height="3" fill="#bd5f37"/>' });
  const leaf = (x, y, rx, ry, rot, col) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x} ${y})" fill="${col}"/>`;
  const top = cy - 13;
  return svg(64, H, pot +
    leaf(24, top - 10, 5, 12, -35, '#3f8a3a') + leaf(40, top - 10, 5, 12, 35, '#3f8a3a') +
    leaf(32, top - 18, 5, 15, 0, '#4fa047') + leaf(26, top - 22, 4, 11, -20, '#6cbf5a') +
    leaf(38, top - 22, 4, 11, 20, '#6cbf5a') + leaf(32, top - 30, 3.5, 9, 5, '#86d06f'));
}

function chest() {
  const H = 64, cy = H - 16;
  const band = h => `<rect x="0.18" y="0" width="0.08" height="${h}" fill="#e0b440"/><rect x="0.74" y="0" width="0.08" height="${h}" fill="#e0b440"/>`;
  let s = box({ cy, sc: 0.62, sr: 0.44, h: 15, top: '#7a4a27', left: '#8d5a30', right: '#6d4323',
    leftFace: h => band(h) + '<rect x="0.43" y="0" width="0.14" height="6" fill="#f2c94c"/><rect x="0.48" y="2.5" width="0.04" height="2.5" fill="#5a361c"/>',
    rightFace: band });
  s += box({ cy, sc: 0.66, sr: 0.48, elev: 15, h: 7, top: '#a0683a', left: '#9a6538', right: '#7a4c27', leftFace: band, rightFace: band,
    topFace: '<rect x="0.2" y="0" width="0.08" height="1" fill="#e0b440"/><rect x="0.72" y="0" width="0.08" height="1" fill="#e0b440"/>' });
  return svg(64, H, s);
}

function lamp() {
  const H = 104, cy = H - 16;
  return svg(64, H, `
    <ellipse cx="32" cy="${cy}" rx="18" ry="9" fill="#ffe9a8" opacity=".25"/>
    <ellipse cx="32" cy="${cy}" rx="8" ry="4" fill="#3d3d45"/>
    <ellipse cx="32" cy="${cy - 1.5}" rx="8" ry="4" fill="#55555f"/>
    <rect x="31" y="${cy - 62}" width="2" height="61" fill="#55555f"/>
    <path d="M22 ${cy - 58} L42 ${cy - 58} L38 ${cy - 76} L26 ${cy - 76} Z" fill="#f6e3b4"/>
    <path d="M32 ${cy - 58} L42 ${cy - 58} L38 ${cy - 76} L32 ${cy - 76} Z" fill="#e8cf95"/>
    <ellipse cx="32" cy="${cy - 58}" rx="10" ry="2.5" fill="#fff6d6"/>`);
}

// kind: floor 地板 / wall 牆面 / object 物件
export const DEMO_ASSETS = [
  { key: 'wood', name: '木地板', kind: 'floor', w: 64, h: 32, make: woodFloor },
  { key: 'stone', name: '石磚地', kind: 'floor', w: 64, h: 32, make: stoneFloor },
  { key: 'carpet', name: '紅地毯', kind: 'floor', w: 64, h: 32, make: carpetFloor },
  { key: 'grass', name: '草地', kind: 'floor', w: 64, h: 32, make: grassFloor },
  { key: 'plaster', name: '灰泥牆', kind: 'wall', w: 64, h: 96, make: plasterWall },
  { key: 'brick', name: '紅磚牆', kind: 'wall', w: 64, h: 96, make: brickWall },
  { key: 'window', name: '窗戶牆', kind: 'wall', w: 64, h: 96, make: windowWall },
  { key: 'desk', name: '書桌', kind: 'object', w: 64, h: 72, oy: 16, make: desk },
  { key: 'bookshelf', name: '書架', kind: 'object', w: 64, h: 108, oy: 16, make: bookshelf },
  { key: 'door', name: '門', kind: 'object', w: 64, h: 96, oy: 16, make: door },
  { key: 'character', name: '角色', kind: 'object', w: 32, h: 56, oy: 4, make: character },
  { key: 'plant', name: '盆栽', kind: 'object', w: 64, h: 76, oy: 16, make: plant },
  { key: 'chest', name: '寶箱', kind: 'object', w: 64, h: 64, oy: 16, make: chest },
  { key: 'lamp', name: '立燈', kind: 'object', w: 64, h: 104, oy: 16, make: lamp },
];

// 示範場景：8×8 房間（ids 為 key → 素材 id 的對照）
export function buildDemoScene(ids) {
  const cols = 8, rows = 8;
  const floor = new Array(cols * rows).fill(ids.wood);
  const wall = new Array(cols * rows).fill(null);
  for (let r = 3; r <= 4; r++) for (let c = 3; c <= 5; c++) floor[r * cols + c] = ids.carpet;
  for (let c = 0; c < cols; c++) wall[0 * cols + c] = ids.plaster;
  for (let r = 0; r < rows; r++) wall[r * cols + 0] = ids.plaster;
  wall[0 * cols + 2] = ids.window;
  wall[0 * cols + 4] = ids.window;
  wall[4 * cols + 0] = ids.window;
  wall[0 * cols + 6] = null; // 門的位置
  let n = 0;
  const obj = (key, c, r, title = '', body = '', extra = {}) => ({
    id: 'o_demo_' + (n++), assetId: ids[key], c, r, name: '', dialog: { title, body }, ...extra,
  });
  return {
    map: { cols, rows, floor, wall },
    objects: [
      obj('door', 6, 0, '聯絡方式', '歡迎與我聯繫！\n\nEmail：your-name@example.com\n網站：https://example.com\n\n（在右側面板修改這段文字）'),
      obj('plant', 1, 1, '盆栽', '一盆被照顧得很好的植物，葉子綠油油的。'),
      obj('desk', 3, 1, '我的作品', '這裡可以介紹你的作品：\n\n・作品一：等角像素小鎮\n・作品二：互動式履歷網站\n・作品三：手繪角色設定集\n\n點選書桌後，可在右側面板編輯標題與內文。'),
      obj('bookshelf', 1, 3, '我的技能', '・平面設計／插畫\n・HTML、CSS、JavaScript\n・遊戲關卡設計\n・繁體中文、English'),
      obj('character', 4, 4, '關於我', '嗨！歡迎來到我的房間。\n\n點一點房間裡的家具，看看我的作品與技能吧。'),
      obj('chest', 6, 5, '寶箱', '裡面藏著一張紙條：「把你的得獎紀錄或彩蛋寫在這裡吧！」'),
      obj('lamp', 1, 6),
    ],
  };
}
