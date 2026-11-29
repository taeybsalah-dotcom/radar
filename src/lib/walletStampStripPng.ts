import { zlibSync } from 'fflate';

export type StampIconKey =
  | 'car'
  | 'coffee'
  | 'scissors'
  | 'burger'
  | 'crown'
  | 'gift'
  | 'heart'
  | 'star';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ReadablePassColors {
  bgHex: string;
  fgHex: string;
  labelHex: string;
  accentHex: string;
  isDarkBg: boolean;
  labelAutoAdjusted: boolean;
  fgAutoAdjusted: boolean;
}

// ==============================================================================
// 🎨 Color Parsing & WCAG 2.1 Auto-Contrast Engine
// ==============================================================================
export function parseColorToRgb(input?: string | null, fallback: RGB = { r: 17, g: 14, b: 5 }): RGB {
  if (!input || typeof input !== 'string') return fallback;
  const s = input.trim();
  const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return {
      r: Math.min(255, Math.max(0, Number(rgbMatch[1]))),
      g: Math.min(255, Math.max(0, Number(rgbMatch[2]))),
      b: Math.min(255, Math.max(0, Number(rgbMatch[3]))),
    };
  }
  const clean = s.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return fallback;
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function channelLum(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(rgb: RGB): number {
  return 0.2126 * channelLum(rgb.r) + 0.7152 * channelLum(rgb.g) + 0.0722 * channelLum(rgb.b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function ensureReadablePassColors(
  bgInput?: string | null,
  fgInput?: string | null,
  labelInput?: string | null
): ReadablePassColors {
  const bgRgb = parseColorToRgb(bgInput, { r: 17, g: 14, b: 5 });
  const bgHex = rgbToHex(bgRgb);
  const isDarkBg = relativeLuminance(bgRgb) < 0.36;

  const rawFg = parseColorToRgb(fgInput, isDarkBg ? { r: 255, g: 255, b: 255 } : { r: 15, g: 23, b: 42 });
  let fgRgb = rawFg;
  let fgAutoAdjusted = false;
  if (contrastRatio(bgRgb, rawFg) < 5.5) {
    fgRgb = isDarkBg ? { r: 255, g: 255, b: 255 } : { r: 15, g: 23, b: 42 };
    fgAutoAdjusted = true;
  }

  const rawLabel = parseColorToRgb(labelInput, isDarkBg ? { r: 253, g: 230, b: 138 } : { r: 30, g: 41, b: 59 });
  let labelRgb = rawLabel;
  let labelAutoAdjusted = false;
  if (contrastRatio(bgRgb, rawLabel) < 4.5) {
    // High-contrast luxury gold tint on dark cards, deep slate on light cards
    labelRgb = isDarkBg ? { r: 253, g: 230, b: 138 } : { r: 30, g: 41, b: 59 };
    labelAutoAdjusted = true;
  }

  // Pick crisp golden accent for stamp tiles (fallback gold always shines nicely on dark blues/blacks)
  let accentRgb: RGB = { r: 245, g: 158, b: 11 }; // #F59E0B
  if (contrastRatio(bgRgb, rawLabel) >= 3.2 && !labelAutoAdjusted) {
    accentRgb = rawLabel;
  } else if (contrastRatio(bgRgb, accentRgb) < 3.0) {
    accentRgb = isDarkBg ? { r: 251, g: 191, b: 36 } : { r: 217, g: 119, b: 6 };
  }

  return {
    bgHex,
    fgHex: rgbToHex(fgRgb),
    labelHex: rgbToHex(labelRgb),
    accentHex: rgbToHex(accentRgb),
    isDarkBg,
    labelAutoAdjusted,
    fgAutoAdjusted,
  };
}

// ==============================================================================
// 🎯 Icon Key Resolver
// ==============================================================================
export function resolveStampIconKey(rawIcon?: string | null): StampIconKey {
  const val = (rawIcon || '').trim().toLowerCase();
  if (!val) return 'star';
  if (val === 'car' || val === 'wash' || val.includes('🚗') || val.includes('🚙') || val.includes('🏎')) return 'car';
  if (val === 'coffee' || val === 'cafe' || val.includes('☕') || val.includes('🧋') || val.includes('🍵')) return 'coffee';
  if (val === 'scissors' || val === 'barber' || val.includes('✂') || val.includes('💈')) return 'scissors';
  if (val === 'burger' || val === 'food' || val.includes('🍔') || val.includes('🍕') || val.includes('🍽') || val.includes('🍰')) return 'burger';
  if (val === 'crown' || val.includes('👑') || val.includes('💎')) return 'crown';
  if (val === 'gift' || val.includes('🎁') || val.includes('🎉')) return 'gift';
  if (val === 'heart' || val.includes('❤') || val.includes('💖') || val.includes('🌸')) return 'heart';
  return 'star';
}

// ==============================================================================
// 🧱 Pure-TS Anti-Aliased RGBA Canvas & PNG Encoder
// ==============================================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const len = data.length;
  out[0] = (len >>> 24) & 0xff;
  out[1] = (len >>> 16) & 0xff;
  out[2] = (len >>> 8) & 0xff;
  out[3] = len & 0xff;
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  const crcOff = 8 + data.length;
  out[crcOff] = (crc >>> 24) & 0xff;
  out[crcOff + 1] = (crc >>> 16) & 0xff;
  out[crcOff + 2] = (crc >>> 8) & 0xff;
  out[crcOff + 3] = crc & 0xff;
  return out;
}

function encodeRgbaToPng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // Filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const compressed = zlibSync(raw, { level: 2 });

  const ihdr = new Uint8Array(13);
  ihdr[0] = (width >>> 24) & 0xff;
  ihdr[1] = (width >>> 16) & 0xff;
  ihdr[2] = (width >>> 8) & 0xff;
  ihdr[3] = width & 0xff;
  ihdr[4] = (height >>> 24) & 0xff;
  ihdr[5] = (height >>> 16) & 0xff;
  ihdr[6] = (height >>> 8) & 0xff;
  ihdr[7] = height & 0xff;
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = pngChunk('IHDR', ihdr);
  const cIdat = pngChunk('IDAT', compressed);
  const cIend = pngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let off = 0;
  png.set(sig, off); off += sig.length;
  png.set(cIhdr, off); off += cIhdr.length;
  png.set(cIdat, off); off += cIdat.length;
  png.set(cIend, off);
  return png;
}

class RgbaCanvas {
  data: Uint8Array;
  w: number;
  h: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    if (a >= 1) {
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
      this.data[i + 3] = 255;
      return;
    }
    const inv = 1 - a;
    this.data[i] = Math.round(this.data[i] * inv + r * a);
    this.data[i + 1] = Math.round(this.data[i + 1] * inv + g * a);
    this.data[i + 2] = Math.round(this.data[i + 2] * inv + b * a);
    this.data[i + 3] = 255;
  }

  fillVerticalGradient(top: RGB, bottom: RGB) {
    for (let y = 0; y < this.h; y++) {
      const t = this.h > 1 ? y / (this.h - 1) : 0;
      const r = Math.round(top.r + (bottom.r - top.r) * t);
      const g = Math.round(top.g + (bottom.g - top.g) * t);
      const b = Math.round(top.b + (bottom.b - top.b) * t);
      let row = y * this.w * 4;
      for (let x = 0; x < this.w; x++) {
        this.data[row] = r;
        this.data[row + 1] = g;
        this.data[row + 2] = b;
        this.data[row + 3] = 255;
        row += 4;
      }
    }
  }

  private sdfRoundedRect(px: number, py: number, cx: number, cy: number, hw: number, hh: number, rad: number): number {
    const qx = Math.abs(px - cx) - Math.max(0, hw - rad);
    const qy = Math.abs(py - cy) - Math.max(0, hh - rad);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - rad;
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    topColor: RGB,
    bottomColor: RGB,
    alpha: number,
    borderColor?: { rgb: RGB; alpha: number; width: number }
  ) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const hw = w / 2;
    const hh = h / 2;
    const rad = Math.min(radius, hw, hh);
    const pad = Math.ceil((borderColor?.width || 0) + 2);
    const x0 = Math.max(0, Math.floor(x - pad));
    const y0 = Math.max(0, Math.floor(y - pad));
    const x1 = Math.min(this.w - 1, Math.ceil(x + w + pad));
    const y1 = Math.min(this.h - 1, Math.ceil(y + h + pad));

    for (let py = y0; py <= y1; py++) {
      const ty = h > 1 ? Math.min(1, Math.max(0, (py - y) / h)) : 0;
      const fr = topColor.r + (bottomColor.r - topColor.r) * ty;
      const fg = topColor.g + (bottomColor.g - topColor.g) * ty;
      const fb = topColor.b + (bottomColor.b - topColor.b) * ty;

      for (let px = x0; px <= x1; px++) {
        const d = this.sdfRoundedRect(px, py, cx, cy, hw, hh, rad);
        if (d < 1.2) {
          const fillCov = Math.min(1, Math.max(0, 0.5 - d));
          if (fillCov > 0) {
            this.blendPixel(px, py, fr, fg, fb, alpha * fillCov);
          }
          if (borderColor && borderColor.width > 0) {
            const bw = borderColor.width;
            const ringDist = Math.abs(d + bw * 0.5) - bw * 0.5;
            const ringCov = Math.min(1, Math.max(0, 0.5 - ringDist));
            if (ringCov > 0) {
              this.blendPixel(
                px,
                py,
                borderColor.rgb.r,
                borderColor.rgb.g,
                borderColor.rgb.b,
                borderColor.alpha * ringCov
              );
            }
          }
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, radius: number, rgb: RGB, alpha = 1) {
    const x0 = Math.max(0, Math.floor(cx - radius - 2));
    const y0 = Math.max(0, Math.floor(cy - radius - 2));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + radius + 2));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + radius + 2));
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      for (let px = x0; px <= x1; px++) {
        const d = Math.hypot(px - cx, dy) - radius;
        if (d < 1.0) {
          const cov = Math.min(1, Math.max(0, 0.5 - d));
          if (cov > 0) this.blendPixel(px, py, rgb.r, rgb.g, rgb.b, alpha * cov);
        }
      }
    }
  }

  drawSegment(ax: number, ay: number, bx: number, by: number, thickness: number, rgb: RGB, alpha = 1) {
    const pad = Math.ceil(thickness + 2);
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - pad));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(ax, bx) + pad));
    const y1 = Math.min(this.h - 1, Math.ceil(Math.max(ay, by) + pad));
    const vx = bx - ax;
    const vy = by - ay;
    const vLenSq = vx * vx + vy * vy || 1e-6;
    const halfT = thickness * 0.5;

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const t = Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / vLenSq));
        const dx = px - (ax + vx * t);
        const dy = py - (ay + vy * t);
        const d = Math.hypot(dx, dy) - halfT;
        if (d < 1.0) {
          const cov = Math.min(1, Math.max(0, 0.5 - d));
          if (cov > 0) this.blendPixel(px, py, rgb.r, rgb.g, rgb.b, alpha * cov);
        }
      }
    }
  }

  fillPolygon(pts: Array<[number, number]>, rgb: RGB, alpha = 1) {
    if (pts.length < 3) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const x0 = Math.max(0, Math.floor(minX - 2));
    const y0 = Math.max(0, Math.floor(minY - 2));
    const x1 = Math.min(this.w - 1, Math.ceil(maxX + 2));
    const y1 = Math.min(this.h - 1, Math.ceil(maxY + 2));
    const n = pts.length;

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        let d2 = Infinity;
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          const ex = xj - xi;
          const ey = yj - yi;
          const wx = px - xi;
          const wy = py - yi;
          const denom = ex * ex + ey * ey || 1e-6;
          const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / denom));
          const bx = wx - ex * t;
          const by = wy - ey * t;
          const distSq = bx * bx + by * by;
          if (distSq < d2) d2 = distSq;
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
        }
        const sDist = (inside ? -1 : 1) * Math.sqrt(d2);
        if (sDist < 1.0) {
          const cov = Math.min(1, Math.max(0, 0.5 - sDist));
          if (cov > 0) this.blendPixel(px, py, rgb.r, rgb.g, rgb.b, alpha * cov);
        }
      }
    }
  }
}

