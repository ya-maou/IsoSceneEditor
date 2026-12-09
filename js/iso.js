// 等角（2:1 菱形）座標換算工具
// 世界座標：格子 (c, r) 的菱形「上頂點」位於 ((c - r) * TW/2, (c + r) * TH/2)
export const TILE_W = 64;
export const TILE_H = 32;
export const WALL_H = 64; // 示範牆面的高度（世界像素）

export function cellTop(c, r) {
  return { x: (c - r) * TILE_W / 2, y: (c + r) * TILE_H / 2 };
}

export function cellCenter(c, r) {
  const t = cellTop(c, r);
  return { x: t.x, y: t.y + TILE_H / 2 };
}

export function cellBottom(c, r) {
  const t = cellTop(c, r);
  return { x: t.x, y: t.y + TILE_H };
}

export function worldToCell(wx, wy) {
  const a = wx / (TILE_W / 2);
  const b = wy / (TILE_H / 2);
  return { c: Math.floor((a + b) / 2), r: Math.floor((b - a) / 2) };
}

export function diamondPath(ctx, c, r, inset = 0) {
  const { x, y } = cellTop(c, r);
  const hw = TILE_W / 2 - inset * 2;
  const hh = TILE_H / 2 - inset;
  const cy = y + TILE_H / 2;
  ctx.moveTo(x, cy - hh);
  ctx.lineTo(x + hw, cy);
  ctx.lineTo(x, cy + hh);
  ctx.lineTo(x - hw, cy);
  ctx.closePath();
}

export function mapBounds(cols, rows) {
  return {
    minX: -rows * TILE_W / 2,
    maxX: cols * TILE_W / 2,
    minY: -WALL_H - 16,
    maxY: (cols + rows) * TILE_H / 2,
  };
}
