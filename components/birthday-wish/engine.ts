/**
 * Birthday wish — canvas engine.
 *
 * A black screen that wakes up tap by tap:
 *   1. First taps   → small monochrome wisps and a soft "pop" (the circus before it opens).
 *   2. Middle taps  → each tap brings a new colour "flavour" that swirls in petal / spiral
 *                     shapes, mixing with the previous flavour and stirring older swirls.
 *   3. Later taps   → fireflies start to drift around the screen.
 *   4. Final tap    → (default 'swirl' reveal) a swirl travels across the name from left
 *                     to right, looping as it goes, and the name appears wherever it passed.
 *                     Other reveals are kept as options: see `reveal` below.
 *
 * Framework-agnostic: give it two stacked canvases (fx below, sign above).
 * No dependencies.
 */

export interface WishBox {
  top: number;
  bottom: number;
  height: number;
}

export interface WishOptions {
  /** The text the lights resolve into (usually the person's name). */
  name: string;
  /** Number of taps before the reveal. Default 7. */
  taps?: number;
  /** Canvas font-family for the name, e.g. '"Instrument Serif", serif'. */
  fontFamily?: string;
  /** Font style for the name. Default 'italic 400'. */
  fontStyle?: string;
  /** Colour "flavours" (hex). Each coloured tap picks the next one. */
  palette?: string[];
  /**
   * How the name appears on the final tap.
   *  - 'lights': fireflies and new lights glide in and resolve into the name.
   *  - 'write':  the swirls are pulled into the letters, then each letter's outline
   *              is traced in a swirl colour and fills in, one after another.
   */
  /*  - 'strands': strands leave the swirls, comb into the letters and turn ivory.
   *  - 'paint':   the name is hidden from the start; swirls passing over it uncover
   *               it in ivory light, and the final tap sweeps the rest into view.
   */
  /*  - 'soft':    the swirls play out and fade; the name appears softly, left to right.
   */
  /*  - 'swirl':   a swirl travels across the name left to right, looping as it goes,
   *               and the name appears wherever it has passed.
   */
  reveal?: 'lights' | 'write' | 'strands' | 'paint' | 'soft' | 'swirl';
  /** Drawing on a light background (paper): strands blend like ink, no glows. */
  light?: boolean;
  /** Ink colour for the first, colourless taps and sparks on a light background. */
  inkColor?: string;
  /** How the name is coloured: warm ivory glow (default) or gold foil with a passing shine. */
  nameStyle?: 'glow' | 'gold';
  /** Skip the motion and show the finished sign. */
  reducedMotion?: boolean;
  onTap?: (count: number, total: number) => void;
  /** Fires when the name starts glowing. Box is in CSS px from the top of the canvas. */
  onReveal?: (box: WishBox) => void;
}

export interface WishEngine {
  tap(x: number, y: number): void;
  resize(): void;
  reset(): void;
  destroy(): void;
}

type RGB = { r: number; g: number; b: number };

interface Swirl {
  cx: number; cy: number;
  r: number; th: number; w: number; dr: number;
  k: number; wob: number; ph: number;
  ox: number; oy: number; ovx: number; ovy: number;
  px: number; py: number;
  /** Recent positions (x,y pairs) — the visible ribbon tail. */
  hist: Float32Array; hn: number; hi: number;
  age: number; life: number;
  c: RGB; a: number; lw: number;
  /** Set when the strand is being pulled into the name. */
  st?: { x0: number; y0: number; tx: number; ty: number; t0: number; dur: number; a0: number };
  /** Follows the travelling vortex ('swirl' reveal) instead of staying where it was born. */
  fol?: boolean;
}

interface Glyph { ch: string; x: number; c: RGB }
interface Hair {
  sx: number; sy: number; tx: number; ty: number; bx: number; by: number;
  delay: number; dur: number; ang: number; len: number; c0: RGB; c1: RGB; ph: number;
}

interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; c: RGB }
interface Glow { x: number; y: number; rad: number; age: number; life: number; c: RGB; a: number }
interface Firefly { x: number; y: number; vx: number; vy: number; ph: number; size: number; c: RGB; born: number }
interface Dot {
  sx: number; sy: number; tx: number; ty: number;
  bx: number; by: number; // bend (control-point offset)
  delay: number; dur: number;
  x: number; y: number;
  arrived: boolean; arrivedAt: number;
  c: RGB; size: number; ph: number;
}

// Bold, flat colours (after the anime.js fireworks demo): red, mint, blue, pale yellow.
const DEFAULT_PALETTE = ['#ff324a', '#31ffa6', '#206eff', '#ffff99'];
const IVORY: RGB = { r: 246, g: 238, b: 224 };
const TAU = Math.PI * 2;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const rgba = (c: RGB, a: number) => `rgba(${c.r | 0},${c.g | 0},${c.b | 0},${a.toFixed(3)})`;
const mix = (a: RGB, b: RGB, t: number): RGB => ({ r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) });

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Cheap smooth flow field: returns an angle. */
function flow(x: number, y: number, t: number) {
  return (Math.sin(x * 0.0042 + t * 0.31) + Math.cos(y * 0.0051 - t * 0.23) + Math.sin((x + y) * 0.0023 + t * 0.17)) * Math.PI;
}