// Crisp 7-segment style rounded vector digits for empty stamp slots (1..12)
const DIGIT_SEGMENTS: Record<string, Array<[number, number, number, number]>> = {
  '0': [[0,0,1,0],[1,0,1,2],[1,2,0,2],[0,2,0,0]],
  '1': [[0.55,0,0.55,2],[0.2,0.35,0.55,0]],
  '2': [[0,0,1,0],[1,0,1,1],[1,1,0,1],[0,1,0,2],[0,2,1,2]],
  '3': [[0,0,1,0],[1,0,1,2],[0.15,1,1,1],[0,2,1,2]],
  '4': [[0,0,0,1],[0,1,1,1],[1,0,1,2]],
  '5': [[1,0,0,0],[0,0,0,1],[0,1,1,1],[1,1,1,2],[1,2,0,2]],
  '6': [[1,0,0,0],[0,0,0,2],[0,2,1,2],[1,2,1,1],[1,1,0,1]],
  '7': [[0,0,1,0],[1,0,0.45,2]],
  '8': [[0,0,1,0],[1,0,1,2],[1,2,0,2],[0,2,0,0],[0,1,1,1]],
  '9': [[1,2,1,0],[1,0,0,0],[0,0,0,1],[0,1,1,1],[0,2,1,2]],
};

