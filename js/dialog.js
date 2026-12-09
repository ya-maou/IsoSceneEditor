// RPG 風格對話框：顯示、關閉、拖曳與縮放版面
export const DEFAULT_LAYOUT = {
  x: 0.5, y: 0.92,          // 位置（0~1，相對於可移動範圍）
  w: 560, h: 200,           // 大小（px）
  closeShow: true,
  closeText: '關閉',
  closePos: 'top-right',    // top-right | bottom-right
  closeOnOutside: true,
  closeOnEsc: true,
  theme: 'dark',            // dark | light | parchment
};

export class DialogBox {
  constructor(stage, { getLayout, onLayoutChange }) {
    this.stage = stage;
    this.getLayout = getLayout;
    this.onLayoutChange = onLayoutChange;
    this.el = document.getElementById('dialog');
    this.titleEl = this.el.querySelector('.dlg-title');
    this.bodyEl = this.el.querySelector('.dlg-body');
    this.closeTop = this.el.querySelector('.dlg-close-top');
    this.closeBottom = this.el.querySelector('.dlg-close-bottom');
    this.resizeEl = this.el.querySelector('.dlg-resize');
    this.layoutEditing = false;
    this.isOpen = false;

    for (const b of [this.closeTop, this.closeBottom]) {
      b.addEventListener('click', e => { e.stopPropagation(); if (!this.layoutEditing) this.close(); });
    }
    this.el.addEventListener('pointerdown', e => this.onPointerDown(e));
    new ResizeObserver(() => this.applyLayout()).observe(stage);
  }

  open(title, body) {
    this.titleEl.textContent = title || '';
    this.titleEl.hidden = !title;
    renderBody(this.bodyEl, body || '');
    this.el.hidden = false;
    this.isOpen = true;
    this.el.classList.remove('pop'); void this.el.offsetWidth; this.el.classList.add('pop');
    this.applyLayout();
  }

  close() {
    this.el.hidden = true;
    this.isOpen = false;
  }

  setLayoutEditing(on, sample) {
    this.layoutEditing = on;
    this.el.classList.toggle('layout-edit', on);
    if (on) this.open(sample?.title || '對話框標題', sample?.body || '拖曳對話框可移動位置，拖曳右下角可調整大小。\n這段文字只是預覽內容。');
    else this.close();
  }

  applyLayout() {
    const L = this.getLayout();
    const sw = this.stage.clientWidth, sh = this.stage.clientHeight;
    const w = Math.max(220, Math.min(L.w, sw - 16));
    const h = Math.max(110, Math.min(L.h, sh - 16));
    const left = 8 + L.x * Math.max(0, sw - w - 16);
    const top = 8 + L.y * Math.max(0, sh - h - 16);
    Object.assign(this.el.style, { width: w + 'px', height: h + 'px', left: left + 'px', top: top + 'px' });
    this.el.dataset.theme = L.theme || 'dark';
    const showClose = L.closeShow;
    this.closeTop.hidden = !(showClose && L.closePos === 'top-right');
    this.closeBottom.hidden = !(showClose && L.closePos === 'bottom-right');
    this.closeTop.textContent = L.closeText || '×';
    this.closeBottom.textContent = L.closeText || '關閉';
  }

  onPointerDown(e) {
    if (!this.layoutEditing || e.button !== 0) return;
    if (e.target.closest('button')) return;
    e.preventDefault();
    const L = this.getLayout();
    const sw = this.stage.clientWidth, sh = this.stage.clientHeight;
    const rect = this.el.getBoundingClientRect();
    const resizing = e.target === this.resizeEl;
    const sx = e.clientX, sy = e.clientY;
    const startLeft = rect.left - this.stage.getBoundingClientRect().left;
    const startTop = rect.top - this.stage.getBoundingClientRect().top;
    const startW = rect.width, startH = rect.height;
    this.el.setPointerCapture(e.pointerId);
    const move = ev => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (resizing) {
        L.w = Math.round(Math.max(220, Math.min(startW + dx, sw - startLeft - 8)));
        L.h = Math.round(Math.max(110, Math.min(startH + dy, sh - startTop - 8)));
        // 維持左上角位置
        const w = Math.min(L.w, sw - 16), h = Math.min(L.h, sh - 16);
        L.x = sw - w - 16 > 0 ? clamp01((startLeft - 8) / (sw - w - 16)) : 0;
        L.y = sh - h - 16 > 0 ? clamp01((startTop - 8) / (sh - h - 16)) : 0;
      } else {
        const w = rect.width, h = rect.height;
        L.x = sw - w - 16 > 0 ? clamp01((startLeft + dx - 8) / (sw - w - 16)) : 0;
        L.y = sh - h - 16 > 0 ? clamp01((startTop + dy - 8) / (sh - h - 16)) : 0;
      }
      this.applyLayout();
    };
    const upFn = () => {
      this.el.removeEventListener('pointermove', move);
      this.el.removeEventListener('pointerup', upFn);
      this.el.removeEventListener('pointercancel', upFn);
      this.onLayoutChange();
    };
    this.el.addEventListener('pointermove', move);
    this.el.addEventListener('pointerup', upFn);
    this.el.addEventListener('pointercancel', upFn);
  }
}

const clamp01 = v => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;

// 內文：純文字 + 自動連結網址（不解析 HTML，避免注入）
function renderBody(el, text) {
  el.textContent = '';
  const re = /(https?:\/\/[^\s<>"']+)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    const a = document.createElement('a');
    a.href = m[1]; a.textContent = m[1]; a.target = '_blank'; a.rel = 'noopener noreferrer';
    el.appendChild(a);
    last = m.index + m[1].length;
  }
  if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}