export function createWishEngine(fx: HTMLCanvasElement, sign: HTMLCanvasElement, opts: WishOptions): WishEngine {
  const fxc = fx.getContext('2d')!;
  const sgc = sign.getContext('2d')!;
  const total = Math.max(2, Math.round(opts.taps ?? 7));
  const family = opts.fontFamily ?? '"Instrument Serif", Georgia, serif';
  const fontStyle = opts.fontStyle ?? 'italic 400';
  const palette = (opts.palette?.length ? opts.palette : DEFAULT_PALETTE).map(hexToRgb);
  const monoTaps = Math.max(1, Math.round(total * 0.28));
  const mode = opts.reveal ?? 'swirl';
  const LIGHT = !!opts.light;
  const INK: RGB = hexToRgb(opts.inkColor ?? '#26314f');
  const GOLD = opts.nameStyle === 'gold';
  const BASE = LIGHT ? INK : IVORY; // colour of the first, colourless taps

  let W = 0, H = 0, dpr = 1, s = 1, q = 1;
  let swirls: Swirl[] = [];
  let sparks: Spark[] = [];
  let glows: Glow[] = [];
  let flies: Firefly[] = [];
  let dots: Dot[] = [];
  let taps = 0;
  let flavourIndex = 0;
  let lastFlavour: RGB | null = null;
  let phase: 'play' | 'forming' | 'revealed' = 'play';
  let formStart = 0, formEnd = 0, revealStart = 0;
  let nameFont = '', nameY = 0, nameSize = 100, box: WishBox = { top: 0, bottom: 0, height: 0 };
  // 'write' mode timeline
  let glyphs: Glyph[] = [];
  let writeStart = 0, stagger = 0.25, flyFade = 0;
  const DRAW = 1.6, FILL_DELAY = 1.0, FILL = 1.0;
  // 'strands' mode
  let hairs: Hair[] = [];
  let hairGap = 4, hairW = 1.5, nameW = 100;
  // 'paint' mode: mask of where light has passed, the lit name, and a scratch canvas
  let mask: HTMLCanvasElement | null = null, nameLayer: HTMLCanvasElement | null = null, scratch: HTMLCanvasElement | null = null;
  let paintReady = false;
  let sweep: { x: number; y: number; t0: number; R: number } | null = null;
  let lastTap = { x: 0, y: 0 };
  let softStart = 0;
  let vortex: {
    t0: number; dur: number; x0: number; x1: number; y: number; R: number; spin: number;
    x: number; y2: number; acc: number; done: boolean;
    /** Where the light brush last landed, and the path length left over from it. */
    bx: number; by: number; bacc: number;
  } | null = null;
  const SOFT = 2.6;
  const WARM: RGB = { r: 255, g: 214, b: 168 };
  let time = 0, last = performance.now(), idle = 0;
  let raf = 0, alive = true;
  const sprites = new Map<string, HTMLCanvasElement>();

  // ---------- setup ----------

  function resize() {
    const rect = fx.getBoundingClientRect();
    W = Math.max(1, rect.width);
    H = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const cv of [fx, sign]) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    fxc.setTransform(dpr, 0, 0, dpr, 0, 0);
    sgc.setTransform(dpr, 0, 0, dpr, 0, 0);
    s = clamp(Math.min(W, H) / 800, 0.55, 1.4);
    q = clamp((W * H) / (1440 * 900), 0.45, 1);
    if (phase !== 'play') {
      // Re-lay the sign for the new size, keeping it finished.
      layoutName(true);
    } else if (mode === 'paint' && paintReady) {
      layoutName(false);
    }
  }

  function sized(cv: HTMLCanvasElement | null) {
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (!cv) { cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; }
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return cv;
  }

  /** 'paint': render the lit name once; keep (and rescale) the mask of where light has been. */
  function buildPaintLayers() {
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (mask && (mask.width !== w || mask.height !== h)) {
      const old = mask;
      mask = document.createElement('canvas');
      mask.width = w; mask.height = h;
      mask.getContext('2d')!.drawImage(old, 0, 0, w, h);
    }
    mask = sized(mask);
    nameLayer = sized(nameLayer);
    scratch = sized(scratch);
    const nc = nameLayer.getContext('2d')!;
    nc.setTransform(1, 0, 0, 1, 0, 0);
    nc.clearRect(0, 0, w, h);
    nc.setTransform(dpr, 0, 0, dpr, 0, 0);
    nc.font = nameFont;
    nc.textAlign = 'center';
    nc.textBaseline = 'alphabetic';
    if (GOLD) {
      // Gold foil: a vertical metallic gradient with a soft shadow beneath.
      const gr = nc.createLinearGradient(0, box.top, 0, box.bottom);
      gr.addColorStop(0, '#7a5520');
      gr.addColorStop(0.32, '#c9a14e');
      gr.addColorStop(0.5, '#f1d58c');
      gr.addColorStop(0.68, '#c49a4a');
      gr.addColorStop(1, '#6e4c1c');
      nc.shadowColor = LIGHT ? 'rgba(90,60,20,0.28)' : 'rgba(255,200,120,0.35)';
      nc.shadowBlur = (LIGHT ? 3 : 18) * s;
      nc.shadowOffsetY = LIGHT ? 1.5 * s : 0;
      nc.fillStyle = gr;
    } else {
      nc.shadowColor = rgba({ r: 255, g: 196, b: 140 }, 0.55);
      nc.shadowBlur = 28 * s;
      nc.fillStyle = rgba(IVORY, 0.95);
    }
    nc.fillText(opts.name, W / 2, nameY);
    nc.shadowOffsetY = 0;
    const mc = mask.getContext('2d')!;
    mc.setTransform(dpr, 0, 0, dpr, 0, 0);
    mc.lineCap = 'round';
    paintReady = true;
  }

  function sprite(c: RGB) {
    const key = `${c.r | 0},${c.g | 0},${c.b | 0}`;
    let cv = sprites.get(key);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, rgba(mix(c, IVORY, 0.6), 1));
      grad.addColorStop(0.12, rgba(c, 0.85));
      grad.addColorStop(0.35, rgba(c, 0.22));
      grad.addColorStop(1, rgba(c, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      sprites.set(key, cv);
    }
    return cv;
  }

  // ---------- taps ----------

  function stir(x: number, y: number, strength: number) {
    const R = 220 * s;
    for (const p of swirls) {
      const px = p.px - x, py = p.py - y;
      const d = Math.hypot(px, py) + 1;
      if (d > R) continue;
      const imp = strength * (1 - d / R);
      p.ovx += (-py / d) * imp;
      p.ovy += (px / d) * imp;
    }
  }

  function pop(x: number, y: number, n: number, c: RGB = BASE) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), v = rand(30, 110) * s;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20 * s, age: 0, life: rand(0.35, 0.8), c });
    }
  }

  function burst(x: number, y: number, L: number, mono: boolean) {
    let main: RGB, prev: RGB | null = null;
    if (mono) {
      main = BASE;
    } else {
      main = palette[flavourIndex % palette.length];
      prev = lastFlavour;
      lastFlavour = main;
      flavourIndex++;
    }

    const count = Math.round(lerp(6, 50, L ** 1.3) * q) + 4;
    const k = 1 + Math.floor(Math.random() * 3);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const ph = rand(0, TAU);
    const counter = L > 0.55;

    for (let i = 0; i < count; i++) {
      let c = main;
      if (mono) c = mix(BASE, LIGHT ? { r: 140, g: 143, b: 154 } : { r: 150, g: 150, b: 150 }, Math.random() * 0.6);
      else if (prev) {
        const roll = Math.random();
        if (roll < 0.25) c = prev;
        else if (roll < 0.42) c = mix(main, prev, 0.5);
      }
      // colours stay flat and solid
      const sign = counter && i % 2 ? -dir : dir;
      swirls.push({
        cx: x, cy: y,
        r: rand(0, 6) * s,
        th: rand(0, TAU),
        w: sign * rand(0.7, 1.6) * (1 + L * 0.5),
        dr: rand(30, 60 + 170 * L) * s,
        k, wob: rand(0, 6 + 22 * L) * s, ph,
        ox: 0, oy: 0, ovx: 0, ovy: 0,
        px: x, py: y,
        hist: new Float32Array(2 * Math.round(lerp(22, 46, L) * rand(0.8, 1.2))), hn: 0, hi: 0,
        age: 0, life: rand(0.9, 1.2) * lerp(1.4, 3.6, L),
        c, a: rand(0.9, 1), lw: lerp(3, 7, L) * rand(0.7, 1.15),
      });
    }

    glows.push({ x, y, rad: lerp(26, 170, L) * s, age: 0, life: lerp(0.5, 1.4, L), c: mono ? BASE : main, a: lerp(0.07, 0.2, L) });
    pop(x, y, Math.round(3 + 7 * L));
    stir(x, y, 80 * s * (0.4 + L));

    if (swirls.length > 1100) swirls.splice(0, swirls.length - 1100);
  }

  function addFireflies(n: number) {
    for (let i = 0; i < n && flies.length < 70; i++) {
      const c = LIGHT ? palette[Math.floor(Math.random() * palette.length)]
        : Math.random() < 0.55 ? IVORY : mix(palette[Math.floor(Math.random() * palette.length)], IVORY, 0.35);
      flies.push({
        x: rand(0.05, 0.95) * W, y: rand(0.08, 0.92) * H,
        vx: 0, vy: 0, ph: rand(0, TAU), size: rand(1, 2.2) * s * 6, c, born: time,
      });
    }
  }

  function tap(x: number, y: number) {
    if (!alive) return;
    idle = 0;
    if (opts.reducedMotion) {
      glows.push({ x, y, rad: 90 * s, age: 0, life: 0.8, c: IVORY, a: 0.12 });
      return;
    }
    if (phase !== 'play') {
      // After the reveal, taps still make gentle swirls.
      burst(x, y, 0.5, false);
      return;
    }
    taps++;
    lastTap = { x, y };
    opts.onTap?.(taps, total);
    const L = taps / total;
    const mono = taps <= monoTaps;
    burst(x, y, L, mono);
    if (L >= 0.4) addFireflies(Math.round(lerp(5, 16, L) * Math.max(q, 0.7)));
    if (taps >= total) beginForming();
  }

  // ---------- the sign ----------

  function layoutName(finished: boolean) {
    // Fit the name on one line.
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(W));
    off.height = Math.max(1, Math.round(H));
    const g = off.getContext('2d', { willReadFrequently: true })!;
    g.font = `${fontStyle} 100px ${family}`;
    const w100 = g.measureText(opts.name).width || 100;
    const size = Math.min(H * 0.24, ((W * (W < 600 ? 0.86 : 0.74)) / w100) * 100, 230);
    nameSize = size;
    nameFont = `${fontStyle} ${size.toFixed(1)}px ${family}`;
    g.font = nameFont;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const m = g.measureText(opts.name);
    const asc = m.actualBoundingBoxAscent || size * 0.7;
    const desc = m.actualBoundingBoxDescent || size * 0.2;
    nameY = H * 0.47 + (asc - desc) / 2;
    box = { top: nameY - asc, bottom: nameY + desc, height: asc + desc };
    g.fillStyle = '#fff';
    g.fillText(opts.name, W / 2, nameY);

    // Per-letter positions (left-aligned from the centred start), for 'write'.
    const startX = W / 2 - m.width / 2;
    // Letters are traced in ivory light; the colours stay in the swirls.
    glyphs = Array.from(opts.name).map((ch, i, arr) => {
      const x = startX + g.measureText(arr.slice(0, i).join('')).width;
      return { ch, x, c: IVORY };
    });

    // Sample points inside the letters, widening the grid until the count fits.
    const data = g.getImageData(0, 0, off.width, off.height).data;
    nameW = m.width;
    const maxDots = Math.round(mode === 'strands' ? lerp(520, 1250, q) : lerp(380, 950, q));
    let gap = Math.max(3, size / (mode === 'strands' ? 32 : 26));
    let pts: { x: number; y: number }[] = [];
    for (let tries = 0; tries < 8; tries++) {
      pts = [];
      const g2 = Math.round(gap);
      for (let y = Math.max(0, Math.floor(box.top) - 2); y < Math.min(off.height, box.bottom + 4); y += g2) {
        for (let x = (y / g2) % 2 ? g2 / 2 : 0; x < off.width; x += g2) {
          const xi = x | 0;
          if (data[(y * off.width + xi) * 4 + 3] > 140) pts.push({ x: xi + rand(-0.6, 0.6), y: y + rand(-0.6, 0.6) });
        }
      }
      if (pts.length <= maxDots) break;
      gap *= 1.15;
    }
    // Shuffle so the letters resolve in a random order.
    for (let i = pts.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pts[i], pts[j]] = [pts[j], pts[i]];
    }

    if (mode === 'strands') {
      dots = [];
      hairGap = gap;
      hairW = clamp(gap * 0.4, 1.1, 3.2);
      if (finished) {
        hairs = pts.map((p) => makeHair(p, true));
        flies = [];
        opts.onReveal?.(box);
      }
      return pts;
    }

    if (mode === 'swirl') {
      dots = [];
      buildPaintLayers();
      if (finished && mask) {
        const mc = mask.getContext('2d')!;
        mc.fillStyle = '#fff';
        mc.fillRect(0, 0, W, H);
        vortex = null;
        flies = [];
        opts.onReveal?.(box);
      }
      return pts;
    }

    if (mode === 'soft') {
      dots = [];
      buildPaintLayers(); // only the name layer and scratch canvas are used
      if (finished) {
        softStart = time - 100;
        flies = [];
        opts.onReveal?.(box);
      }
      return pts;
    }

    if (mode === 'paint') {
      dots = [];
      buildPaintLayers();
      if (finished && mask) {
        const mc = mask.getContext('2d')!;
        mc.fillStyle = '#fff';
        mc.fillRect(0, 0, W, H);
        flies = [];
        opts.onReveal?.(box);
      }
      return pts;
    }

    if (mode === 'write') {
      dots = [];
      if (finished) {
        writeStart = time - 100;
        flies = [];
        opts.onReveal?.(box);
      }
      return pts;
    }

    const dotSize = clamp(gap * 0.9, 2.6, 6) * 2.2;
    const now = time;
    dots = pts.map((p, i) => {
      let sx: number, sy: number;
      const fly = flies[i];
      if (fly) {
        sx = fly.x; sy = fly.y;
      } else {
        const a = rand(0, TAU), r = rand(40, 280) * s;
        sx = p.x + Math.cos(a) * r; sy = p.y + Math.sin(a) * r;
      }
      const dx = p.x - sx, dy = p.y - sy, d = Math.hypot(dx, dy) + 1;
      const bend = rand(-0.45, 0.45) * d;
      const c = Math.random() < 0.7 ? IVORY : mix(palette[i % palette.length], IVORY, 0.45);
      return {
        sx, sy, tx: p.x, ty: p.y,
        bx: (-dy / d) * bend, by: (dx / d) * bend,
        delay: fly ? rand(0, 0.5) : rand(0.15, 1.9),
        dur: rand(1.1, 2.1),
        x: finished ? p.x : sx, y: finished ? p.y : sy,
        arrived: finished, arrivedAt: finished ? now - 10 : 0,
        c, size: dotSize * rand(0.75, 1.15), ph: rand(0, TAU),
      };
    });
    if (finished) {
      flies = [];
      opts.onReveal?.(box);
    }
    return pts;
  }

  function makeHair(p: { x: number; y: number }, done: boolean): Hair {
    const src = !done && swirls.length ? swirls[Math.floor(Math.random() * swirls.length)] : null;
    let sx: number, sy: number;
    if (src) { sx = src.px; sy = src.py; }
    else { const a = rand(0, TAU), r = rand(60, 300) * s; sx = p.x + Math.cos(a) * r; sy = p.y + Math.sin(a) * r; }
    const dx = p.x - sx, dy = p.y - sy, d = Math.hypot(dx, dy) + 1;
    const bend = rand(-0.5, 0.5) * d;
    const rel = clamp((p.x - (W / 2 - nameW / 2)) / Math.max(1, nameW), 0, 1);
    return {
      sx, sy, tx: p.x, ty: p.y, bx: (-dy / d) * bend, by: (dx / d) * bend,
      delay: done ? -100 : rand(0, 0.6) + rel * 1.0,
      dur: rand(1.0, 1.7),
      ang: -Math.PI / 2 + 0.24 + rand(-0.42, 0.42),
      len: hairGap * rand(1.8, 2.9),
      c0: src ? src.c : palette[Math.floor(Math.random() * palette.length)],
      c1: mix(IVORY, WARM, rand(0, 0.45)),
      ph: rand(0, TAU),
    };
  }

  /** Pull every live strand into a point on the letters, where it fades. */
  function pullSwirls(pts: { x: number; y: number }[]) {
    for (const p of swirls) {
      const t = pts[Math.floor(Math.random() * pts.length)] ?? { x: W / 2, y: nameY };
      const f = p.age / p.life;
      p.st = {
        x0: p.cx, y0: p.cy, tx: t.x, ty: t.y, t0: time + rand(0, 0.25), dur: rand(0.9, 1.6),
        a0: Math.sin(Math.PI * f) ** 1.1 * p.a,
      };
      p.life = p.age + 30; // the settle timeline decides when it fades
    }
  }

  async function beginForming() {
    phase = 'forming';
    try {
      await (document as any).fonts?.load?.(`${fontStyle} 100px ${family}`, opts.name);
    } catch { /* fall back to whatever is loaded */ }
    if (!alive) return;
    const pts = layoutName(false);
    formStart = time;
    if (mode === 'strands') {
      hairs = pts.map((p) => makeHair(p, false)); // before pulling, so hairs leave from the swirls
      pullSwirls(pts);
      flyFade = time;
      formEnd = time + Math.max(0, ...hairs.map((h) => h.delay + h.dur)) + 0.1;
      return;
    }
    if (mode === 'swirl') {
      for (const p of swirls) p.life = Math.min(p.life, p.age + rand(1.2, 1.8));
      flyFade = time;
      const h = box.height;
      const R0 = h * 0.32;
      const t0 = time + 0.6;
      const spin = (Math.random() < 0.5 ? -1 : 1) * 5.2;
      const x0 = W / 2 - nameW / 2 - R0;
      const yc = (box.top + box.bottom) / 2;
      vortex = {
        t0, dur: clamp(nameW / (210 * s), 3.2, 5),
        x0, x1: W / 2 + nameW / 2 + R0,
        y: yc, R: R0, spin,
        x: 0, y2: 0, acc: 0, done: false,
        bx: x0 + Math.cos(t0 * spin) * R0, by: yc + Math.sin(t0 * spin) * R0 * 0.85, bacc: 0,
      };
      formEnd = t0;
      return;
    }
    if (mode === 'soft') {
      // Let the swirls finish a little sooner so they clear before the name arrives.
      for (const p of swirls) p.life = Math.min(p.life, p.age + rand(1.4, 2.0));
      flyFade = time;
      softStart = time + 0.9;
      formEnd = softStart;
      return;
    }
    if (mode === 'paint') {
      const l = W / 2 - nameW / 2, r = W / 2 + nameW / 2;
      const far = Math.max(
        Math.hypot(lastTap.x - l, lastTap.y - box.top), Math.hypot(lastTap.x - r, lastTap.y - box.top),
        Math.hypot(lastTap.x - l, lastTap.y - box.bottom), Math.hypot(lastTap.x - r, lastTap.y - box.bottom),
      );
      sweep = { x: lastTap.x, y: lastTap.y, t0: time + 0.2, R: far * 1.12 + 60 * s };
      flyFade = time;
      formEnd = time + 2.9;
      return;
    }
    if (mode === 'write') {
      pullSwirls(pts);
      flyFade = time;
      const n = Math.max(1, glyphs.length);
      stagger = Math.min(0.3, 2.4 / n);
      writeStart = time + 0.9;
      formEnd = writeStart + (n - 1) * stagger + FILL_DELAY;
      return;
    }
    formEnd = formStart + Math.max(0, ...dots.map((d) => d.delay + d.dur)) + 0.25;
    flies = [];
  }

  // ---------- frame ----------

  function frame(now: number) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    idle += dt;

    // fx layer: cleared every frame; tails come from each particle's history.
    fxc.globalCompositeOperation = 'source-over';
    fxc.clearRect(0, 0, W, H);
    fxc.globalCompositeOperation = 'lighter';
    fxc.lineCap = 'round';

    if (LIGHT) glows.length = 0; // glows only read on a dark background
    for (let i = glows.length - 1; i >= 0; i--) {
      const g = glows[i];
      g.age += dt;
      const f = g.age / g.life;
      if (f >= 1) { glows.splice(i, 1); continue; }
      const a = g.a * Math.sin(Math.PI * Math.min(1, f * 1.6 + 0.05)) * (1 - f);
      const r = g.rad * (0.6 + 0.4 * easeInOut(f));
      const grad = fxc.createRadialGradient(g.x, g.y, 0, g.x, g.y, r);
      grad.addColorStop(0, rgba(g.c, a));
      grad.addColorStop(1, rgba(g.c, 0));
      fxc.fillStyle = grad;
      fxc.beginPath();
      fxc.arc(g.x, g.y, r, 0, TAU);
      fxc.fill();
    }

    // 'swirl': drive the travelling vortex, spawn its strands, and uncover the name.
    if (vortex && mask) {
      const v = vortex;
      const t = (time - v.t0) / v.dur;
      if (t >= 0) {
        const lt = clamp(t, 0, 1);
        const e = 0.5 * (easeInOut(lt) + lt);
        const ang = time * v.spin;
        const front = lerp(v.x0, v.x1, e); // how far along the name the vortex has travelled
        v.x = front + Math.cos(ang) * v.R;
        v.y2 = v.y + Math.sin(ang) * v.R * 0.85;
        const mc = mask.getContext('2d')!;
        if (t < 1) {
          v.acc += dt * 70 * Math.max(q, 0.6);
          const k = 1 + Math.floor(Math.random() * 3);
          while (v.acc >= 1) {
            v.acc -= 1;
            const c = palette[Math.floor(time * 2.2 + Math.random() * 1.6) % palette.length];
            swirls.push({
              cx: v.x, cy: v.y2, r: rand(0.35, 1.25) * v.R, th: rand(0, TAU),
              w: Math.sign(v.spin) * rand(4.2, 6.5), dr: rand(2, 14) * s,
              k, wob: rand(0, 10) * s, ph: rand(0, TAU),
              ox: 0, oy: 0, ovx: 0, ovy: 0, px: v.x, py: v.y2,
              hist: new Float32Array(2 * Math.round(rand(16, 28))), hn: 0, hi: 0,
              age: 0, life: rand(1.2, 1.9), c, a: rand(0.85, 1), lw: rand(2.4, 5.5) * Math.max(s, 0.8),
              fol: true,
            });
          }
          // Soft light brush, stamped every few pixels ALONG the loop rather than once
          // per frame. Per frame, the brush lays down the same light however fast the
          // vortex is moving, so the ease — which crosses the middle of the name about
          // four times faster than the ends — left a dark gap over the middle letters
          // (and a display's refresh rate changed how dark it was).
          const br = box.height * 0.62;
          const step = 6 * s;
          const seg = Math.hypot(v.x - v.bx, v.y2 - v.by);
          if (seg > 0) {
            v.bacc += seg;
            while (v.bacc >= step) {
              v.bacc -= step;
              const at = 1 - v.bacc / seg; // how far along this frame's move the stamp sits
              const sx = lerp(v.bx, v.x, at), sy = lerp(v.by, v.y2, at);
              const grad = mc.createRadialGradient(sx, sy, 0, sx, sy, br);
              grad.addColorStop(0, 'rgba(255,255,255,0.22)');
              grad.addColorStop(1, 'rgba(255,255,255,0)');
              mc.fillStyle = grad;
              mc.beginPath();
              mc.arc(sx, sy, br, 0, TAU);
              mc.fill();
            }
            v.bx = v.x; v.by = v.y2;
          }
          // A feathered edge trails the travel, so the letters the vortex has already
          // gone past are fully lit instead of waiting for the loops to find them.
          const feather = br * 1.6;
          const lit = 1 - Math.pow(0.5, dt / 0.25); // same pace on any refresh rate
          const wipe = mc.createLinearGradient(front - feather, 0, front, 0);
          wipe.addColorStop(0, `rgba(255,255,255,${lit.toFixed(3)})`);
          wipe.addColorStop(1, 'rgba(255,255,255,0)');
          mc.fillStyle = wipe;
          mc.fillRect(0, box.top - br, W, box.height + br * 2);
        } else {
          // Settle: fill in whatever the loops missed, then let go of the strands.
          if (!v.done) { v.done = true; for (const p of swirls) p.fol = false; }
          mc.fillStyle = `rgba(255,255,255,${(1 - Math.pow(0.5, dt / 0.16)).toFixed(3)})`;
          mc.fillRect(0, 0, W, H);
          if (t > 1 + 0.9 / v.dur) {
            mc.fillStyle = '#fff';
            mc.fillRect(0, 0, W, H);
            vortex = null;
          }
        }
      }
    }

    const damp = Math.pow(0.25, dt);
    // Strands layer normally (not additively) so primaries stay true instead of
    // washing out to white where they overlap.
    fxc.globalCompositeOperation = LIGHT ? 'multiply' : 'source-over';
    fxc.lineJoin = 'round';
    for (let i = swirls.length - 1; i >= 0; i--) {
      const p = swirls[i];
      p.age += dt;
      const f = p.age / p.life;
      if (f >= 1) { swirls.splice(i, 1); continue; }
      let k = 0;
      if (p.fol && vortex) {
        const pull = Math.min(1, dt * 14);
        p.cx += (vortex.x - p.cx) * pull;
        p.cy += (vortex.y2 - p.cy) * pull;
      }
      if (p.st) {
        k = easeInOut(clamp((time - p.st.t0) / p.st.dur, 0, 1));
        const gone = clamp((time - p.st.t0 - p.st.dur * 0.6) / (p.st.dur * 0.4 + 0.7), 0, 1);
        if (gone >= 1) { swirls.splice(i, 1); continue; }
        p.cx = lerp(p.st.x0, p.st.tx, k);
        p.cy = lerp(p.st.y0, p.st.ty, k);
      }
      p.th += p.w * dt * (p.st ? 1 : 1 - 0.55 * f);
      p.r += p.dr * dt * (1 - k);
      p.dr *= Math.pow(0.45, dt);
      const n = flow(p.px, p.py, time);
      p.ovx = (p.ovx + Math.cos(n) * 26 * s * dt) * damp;
      p.ovy = (p.ovy + Math.sin(n) * 26 * s * dt) * damp;
      p.ox += p.ovx * dt * 4;
      p.oy += p.ovy * dt * 4;
      const shrink = 1 - 0.94 * k;
      const rr = (p.r + Math.sin(p.th * p.k + p.ph) * p.wob) * shrink;
      const x = p.cx + Math.cos(p.th) * rr + p.ox * shrink;
      const y = p.cy + Math.sin(p.th) * rr + p.oy * shrink;
      // Push into the ring buffer, then draw the strand like a hair:
      // a smooth curve that tapers from a fine, faint tip to a full, bright root,
      // with a thin sheen line along the newest part.
      const cap = p.hist.length / 2;
      p.hist[p.hi * 2] = x; p.hist[p.hi * 2 + 1] = y;
      p.hi = (p.hi + 1) % cap;
      if (p.hn < cap) p.hn++;
      if (p.hn > 2) {
        const a = p.st
          ? p.st.a0 * (1 - clamp((time - p.st.t0 - p.st.dur * 0.6) / (p.st.dur * 0.4 + 0.7), 0, 1))
          : Math.sin(Math.PI * f) ** 1.1 * p.a;
        const start = (p.hi - p.hn + cap) % cap;
        const hx = (j: number) => p.hist[((start + j) % cap) * 2];
        const hy = (j: number) => p.hist[((start + j) % cap) * 2 + 1];
        const strokeRange = (from: number, to: number) => {
          fxc.beginPath();
          fxc.moveTo(hx(from), hy(from));
          for (let j = from + 1; j < to; j++) {
            fxc.quadraticCurveTo(hx(j), hy(j), (hx(j) + hx(j + 1)) / 2, (hy(j) + hy(j + 1)) / 2);
          }
          fxc.lineTo(hx(to), hy(to));
          fxc.stroke();
        };
        const passes = 4;
        const last = p.hn - 1;
        for (let pass = 0; pass < passes; pass++) {
          const from = Math.floor((last * pass) / passes);
          const to = Math.min(last, Math.floor((last * (pass + 1)) / passes) + 1);
          if (to <= from) continue;
          const t = (pass + 1) / passes;
          fxc.strokeStyle = rgba(p.c, a * (0.15 + 0.85 * t));
          fxc.lineWidth = p.lw * (0.2 + 0.8 * t);
          strokeRange(from, to);
        }
        // Sheen
        const from = Math.floor(last * 0.45);
        if (last - from > 1) {
          fxc.strokeStyle = rgba(mix(p.c, IVORY, 0.6), a * 0.22);
          fxc.lineWidth = Math.max(0.6, p.lw * 0.22);
          strokeRange(from, last);
        }
      }
      if (mask && p.hn > 1 && ((mode === 'paint' && phase !== 'revealed') || (mode === 'swirl' && p.fol))) {
        const mc = mask.getContext('2d')!;
        mc.strokeStyle = `rgba(255,255,255,${(0.18 * Math.sin(Math.PI * Math.min(f, 1))).toFixed(3)})`;
        mc.lineWidth = p.lw * 2.4 + 4 * s;
        mc.beginPath();
        mc.moveTo(p.px, p.py);
        mc.lineTo(x, y);
        mc.stroke();
      }
      p.px = x; p.py = y;
    }

    fxc.globalCompositeOperation = LIGHT ? 'source-over' : 'lighter';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.age += dt;
      const f = p.age / p.life;
      if (f >= 1) { sparks.splice(i, 1); continue; }
      p.vx *= Math.pow(0.15, dt);
      p.vy = p.vy * Math.pow(0.15, dt) + 60 * s * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      fxc.strokeStyle = rgba(p.c, 0.9 * (1 - f));
      fxc.lineWidth = 1;
      fxc.beginPath();
      fxc.moveTo(p.x - p.vx * 0.07, p.y - p.vy * 0.07);
      fxc.lineTo(p.x, p.y);
      fxc.stroke();
    }

    // sign layer: crisp lights, redrawn every frame.
    sgc.clearRect(0, 0, W, H);
    sgc.globalCompositeOperation = LIGHT ? 'source-over' : 'lighter';

    if (flyFade && time - flyFade > 1.5) { flies = []; flyFade = 0; }
    for (const f of flies) {
      const n = flow(f.x * 0.7, f.y * 0.7, time * 0.6 + f.ph);
      f.vx = f.vx * 0.96 + Math.cos(n) * 6 * s * dt;
      f.vy = f.vy * 0.96 + Math.sin(n) * 6 * s * dt;
      f.x += f.vx; f.y += f.vy;
      if (f.x < -20) f.x = W + 20; else if (f.x > W + 20) f.x = -20;
      if (f.y < -20) f.y = H + 20; else if (f.y > H + 20) f.y = -20;
      const born = clamp((time - f.born) / 1.2, 0, 1);
      const fade = flyFade ? 1 - clamp((time - flyFade) / 1.4, 0, 1) : 1;
      const a = fade * born * (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2.1 + f.ph)));
      sgc.globalAlpha = a;
      sgc.drawImage(sprite(f.c), f.x - f.size, f.y - f.size, f.size * 2, f.size * 2);
    }

    if (phase !== 'play' && dots.length) {
      const t = time - formStart;
      let allIn = true;
      for (const d of dots) {
        if (!d.arrived) {
          const lt = (t - d.delay) / d.dur;
          if (lt <= 0) { allIn = false; continue; }
          if (lt >= 1) {
            d.arrived = true;
            d.arrivedAt = time;
            d.x = d.tx; d.y = d.ty;
            if (Math.random() < 0.12) pop(d.tx, d.ty, 2);
          } else {
            allIn = false;
            const e = easeInOut(lt);
            const bend = Math.sin(Math.PI * e);
            d.x = lerp(d.sx, d.tx, e) + d.bx * bend;
            d.y = lerp(d.sy, d.ty, e) + d.by * bend;
          }
        }
        // Fade in as they travel, flash on arrival, then settle into a soft shimmer.
        let a: number;
        if (!d.arrived) {
          const lt = clamp((t - d.delay) / d.dur, 0, 1);
          a = 0.15 + 0.55 * lt;
        } else {
          const since = time - d.arrivedAt;
          const flash = Math.max(0, 1 - since / 0.35);
          const settle = phase === 'revealed' ? clamp((time - revealStart) / 1.6, 0, 1) : 0;
          a = lerp(0.85, 0.32, settle) + 0.15 * Math.sin(time * 1.7 + d.ph) * settle + 0.6 * flash;
        }
        sgc.globalAlpha = clamp(a, 0, 1);
        const sz = d.size * (d.arrived ? 1 : 0.8);
        sgc.drawImage(sprite(d.c), d.x - sz, d.y - sz, sz * 2, sz * 2);
      }
      if (phase === 'forming' && (allIn || time > formEnd)) {
        phase = 'revealed';
        revealStart = time;
        opts.onReveal?.(box);
      }
    }

    // 'strands': hairs leave the swirls, comb into the letters and turn ivory.
    if (mode === 'strands' && phase !== 'play' && hairs.length) {
      const t = time - formStart;
      const settle = phase === 'revealed' ? easeInOut(clamp((time - revealStart) / 1.6, 0, 1)) : 0;
      sgc.globalAlpha = 1;
      sgc.globalCompositeOperation = 'source-over';
      if (settle > 0) {
        // A faint ivory body under the hairs keeps the name easy to read.
        sgc.font = nameFont;
        sgc.textAlign = 'center';
        sgc.textBaseline = 'alphabetic';
        sgc.shadowColor = rgba({ r: 255, g: 196, b: 140 }, 0.45 * settle);
        sgc.shadowBlur = 26 * s;
        sgc.fillStyle = rgba(IVORY, 0.3 * settle);
        sgc.fillText(opts.name, W / 2, nameY);
        sgc.shadowBlur = 0;
      }
      sgc.lineCap = 'round';
      let allIn = true;
      for (const h of hairs) {
        const lt = (t - h.delay) / h.dur;
        if (lt <= 0) { allIn = false; continue; }
        if (lt < 1) allIn = false;
        const e = easeInOut(Math.min(1, lt));
        const bend = Math.sin(Math.PI * e);
        const x = lerp(h.sx, h.tx, e) + h.bx * bend;
        const y = lerp(h.sy, h.ty, e) + h.by * bend;
        const travel = Math.atan2(h.ty - h.sy, h.tx - h.sx);
        let da = h.ang - travel;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const ang = travel + da * e + (lt >= 1 ? 0.07 * Math.sin(time * 1.3 + h.ph) : 0);
        const L = lerp(hairGap * 7, h.len, e);
        const ux = Math.cos(ang) * L / 2, uy = Math.sin(ang) * L / 2;
        const curl = (1 - e * 0.6) * L * 0.22 * (h.ph > Math.PI ? 1 : -1);
        const c = mix(h.c0, h.c1, clamp((lt - 0.25) / 0.6, 0, 1));
        sgc.strokeStyle = rgba(c, clamp(lt * 3, 0, 1) * (lt >= 1 ? 0.92 : 1));
        sgc.lineWidth = lerp(3.4 * s, hairW, e);
        sgc.beginPath();
        sgc.moveTo(x - ux, y - uy);
        sgc.quadraticCurveTo(x - Math.sin(ang) * curl, y + Math.cos(ang) * curl, x + ux, y + uy);
        sgc.stroke();
      }
      if (phase === 'forming' && (allIn || time > formEnd)) {
        phase = 'revealed';
        revealStart = time;
        opts.onReveal?.(box);
      }
    }

    // 'paint': the name shows through wherever light has passed.
    if ((mode === 'paint' || mode === 'swirl') && mask && nameLayer && scratch) {
      const mc = mask.getContext('2d')!;
      if (sweep) {
        const st = (time - sweep.t0) / 2.6;
        if (st > 0) {
          const r = Math.max(1, easeInOut(clamp(st, 0, 1)) * sweep.R);
          const grad = mc.createRadialGradient(sweep.x, sweep.y, r * 0.7, sweep.x, sweep.y, r);
          grad.addColorStop(0, 'rgba(255,255,255,0.35)');
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          mc.fillStyle = grad;
          mc.beginPath();
          mc.arc(sweep.x, sweep.y, r, 0, TAU);
          mc.fill();
          mc.fillStyle = 'rgba(255,255,255,0.35)';
          mc.beginPath();
          mc.arc(sweep.x, sweep.y, r * 0.7, 0, TAU);
          mc.fill();
          if (st >= 1) {
            mc.fillStyle = '#fff';
            mc.fillRect(0, 0, W, H);
            sweep = null;
          }
        }
      }
      const tc = scratch.getContext('2d')!;
      tc.setTransform(1, 0, 0, 1, 0, 0);
      tc.globalCompositeOperation = 'source-over';
      tc.clearRect(0, 0, scratch.width, scratch.height);
      tc.drawImage(mask, 0, 0);
      tc.globalCompositeOperation = 'source-in';
      tc.drawImage(nameLayer, 0, 0);
      if (GOLD && phase === 'revealed' && !vortex) {
        // A slow shine passes over the gold every few seconds.
        const cyc = (time - revealStart - 1.2) % 5.5;
        if (time - revealStart > 1.2 && cyc < 1.8) {
          const k = easeInOut(cyc / 1.8);
          const bw = Math.max(60 * s, nameW * 0.22);
          const x = lerp(W / 2 - nameW / 2 - bw, W / 2 + nameW / 2 + bw, k);
          tc.setTransform(dpr, 0, 0, dpr, 0, 0);
          tc.globalCompositeOperation = 'source-atop';
          const sh = tc.createLinearGradient(x - bw, box.top, x + bw, box.bottom);
          sh.addColorStop(0, 'rgba(255,248,225,0)');
          sh.addColorStop(0.5, 'rgba(255,248,225,0.75)');
          sh.addColorStop(1, 'rgba(255,248,225,0)');
          tc.fillStyle = sh;
          tc.fillRect(x - bw * 1.5, box.top - 20, bw * 3, box.height + 40);
          tc.setTransform(1, 0, 0, 1, 0, 0);
        }
      }
      tc.globalCompositeOperation = 'source-over';
      sgc.save();
      sgc.setTransform(1, 0, 0, 1, 0, 0);
      sgc.globalCompositeOperation = 'source-over';
      sgc.globalAlpha = mode === 'swirl' ? 1
        : phase === 'play' ? 0.55 : lerp(0.55, 1, easeInOut(clamp((time - formStart) / 1.8, 0, 1)));
      sgc.drawImage(scratch, 0, 0);
      sgc.restore();
      if (phase === 'forming' && time > formEnd) {
        phase = 'revealed';
        revealStart = time;
        opts.onReveal?.(box);
      }
    }

    // 'soft': the name fades in behind a feathered edge moving left to right.
    if (mode === 'soft' && phase !== 'play' && nameLayer && scratch && softStart) {
      const t = time - softStart;
      if (t > 0) {
        const e = easeInOut(clamp(t / SOFT, 0, 1));
        const feather = Math.max(80 * s, nameW * 0.45);
        const left = W / 2 - nameW / 2 - 20 * s;
        const right = W / 2 + nameW / 2 + 20 * s + feather;
        const edge = lerp(left, right, e);
        const tc = scratch.getContext('2d')!;
        tc.setTransform(1, 0, 0, 1, 0, 0);
        tc.globalCompositeOperation = 'source-over';
        tc.clearRect(0, 0, scratch.width, scratch.height);
        tc.drawImage(nameLayer, 0, 0);
        tc.setTransform(dpr, 0, 0, dpr, 0, 0);
        tc.globalCompositeOperation = 'destination-in';
        const grad = tc.createLinearGradient(edge - feather, 0, edge, 0);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        tc.fillStyle = grad;
        tc.fillRect(0, 0, W, H);
        tc.globalCompositeOperation = 'source-over';
        sgc.save();
        sgc.setTransform(1, 0, 0, 1, 0, 0);
        sgc.globalCompositeOperation = 'source-over';
        sgc.globalAlpha = 1;
        sgc.drawImage(scratch, 0, 0);
        sgc.restore();
      }
      if (phase === 'forming' && time > formEnd) {
        phase = 'revealed';
        revealStart = time;
        opts.onReveal?.(box);
      }
    }

    // 'write': each letter's outline is traced, then it fills in.
    if (mode === 'write' && phase !== 'play' && glyphs.length) {
      sgc.globalAlpha = 1;
      sgc.globalCompositeOperation = 'source-over';
      sgc.font = nameFont;
      sgc.textAlign = 'left';
      sgc.textBaseline = 'alphabetic';
      sgc.lineJoin = 'round';
      sgc.lineCap = 'round';
      const dashMax = nameSize * 3.4;
      const strokeW = Math.max(1.5, nameSize / 42);
      glyphs.forEach((gl, i) => {
        if (!gl.ch.trim()) return;
        const t = time - writeStart - i * stagger;
        if (t <= 0) return;
        const pd = easeInOut(clamp(t / DRAW, 0, 1));
        const fa = easeInOut(clamp((t - FILL_DELAY) / FILL, 0, 1));
        const sa = 1 - clamp((t - DRAW - 0.2) / 1.1, 0, 1);
        if (fa > 0) {
          sgc.shadowColor = rgba({ r: 255, g: 196, b: 140 }, 0.5 * fa);
          sgc.shadowBlur = 26 * s;
          sgc.fillStyle = rgba(IVORY, 0.94 * fa);
          sgc.fillText(gl.ch, gl.x, nameY);
          sgc.shadowBlur = 0;
        }
        if (sa > 0) {
          sgc.setLineDash([pd * dashMax, dashMax * 2]);
          sgc.shadowColor = rgba({ r: 255, g: 196, b: 140 }, 0.7 * sa);
          sgc.shadowBlur = 14 * s;
          sgc.strokeStyle = rgba(gl.c, sa);
          sgc.lineWidth = strokeW;
          sgc.strokeText(gl.ch, gl.x, nameY);
          sgc.shadowBlur = 0;
        }
      });
      sgc.setLineDash([]);
      if (phase === 'forming' && time > formEnd) {
        phase = 'revealed';
        revealStart = time;
        opts.onReveal?.(box);
      }
    }

    // The name itself glows on, under the lights.
    if (phase === 'revealed' && mode === 'lights') {
      const a = easeInOut(clamp((time - revealStart) / 1.8, 0, 1));
      sgc.globalAlpha = 1;
      sgc.globalCompositeOperation = 'source-over';
      sgc.font = nameFont;
      sgc.textAlign = 'center';
      sgc.textBaseline = 'alphabetic';
      sgc.shadowColor = rgba({ r: 255, g: 196, b: 140 }, 0.55 * a);
      sgc.shadowBlur = 28 * s;
      sgc.fillStyle = rgba(IVORY, 0.94 * a);
      sgc.fillText(opts.name, W / 2, nameY);
      sgc.shadowBlur = 0;
    }
    sgc.globalAlpha = 1;
    sgc.globalCompositeOperation = 'source-over';

    raf = requestAnimationFrame(frame);
  }

  function reset() {
    swirls = []; sparks = []; glows = []; flies = []; dots = []; glyphs = []; hairs = []; flyFade = 0;
    sweep = null; softStart = 0; vortex = null;
    if (mask) { const mc = mask.getContext('2d')!; mc.clearRect(0, 0, W, H); }
    taps = 0; flavourIndex = 0; lastFlavour = null;
    phase = 'play';
    fxc.clearRect(0, 0, W, H);
    sgc.clearRect(0, 0, W, H);
    if (opts.reducedMotion) startStill();
  }

  function startStill() {
    phase = 'revealed';
    const go = () => { if (alive) { layoutName(true); revealStart = time - 10; } };
    const fonts = (document as any).fonts;
    if (fonts?.load) fonts.load(`${fontStyle} 100px ${family}`, opts.name).then(go, go);
    else go();
  }

  function destroy() {
    alive = false;
    cancelAnimationFrame(raf);
  }

  resize();
  {
    // 'paint' needs the name laid out from the first tap.
    const ready = () => { if (alive && mode === 'paint' && phase === 'play') layoutName(false); };
    try {
      const fonts = (document as any).fonts;
      if (fonts?.load) fonts.load(`${fontStyle} 100px ${family}`, opts.name).then(ready, ready);
      else ready();
    } catch { ready(); }
  }
  if (opts.reducedMotion) startStill();
  raf = requestAnimationFrame(frame);

  return { tap, resize, reset, destroy };
}