function drawVectorNumber(canvas: RgbaCanvas, num: number, cx: number, cy: number, size: number, rgb: RGB, alpha: number) {
  const str = String(num);
  const digitW = size * 0.56;
  const digitH = size * 0.96;
  const gap = size * 0.24;
  const totalW = str.length * digitW + (str.length - 1) * gap;
  const startX = cx - totalW / 2;
  const startY = cy - digitH / 2;
  const thickness = Math.max(1.8, size * 0.16);

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const segs = DIGIT_SEGMENTS[ch];
    if (!segs) continue;
    const ox = startX + i * (digitW + gap);
    for (const [x1, y1, x2, y2] of segs) {
      canvas.drawSegment(
        ox + x1 * digitW,
        startY + (y1 / 2) * digitH,
        ox + x2 * digitW,
        startY + (y2 / 2) * digitH,
        thickness,
        rgb,
        alpha
      );
    }
  }
}

function drawStampIcon(
  canvas: RgbaCanvas,
  iconKey: StampIconKey,
  cx: number,
  cy: number,
  r: number,
  ink: RGB,
  highlight: RGB
) {
  const px = (nx: number) => cx + nx * r;
  const py = (ny: number) => cy + ny * r;

  if (iconKey === 'car') {
    // Sleek modern car silhouette facing right
    // Cabin / upper roof
    canvas.fillPolygon(
      [
        [px(-0.46), py(-0.04)],
        [px(-0.28), py(-0.44)],
        [px(0.24), py(-0.44)],
        [px(0.46), py(-0.04)],
      ],
      ink,
      1
    );
    // Main lower body chassis
    canvas.fillRoundedRect(px(-0.74), py(-0.06), r * 1.48, r * 0.44, r * 0.16, ink, ink, 1);
    // Crisp bright windows inside cabin
    canvas.fillPolygon(
      [
        [px(-0.34), py(-0.07)],
        [px(-0.21), py(-0.33)],
        [px(-0.02), py(-0.33)],
        [px(-0.02), py(-0.07)],
      ],
      highlight,
      0.92
    );
    canvas.fillPolygon(
      [
        [px(0.05), py(-0.07)],
        [px(0.05), py(-0.33)],
        [px(0.20), py(-0.33)],
        [px(0.35), py(-0.07)],
      ],
      highlight,
      0.92
    );
    // Headlight gleam on right
    canvas.fillCircle(px(0.60), py(0.10), r * 0.08, { r: 255, g: 251, b: 235 }, 0.95);
    // Wheel arches + wheels
    const wheelR = r * 0.21;
    const hubR = r * 0.095;
    canvas.fillCircle(px(-0.40), py(0.37), wheelR + r * 0.05, highlight, 1);
    canvas.fillCircle(px(0.40), py(0.37), wheelR + r * 0.05, highlight, 1);
    canvas.fillCircle(px(-0.40), py(0.37), wheelR, ink, 1);
    canvas.fillCircle(px(0.40), py(0.37), wheelR, ink, 1);
    canvas.fillCircle(px(-0.40), py(0.37), hubR, highlight, 1);
    canvas.fillCircle(px(0.40), py(0.37), hubR, highlight, 1);
    return;
  }

  if (iconKey === 'coffee') {
    // Saucer base
    canvas.drawSegment(px(-0.58), py(0.54), px(0.46), py(0.54), r * 0.13, ink, 1);
    // Cup body
    canvas.fillRoundedRect(px(-0.48), py(-0.14), r * 0.84, r * 0.62, r * 0.20, ink, ink, 1);
    // Cup handle on right
    canvas.drawSegment(px(0.36), py(-0.02), px(0.56), py(0.06), r * 0.12, ink, 1);
    canvas.drawSegment(px(0.56), py(0.06), px(0.56), py(0.22), r * 0.12, ink, 1);
    canvas.drawSegment(px(0.56), py(0.22), px(0.36), py(0.30), r * 0.12, ink, 1);
    // Steam wisps
    canvas.drawSegment(px(-0.22), py(-0.30), px(-0.14), py(-0.56), r * 0.09, ink, 0.95);
    canvas.drawSegment(px(0.06), py(-0.30), px(0.14), py(-0.58), r * 0.09, ink, 0.95);
    return;
  }

  if (iconKey === 'scissors') {
    // Crossed blades
    canvas.drawSegment(px(-0.24), py(0.22), px(0.56), py(-0.42), r * 0.14, ink, 1);
    canvas.drawSegment(px(-0.24), py(-0.22), px(0.56), py(0.42), r * 0.14, ink, 1);
    // Two circular handles
    canvas.fillCircle(px(-0.40), py(-0.34), r * 0.23, ink, 1);
    canvas.fillCircle(px(-0.40), py(0.34), r * 0.23, ink, 1);
    canvas.fillCircle(px(-0.40), py(-0.34), r * 0.11, highlight, 1);
    canvas.fillCircle(px(-0.40), py(0.34), r * 0.11, highlight, 1);
    return;
  }

  if (iconKey === 'burger') {
    // Top bun arch
    canvas.fillRoundedRect(px(-0.56), py(-0.48), r * 1.12, r * 0.42, r * 0.24, ink, ink, 1);
    // Middle patty bar
    canvas.fillRoundedRect(px(-0.62), py(0.02), r * 1.24, r * 0.19, r * 0.09, ink, ink, 1);
    // Bottom bun
    canvas.fillRoundedRect(px(-0.56), py(0.29), r * 1.12, r * 0.26, r * 0.13, ink, ink, 1);
    return;
  }

  if (iconKey === 'crown') {
    canvas.fillPolygon(
      [
        [px(-0.60), py(0.32)],
        [px(-0.64), py(-0.28)],
        [px(-0.24), py(0.04)],
        [px(0), py(-0.46)],
        [px(0.24), py(0.04)],
        [px(0.64), py(-0.28)],
        [px(0.60), py(0.32)],
      ],
      ink,
      1
    );
    canvas.fillRoundedRect(px(-0.60), py(0.38), r * 1.20, r * 0.18, r * 0.08, ink, ink, 1);
    return;
  }

  if (iconKey === 'gift') {
    // Box
    canvas.fillRoundedRect(px(-0.54), py(-0.18), r * 1.08, r * 0.74, r * 0.14, ink, ink, 1);
    // Ribbon cross cutouts
    canvas.fillRoundedRect(px(-0.09), py(-0.18), r * 0.18, r * 0.74, 2, highlight, highlight, 0.95);
    canvas.fillRoundedRect(px(-0.54), py(0.11), r * 1.08, r * 0.15, 2, highlight, highlight, 0.95);
    // Bow top loops
    canvas.drawSegment(px(0), py(-0.22), px(-0.34), py(-0.48), r * 0.14, ink, 1);
    canvas.drawSegment(px(0), py(-0.22), px(0.34), py(-0.48), r * 0.14, ink, 1);
    return;
  }

  if (iconKey === 'heart') {
    canvas.fillCircle(px(-0.26), py(-0.14), r * 0.30, ink, 1);
    canvas.fillCircle(px(0.26), py(-0.14), r * 0.30, ink, 1);
    canvas.fillPolygon(
      [
        [px(-0.54), py(-0.04)],
        [px(0.54), py(-0.04)],
        [px(0), py(0.58)],
      ],
      ink,
      1
    );
    return;
  }

  // Default: 5-pointed star
  const starPts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radScale = i % 2 === 0 ? 0.68 : 0.30;
    starPts.push([px(Math.cos(angle) * radScale), py(Math.sin(angle) * radScale)]);
  }
  canvas.fillPolygon(starPts, ink, 1);
}

function adjustRgb(rgb: RGB, delta: number): RGB {
  return {
    r: Math.min(255, Math.max(0, Math.round(rgb.r + delta))),
    g: Math.min(255, Math.max(0, Math.round(rgb.g + delta))),
    b: Math.min(255, Math.max(0, Math.round(rgb.b + delta))),
  };
}

// ==============================================================================
// 🚀 Public API: Generate Luxury Stamp Strip PNG (Used by Both Apple & Google Wallet)
// ==============================================================================
export interface GenerateStampStripOptions {
  width: number;
  height: number;
  filled: number;
  total: number;
  icon?: string | null;
  bgHex?: string | null;
  accentHex?: string | null;
}

export function generateStampStripPng(options: GenerateStampStripOptions): Uint8Array {
  const w = Math.min(1200, Math.max(200, Math.round(options.width)));
  const h = Math.min(500, Math.max(80, Math.round(options.height)));
  const total = Math.min(12, Math.max(2, Math.round(options.total || 5)));
  const filled = Math.min(total, Math.max(0, Math.round(options.filled || 0)));
  const iconKey = resolveStampIconKey(options.icon);

  const bgBase = parseColorToRgb(options.bgHex, { r: 13, g: 47, b: 125 });
  const isDarkBg = relativeLuminance(bgBase) < 0.36;

  const topBg = isDarkBg ? adjustRgb(bgBase, 6) : adjustRgb(bgBase, -4);
  const botBg = isDarkBg ? adjustRgb(bgBase, -16) : adjustRgb(bgBase, -18);

  const accentBase = parseColorToRgb(options.accentHex, { r: 245, g: 158, b: 11 });
  const tileTop = adjustRgb(accentBase, 18);
  const tileBot = adjustRgb(accentBase, -14);
  const tileInk: RGB = relativeLuminance(accentBase) > 0.35 ? { r: 15, g: 23, b: 42 } : { r: 255, g: 255, b: 255 };

  const canvas = new RgbaCanvas(w, h);
  canvas.fillVerticalGradient(topBg, botBg);

  // Subtle luminous glass container framing all stamps cleanly
  const outerPadX = Math.round(w * 0.04);
  const outerPadY = Math.round(h * 0.11);
  const panelRgb: RGB = isDarkBg ? { r: 255, g: 255, b: 255 } : { r: 15, g: 23, b: 42 };
  canvas.fillRoundedRect(
    outerPadX,
    outerPadY,
    w - outerPadX * 2,
    h - outerPadY * 2,
    Math.round(h * 0.14),
    panelRgb,
    panelRgb,
    isDarkBg ? 0.09 : 0.06,
    { rgb: panelRgb, alpha: isDarkBg ? 0.18 : 0.14, width: Math.max(1.2, h * 0.006) }
  );

  // Responsive 1-row (<=6) or 2-row (7..12) centered tile grid
  const rows = total > 6 ? 2 : 1;
  const cols = rows === 1 ? total : Math.ceil(total / 2);

  const innerPadX = Math.round(w * 0.08);
  const innerPadY = Math.round(h * 0.19);
  const availW = w - innerPadX * 2;
  const availH = h - innerPadY * 2;

  const gapRatio = 0.24;
  const maxTileByW = availW / (cols + (cols - 1) * gapRatio);
  const maxTileByH = availH / (rows + (rows - 1) * gapRatio);
  const tileSize = Math.min(maxTileByW, maxTileByH);
  const gap = tileSize * gapRatio;

  const emptyInk: RGB = isDarkBg ? { r: 255, g: 255, b: 255 } : { r: 15, g: 23, b: 42 };

  for (let row = 0; row < rows; row++) {
    const itemsInRow = row === 0 ? (rows === 1 ? total : cols) : total - cols;
    const rowW = itemsInRow * tileSize + (itemsInRow - 1) * gap;
    const totalGridH = rows * tileSize + (rows - 1) * gap;
    const rowStartX = (w - rowW) / 2;
    const rowStartY = (h - totalGridH) / 2 + row * (tileSize + gap);

    for (let col = 0; col < itemsInRow; col++) {
      // Right-to-left visual progression matching Arabic card UI
      const idx = (row === 0 ? 0 : cols) + col;
      const rtlCol = itemsInRow - 1 - col;
      const tx = rowStartX + rtlCol * (tileSize + gap);
      const ty = rowStartY;
      const isFilled = idx < filled;
      const isRewardSlot = idx === total - 1;

      if (isFilled) {
        // Soft golden halo behind filled stamp
        canvas.fillCircle(tx + tileSize / 2, ty + tileSize / 2, tileSize * 0.56, accentBase, 0.16);
        canvas.fillRoundedRect(
          tx,
          ty,
          tileSize,
          tileSize,
          tileSize * 0.28,
          tileTop,
          tileBot,
          1,
          { rgb: { r: 255, g: 255, b: 255 }, alpha: 0.45, width: Math.max(1.2, tileSize * 0.025) }
        );
        drawStampIcon(
          canvas,
          iconKey,
          tx + tileSize / 2,
          ty + tileSize / 2,
          tileSize * 0.34,
          tileInk,
          tileTop
        );
      } else {
        canvas.fillRoundedRect(
          tx,
          ty,
          tileSize,
          tileSize,
          tileSize * 0.28,
          emptyInk,
          emptyInk,
          isDarkBg ? 0.12 : 0.08,
          {
            rgb: isRewardSlot ? accentBase : emptyInk,
            alpha: isRewardSlot ? 0.7 : isDarkBg ? 0.36 : 0.28,
            width: Math.max(1.4, tileSize * 0.03),
          }
        );
        drawVectorNumber(
          canvas,
          idx + 1,
          tx + tileSize / 2,
          ty + tileSize / 2,
          tileSize * 0.36,
          isRewardSlot ? accentBase : emptyInk,
          isRewardSlot ? 0.95 : 0.65
        );
      }
    }
  }

  return encodeRgbaToPng(canvas.data, w, h);
}

export function buildStampStripPublicUrl(params: {
  origin?: string;
  filled: number;
  total: number;
  icon?: string | null;
  bgHex?: string | null;
  accentHex?: string | null;
  version?: string | number;
}): string {
  const base = (params.origin || 'https://sdeemalathr.com').replace(/\/$/, '');
  const iconKey = resolveStampIconKey(params.icon);
  const bg = parseColorToRgb(params.bgHex, { r: 13, g: 47, b: 125 });
  const accent = parseColorToRgb(params.accentHex, { r: 245, g: 158, b: 11 });
  const bgClean = rgbToHex(bg).replace('#', '');
  const accentClean = rgbToHex(accent).replace('#', '');
  const v = params.version !== undefined ? `&v=${encodeURIComponent(String(params.version))}` : '';
  return `${base}/api/wallet/stamp-strip?filled=${Math.max(0, Math.round(params.filled))}&total=${Math.min(12, Math.max(2, Math.round(params.total)))}&icon=${encodeURIComponent(iconKey)}&bg=${bgClean}&accent=${accentClean}${v}`;
}
