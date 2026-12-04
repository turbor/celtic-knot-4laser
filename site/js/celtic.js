// Celtic Knot Maker -- paint breaks on a grid, the knotwork weaves itself.
//
// Celtic knotwork starts as a plait: bands running diagonally across a
// grid, crossing at the middle of every cell side, alternately over and
// under. A "break" at a crossing cuts the two bands and joins their ends
// the other way, so they turn back instead of crossing. Line up breaks into
// walls and the plait becomes a knot. (George Bain described this method
// in 1951; the same mirror curves make the kolams of South India.)
//
// Coordinates are doubled so everything is an integer: grid corners and
// cell centers at (even, even) and (odd, odd), crossings where X + Y is odd.
// A band always alternates over and under, even through breaks, because the
// crossings themselves alternate in a checkerboard.

const CROSS = 0, H = 1, V = 2; // a crossing, or a break that is horizontal / vertical
const U = 40; // pixels per half cell

const LOOKS = {
  kells: {
    name: "Kells",
    bg: "#efe3c6",
    edge: "#2a1d12",
    band: "#c8a13a",
    strands: ["#c8a13a", "#a3322a", "#2f6b4f", "#2c4f7c", "#7a4c8c", "#d17a2a", "#5d8a2e", "#8c3a5e"],
  },
  stone: {
    name: "Stone",
    bg: "#6f6a63",
    edge: "#2f2c28",
    band: "#cfc8bb",
    strands: ["#cfc8bb", "#b9a58a", "#a8b3b8", "#c9b79c", "#9fa892", "#d8cfc0", "#b0a2a8", "#c4b08f"],
  },
  ink: {
    name: "Ink",
    bg: "#fbf7ee",
    edge: "#1b1b1b",
    band: "#fbf7ee",
    strands: ["#fbf7ee", "#f2d7a6", "#cfe3d0", "#d6dff0", "#f0d0cc", "#e6dcf0", "#f5e9b8", "#d8eef0"],
  },
  night: {
    name: "Night",
    bg: "#141b26",
    edge: "#05080d",
    band: "#e8c46a",
    strands: ["#e8c46a", "#6fb7e0", "#e07a6f", "#8fd18a", "#c49be8", "#f0a35e", "#7fe0c8", "#e890b8"],
  },
  emerald: {
    name: "Emerald",
    bg: "#0f2a1f",
    edge: "#04120c",
    band: "#d9c48a",
    strands: ["#d9c48a", "#e9e4d4", "#9fd3b5", "#e3a37a", "#b7c8e8", "#f0d36b", "#c9a0d8", "#8fc7e0"],
  },
};
const STYLES = {
  ribbon: { name: "Ribbon" },
  double: { name: "Double" },
  outline: { name: "Outline" },
};
const SYMS = {
  four: { name: "Four-way" },
  lr: { name: "Left–right" },
  tb: { name: "Top–bottom" },
  none: { name: "None" },
};
const TOOLS = {
  draw: { name: "Draw breaks" },
  erase: { name: "Erase" },
  block: { name: "Block cells" },
};
const PRESETS = {
  plait: { name: "Plait" },
  frame: { name: "Frame" },
  cross: { name: "Cross" },
  window: { name: "Window" },
  rings: { name: "Rings" },
};

const opts = {
  cols: 8,
  rows: 6,
  look: "kells",
  style: "ribbon",
  sym: "four",
  tool: "draw",
  band: 60, // band width, % of the widest that still leaves gaps
  colors: true, // one color per strand
  grid: true,
  flip: false, // swap over and under
  density: 40,
  single: true,
  laserMm: 200, // width of the laser design
  bridgeMm: 1, // wood left between an under ribbon end and the over ribbon
  text: "", // goes into the largest rectangle of blocked cells
  font: "Allerta Stencil",
  textMargin: 3, // mm between the text and the ribbons
};
let grid = null;
let st = null;
let loops = [];
let owner = null; // segment -> strand number
let blk = null; // blocked cells, one entry per cell (cw * ch)
let hidden = new Set(); // strands not drawn: the rings inside blocked cells
let drag = null;

const $e = (id) => document.getElementById(id);

// ---------------------------------------------------------------- random

function rng(s) {
  s = s % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
function shuffle(a, rand) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------- grid and bands

const makeGrid = () => ({ cw: opts.cols, ch: opts.rows, W: 2 * opts.cols, H: 2 * opts.rows });
const idx = (g, X, Y) => Y * (g.W + 1) + X;
const isInner = (g, X, Y) => (X + Y) % 2 === 1 && X > 0 && Y > 0 && X < g.W && Y < g.H;
function innerCrossings(g) {
  const out = [];
  for (let Y = 1; Y < g.H; Y++) for (let X = 1 + (Y % 2); X < g.W; X += 2) out.push([X, Y]);
  return out;
}
// on the border the bands always turn back
const stateAt = (g, s, X, Y) => (X === 0 || X === g.W ? V : Y === 0 || Y === g.H ? H : s[idx(g, X, Y)]);

// Follows each band from crossing to crossing until it comes back. Returns
// the strands (lists of [X, Y, state]) and, for each piece of band, the
// strand it belongs to.
function trace(g, s) {
  const KW = 2 * g.H + 1;
  const seen = new Uint16Array((2 * g.W + 1) * KW);
  const out = [];
  for (let j = 0; j < g.ch; j++)
    for (let i = 0; i < g.cw; i++) {
      const cx = 2 * i + 1, cy = 2 * j + 1;
      const starts = [[cx, cy - 1, 1, 1], [cx + 1, cy, -1, 1], [cx, cy + 1, -1, -1], [cx - 1, cy, 1, -1]];
      for (const [x0, y0, dx0, dy0] of starts) {
        if (seen[(2 * x0 + dx0) * KW + (2 * y0 + dy0)]) continue;
        const pts = [];
        let x = x0, y = y0, dx = dx0, dy = dy0;
        do {
          const nx = x + dx, ny = y + dy;
          seen[(x + nx) * KW + (y + ny)] = out.length + 1;
          const t = stateAt(g, s, nx, ny);
          if (t === H) dy = -dy;
          else if (t === V) dx = -dx;
          pts.push([nx, ny, t]);
          x = nx;
          y = ny;
        } while (!(x === x0 && y === y0 && dx === dx0 && dy === dy0));
        out.push(pts);
      }
    }
  return { loops: out, owner: (x2, y2) => seen[x2 * KW + y2] - 1 };
}
// every blocked cell holds exactly one ring of its own, which is not a strand
const countLoops = (g, s) => trace(g, s).loops.length - blockedCount();

// ---------------------------------------------------------------- blocked cells

// A blocked cell gets a break on all four sides: its bands close into a small
// ring of their own, which is not drawn, and the bands around it turn back.
const blankBlk = () => new Uint8Array(grid.cw * grid.ch);
const cellAt = (g, cx, cy) => (cx > 0 && cy > 0 && cx < g.W && cy < g.H ? ((cy - 1) / 2) * g.cw + (cx - 1) / 2 : -1);
const cellCenter = (c) => [2 * (c % grid.cw) + 1, 2 * Math.floor(c / grid.cw) + 1];
const blockedCount = () => blk.reduce((a, v) => a + v, 0);
const cellSides = (cx, cy) => [[cx, cy - 1, H], [cx, cy + 1, H], [cx - 1, cy, V], [cx + 1, cy, V]];
// a crossing on a side of a blocked cell must stay a break
function locked(X, Y) {
  const cells = X % 2 ? [[X, Y - 1], [X, Y + 1]] : [[X - 1, Y], [X + 1, Y]];
  return cells.some(([cx, cy]) => blk[cellAt(grid, cx, cy)] === 1);
}
function applyBlocks(s) {
  for (let c = 0; c < blk.length; c++)
    if (blk[c]) for (const [X, Y, v] of cellSides(...cellCenter(c))) if (isInner(grid, X, Y)) s[idx(grid, X, Y)] = v;
  return s;
}
// the ring of each blocked cell, found by the piece of band in its top right quarter
function blockedLoops(t) {
  const out = new Set();
  for (let c = 0; c < blk.length; c++)
    if (blk[c]) {
      const [cx, cy] = cellCenter(c);
      out.add(t.owner(2 * cx + 1, 2 * cy - 1));
    }
  return out;
}
function setBlock(cx, cy, v) {
  for (const t of mirrors(grid)) {
    const [a, b] = t(cx, cy), c = cellAt(grid, a, b);
    if (blk[c] === v) continue;
    blk[c] = v;
    if (!v) for (const [X, Y] of cellSides(a, b)) if (isInner(grid, X, Y) && !locked(X, Y)) st[idx(grid, X, Y)] = CROSS;
  }
  applyBlocks(st);
}

// ---------------------------------------------------------------- symmetry

function mirrors(g) {
  const fx = (X, Y) => [g.W - X, Y];
  const fy = (X, Y) => [X, g.H - Y];
  const id = (X, Y) => [X, Y];
  return {
    none: [id],
    lr: [id, fx],
    tb: [id, fy],
    four: [id, fx, fy, (X, Y) => [g.W - X, g.H - Y]],
  }[opts.sym];
}
// mirrors keep a break horizontal or vertical, so the state just copies
function setSym(X, Y, v) {
  for (const t of mirrors(grid)) {
    const [x2, y2] = t(X, Y);
    if (!locked(x2, y2)) st[idx(grid, x2, y2)] = v;
  }
}
function orbits(g) {
  const done = new Set(), out = [];
  for (const [X, Y] of innerCrossings(g)) {
    if (done.has(idx(g, X, Y))) continue;
    const orb = [];
    for (const t of mirrors(g)) {
      const k = idx(g, ...t(X, Y));
      if (!done.has(k)) done.add(k), orb.push(k);
    }
    out.push(orb);
  }
  return out;
}

// Joins strands until one is left: a break where two different strands
// cross always joins them, so keep any change that lowers the count.
function joinStrands(s, rand) {
  let cur = countLoops(grid, s);
  const keep = opts.sym;
  for (const sym of [keep, "none"]) {
    opts.sym = sym; // relax the symmetry for the last joins, if needed
    const orbs = orbits(grid);
    for (let pass = 0; pass < 4 && cur > 1; pass++)
      for (const orb of shuffle(orbs.slice(), rand)) {
        if (orb.some((k) => locked(k % (grid.W + 1), Math.floor(k / (grid.W + 1))))) continue;
        const was = s[orb[0]];
        for (const o of shuffle([CROSS, H, V].filter((o) => o !== was), rand)) {
          orb.forEach((k) => (s[k] = o));
          const n = countLoops(grid, s);
          if (n < cur) {
            cur = n;
            break;
          }
          orb.forEach((k) => (s[k] = was));
        }
        if (cur === 1) break;
      }
    if (cur === 1) break;
  }
  opts.sym = keep;
  return cur;
}

// ---------------------------------------------------------------- designs

const blank = () => new Uint8Array((grid.W + 1) * (grid.H + 1));
// a straight wall of breaks between two grid points
function wall(s, x1, y1, x2, y2) {
  if (y1 === y2) {
    for (let X = Math.min(x1, x2) + 1; X < Math.max(x1, x2); X += 2) if (isInner(grid, X, y1)) s[idx(grid, X, y1)] = H;
  } else {
    for (let Y = Math.min(y1, y2) + 1; Y < Math.max(y1, y2); Y += 2) if (isInner(grid, x1, Y)) s[idx(grid, x1, Y)] = V;
  }
}
function rect(s, a, b, c, d) {
  wall(s, a, b, c, b);
  wall(s, a, d, c, d);
  wall(s, a, b, a, d);
  wall(s, c, b, c, d);
}
function preset(name) {
  const s = blank();
  const { W, H: Hh, cw, ch } = grid;
  if (name === "frame" || name === "window") rect(s, 2, 2, W - 2, Hh - 2);
  if (name === "cross" || name === "window") {
    wall(s, 0, ch, W, ch);
    wall(s, cw, 0, cw, Hh);
  }
  if (name === "rings") for (let d = 2; 2 * d < Math.min(W, Hh); d += 2) rect(s, d, d, W - d, Hh - d);
  st = applyBlocks(s);
  update();
}
// random walls, mirrored, then joined into one strand if asked
function randomKnot() {
  const rand = rng(Math.floor(Math.random() * 1e9) + 1);
  const s = blank();
  const g = grid;
  const n = Math.round(((opts.density / 100) * g.W * g.H) / 10);
  for (let w = 0; w < n; w++) {
    const horiz = rand() < 0.5;
    const len = 1 + Math.floor(rand() * 3);
    // start on a grid point (X + Y even), inside the panel
    let X = 1 + Math.floor(rand() * (g.W - 1)), Y = 1 + Math.floor(rand() * (g.H - 1));
    if ((X + Y) % 2) X += X < g.W - 1 ? 1 : -1;
    const [x2, y2] = horiz ? [Math.min(g.W, X + 2 * len), Y] : [X, Math.min(g.H, Y + 2 * len)];
    const tmp = blank();
    wall(tmp, X, Y, x2, y2);
    for (const [cx, cy] of innerCrossings(g))
      if (tmp[idx(g, cx, cy)])
        for (const t of mirrors(g)) {
          const [a, b] = t(cx, cy);
          s[idx(g, a, b)] = tmp[idx(g, cx, cy)];
        }
  }
  applyBlocks(s);
  if (opts.single) joinStrands(s, rand);
  st = s;
  update();
}

// ---------------------------------------------------------------- text in the blocked area

// the largest rectangle of blocked cells, [i0, j0, i1, j1] (inclusive), or null
function largestBlock() {
  const { cw, ch } = grid, h = new Array(cw).fill(0);
  let best = null, area = 0;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) h[i] = blk[j * cw + i] ? h[i] + 1 : 0;
    // the biggest rectangle standing on row j: columns of blocked cells as a histogram
    const stack = [];
    for (let i = 0; i <= cw; i++) {
      const hi = i < cw ? h[i] : 0;
      while (stack.length && h[stack[stack.length - 1]] >= hi) {
        const height = h[stack.pop()], left = stack.length ? stack[stack.length - 1] + 1 : 0;
        if (height * (i - left) > area) (area = height * (i - left)), (best = [left, j - height + 1, i - 1, j]);
      }
      stack.push(i);
    }
  }
  return best;
}

const fontCache = {};
const fontList = () => globalThis.KNOT_FONTS || [];
function getFont(name) {
  const f = fontList().find((x) => x.name === name);
  if (!f || typeof opentype === "undefined") return null;
  if (!fontCache[name]) fontCache[name] = opentype.parse(Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)).buffer);
  return fontCache[name];
}
// glyph outlines (opentype.js path commands) as polygons
function flattenCommands(cmds) {
  const polys = [];
  let cur = null, x = 0, y = 0;
  for (const c of cmds) {
    if (c.type === "M") polys.push((cur = [[c.x, c.y]]));
    else if (c.type === "L") cur.push([c.x, c.y]);
    else if (c.type === "Q")
      for (let i = 1; i <= 8; i++) {
        const u = i / 8, v = 1 - u;
        cur.push([v * v * x + 2 * v * u * c.x1 + u * u * c.x, v * v * y + 2 * v * u * c.y1 + u * u * c.y]);
      }
    else if (c.type === "C")
      for (let i = 1; i <= 8; i++) {
        const u = i / 8, v = 1 - u;
        cur.push([
          v * v * v * x + 3 * v * v * u * c.x1 + 3 * v * u * u * c.x2 + u * u * u * c.x,
          v * v * v * y + 3 * v * v * u * c.y1 + 3 * v * u * u * c.y2 + u * u * u * c.y,
        ]);
      }
    if (c.type !== "Z") (x = c.x), (y = c.y);
  }
  return polys.filter((p) => p.length > 2);
}
// The text, centred line by line, scaled to fill the largest blocked rectangle
// (keeping its proportions). The ribbons reach w/2 into the blocked cells, so the
// margin counts from there. Returns { polys, wMm, hMm } or { error }.
function textShape() {
  if (!opts.text.trim()) return null;
  const font = getFont(opts.font);
  if (!font) return { error: `Font "${opts.font}" is not available.` };
  const box = largestBlock();
  if (!box) return { error: "Block some cells to make room for the text." };
  const size = 100, lh = ((font.ascender - font.descender) / font.unitsPerEm) * size;
  const polys = [];
  opts.text.replace(/\s+$/, "").split("\n").forEach((line, n) => {
    const p = font.getPath(line, -font.getAdvanceWidth(line, size) / 2, n * lh, size);
    polys.push(...flattenCommands(p.commands));
  });
  if (!polys.length) return null;
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);

  const vw = grid.W * U + 2 * M;
  const unit = opts.laserMm > 0 ? vw / opts.laserMm : 0; // drawing units per mm
  const inset = (U * (0.22 + (opts.band / 100) * 0.4)) / 2 + (opts.textMargin || 0) * unit;
  const [i0, j0, i1, j1] = box;
  const [bx0, by0] = P(2 * i0, 2 * j0), [bx1, by1] = P(2 * i1 + 2, 2 * j1 + 2);
  const bw = bx1 - bx0 - 2 * inset, bh = by1 - by0 - 2 * inset;
  if (bw <= 0 || bh <= 0) return { error: "The margin is too big for the blocked area." };
  const k = Math.min(bw / (x1 - x0), bh / (y1 - y0));
  const tx = (bx0 + bx1) / 2 - (k * (x0 + x1)) / 2, ty = (by0 + by1) / 2 - (k * (y0 + y1)) / 2;
  // characters the font has no glyph for (drawn as an empty box)
  const missing = [...new Set(opts.text.replace(/\s/g, ""))].filter((c) => font.charToGlyph(c).index === 0).join("");
  return {
    missing,
    polys: polys.map((p) => p.map(([x, y]) => [tx + k * x, ty + k * y])),
    wMm: unit ? (k * (x1 - x0)) / unit : null,
    hMm: unit ? (k * (y1 - y0)) / unit : null,
  };
}

// ---------------------------------------------------------------- drawing

const f1 = (v) => Math.round(v * 10) / 10;
const M = U * 1.1; // margin
const P = (X, Y) => [M + X * U, M + Y * U];

// a strand as an SVG path: straight through the crossings, rounding the
// corner where it turns back at a break
function loopPath(pts, k) {
  const n = pts.length;
  const mid = (i) => {
    const a = P(...pts[(i - 1 + n) % n]), b = P(...pts[i % n]);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  let m = mid(0);
  let d = `M${f1(m[0])} ${f1(m[1])}`;
  for (let i = 0; i < n; i++) {
    const q = P(pts[i][0], pts[i][1]), b = mid(i + 1);
    if (pts[i][2] === CROSS) d += `L${f1(b[0])} ${f1(b[1])}`;
    else
      d += `C${f1(m[0] + k * (q[0] - m[0]))} ${f1(m[1] + k * (q[1] - m[1]))} ${f1(b[0] + k * (q[0] - b[0]))} ${f1(b[1] + k * (q[1] - b[1]))} ${f1(b[0])} ${f1(b[1])}`;
    m = b;
  }
  return d + "Z";
}

function svgMarkup(forExport) {
  const g = grid, L = LOOKS[opts.look];
  const vw = g.W * U + 2 * M, vh = g.H * U + 2 * M;
  const w = U * (0.22 + (opts.band / 100) * 0.4);
  const ow = Math.max(1.5, U * 0.07);
  const k = 0.45;
  const multi = opts.colors && loops.length - hidden.size > 1;
  const color = (i) => (opts.style === "outline" ? L.bg : multi ? L.strands[i % L.strands.length] : L.band);
  // three strokes per band: the dark edge, the band, and a center line for "double"
  // (the over pieces pass a longer path for the band, so it covers the soft end of their edge)
  const strokes = (d, i, cap, d2 = d) =>
    `<path d="${d}" stroke="${L.edge}" stroke-width="${f1(w + 2 * ow)}"${cap}/>` +
    `<path d="${d2}" stroke="${color(i)}" stroke-width="${f1(w)}"${cap}/>` +
    (opts.style === "double" ? `<path d="${d2}" stroke="${L.edge}" stroke-width="${f1(ow * 0.8)}"${cap}/>` : "");

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}"${forExport ? "" : ' class="plain"'}>`;
  s += `<rect width="${vw}" height="${vh}" fill="${L.bg}"/>`;
  s += `<g fill="none" stroke-linejoin="round">`;
  loops.forEach((pts, i) => (s += hidden.has(i) ? "" : strokes(loopPath(pts, k), i, "")));
  // the over/under: at each crossing, draw the band that goes over once more
  for (const [X, Y] of innerCrossings(g)) {
    if (st[idx(g, X, Y)] !== CROSS) continue;
    const back = (X % 2 === 0) !== opts.flip; // "\" goes over on vertical cell sides
    const [a, b] = back ? [P(X - 0.5, Y - 0.5), P(X + 0.5, Y + 0.5)] : [P(X - 0.5, Y + 0.5), P(X + 0.5, Y - 0.5)];
    const i = back ? owner(2 * X + 1, 2 * Y + 1) : owner(2 * X + 1, 2 * Y - 1);
    const ex = 1.5 / Math.SQRT2, sx = Math.sign(b[0] - a[0]) * ex, sy = Math.sign(b[1] - a[1]) * ex;
    s += strokes(
      `M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}`,
      i,
      ' stroke-linecap="butt"',
      `M${f1(a[0] - sx)} ${f1(a[1] - sy)}L${f1(b[0] + sx)} ${f1(b[1] + sy)}`,
    );
  }
  s += "</g>";
  const tx = textShape();
  if (tx && tx.polys)
    s += `<path fill="${L.edge}" d="${tx.polys.map((p) => "M" + p.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L") + "Z").join("")}"/>`;
  if (!forExport && opts.grid) {
    s += `<g class="blocked">`;
    for (let c = 0; c < blk.length; c++)
      if (blk[c]) {
        const [x, y] = P(...cellCenter(c).map((v) => v - 1));
        s += `<rect x="${x}" y="${y}" width="${2 * U}" height="${2 * U}"/>`;
      }
    s += `</g>`;
    s += `<g class="grid">`;
    for (let Y = 0; Y <= g.H; Y++)
      for (let X = Y % 2; X <= g.W; X += 2) s += `<circle cx="${P(X, Y)[0]}" cy="${P(X, Y)[1]}" r="2.2"/>`;
    s += `</g><g class="breaks">`;
    for (const [X, Y] of innerCrossings(g)) {
      const v = st[idx(g, X, Y)];
      if (v === CROSS) continue;
      const [a, b] = v === H ? [P(X - 1, Y), P(X + 1, Y)] : [P(X, Y - 1), P(X, Y + 1)];
      s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
    }
    s += "</g>";
  }
  return s + "</svg>";
}

function render() {
  const t = trace(grid, st);
  loops = t.loops;
  owner = t.owner;
  hidden = blockedLoops(t);
  $e("knot").innerHTML = svgMarkup(false);
  renderStats();
  laserInfo();
}
function renderStats() {
  const n = loops.length - hidden.size;
  let cross = 0, breaks = 0;
  for (const [X, Y] of innerCrossings(grid)) st[idx(grid, X, Y)] === CROSS ? cross++ : breaks++;
  const tile = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  $e("stats").innerHTML =
    tile("Grid", `${opts.cols} × ${opts.rows}`) +
    tile("Strands", n === 1 ? "1 &#10003;" : n) +
    tile("Crossings", cross) +
    tile("Breaks", breaks) +
    tile("Blocked cells", blockedCount());
  $e("join").disabled = n <= 1;
  $e("strand-note").textContent =
    n === 1
      ? "A single strand: one endless band weaves through the whole knot."
      : `${n} strands woven together.`;
}

// ---------------------------------------------------------------- painting breaks

function gridPoint(e) {
  const svg = $e("knot").querySelector("svg");
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return [(pt.x - M) / U, (pt.y - M) / U];
}
function nearestCrossing(fx, fy) {
  let best = null, bd = 0.8;
  for (let Y = Math.floor(fy) - 1; Y <= Math.ceil(fy) + 1; Y++)
    for (let X = Math.floor(fx) - 1; X <= Math.ceil(fx) + 1; X++) {
      if (!isInner(grid, X, Y)) continue;
      const d = Math.hypot(X - fx, Y - fy);
      if (d < bd) (bd = d), (best = [X, Y]);
    }
  return best;
}
// the blocked cell under the pointer, as its center
function cellUnder(fx, fy) {
  const cx = 2 * Math.floor(fx / 2) + 1, cy = 2 * Math.floor(fy / 2) + 1;
  return cellAt(grid, cx, cy) < 0 ? null : [cx, cy];
}
function down(e) {
  const [fx, fy] = gridPoint(e);
  if (opts.tool === "block") {
    const cell = cellUnder(fx, fy);
    if (!cell) return;
    e.preventDefault();
    $e("knot").setPointerCapture(e.pointerId);
    // the first cell decides: block (or unblock) every cell the drag passes
    drag = { block: blk[cellAt(grid, ...cell)] ? 0 : 1 };
    setBlock(...cell, drag.block);
    render();
    return;
  }
  const c = nearestCrossing(fx, fy);
  if (!c) return;
  e.preventDefault();
  $e("knot").setPointerCapture(e.pointerId);
  drag = { c, fx, fy, axis: null };
  if (opts.tool === "erase") paint(c, CROSS);
}
function move(e) {
  if (!drag) return;
  const [fx, fy] = gridPoint(e);
  if (drag.block !== undefined) {
    const cell = cellUnder(fx, fy);
    if (cell && blk[cellAt(grid, ...cell)] !== drag.block) {
      setBlock(...cell, drag.block);
      render();
    }
    return;
  }
  if (opts.tool === "erase") {
    const c = nearestCrossing(fx, fy);
    if (c) paint(c, CROSS);
    return;
  }
  if (!drag.axis) {
    if (Math.hypot(fx - drag.fx, fy - drag.fy) < 0.6) return;
    drag.axis = Math.abs(fx - drag.fx) >= Math.abs(fy - drag.fy) ? H : V;
  }
  // a straight wall along the row (or column) where the drag started
  const [X0, Y0] = drag.c;
  if (drag.axis === H) {
    let X1 = Math.round(fx);
    if ((X1 + Y0) % 2 === 0) X1 += fx > X1 ? 1 : -1;
    for (let X = Math.min(X0, X1); X <= Math.max(X0, X1); X += 2) if (isInner(grid, X, Y0)) setSym(X, Y0, H);
  } else {
    let Y1 = Math.round(fy);
    if ((X0 + Y1) % 2 === 0) Y1 += fy > Y1 ? 1 : -1;
    for (let Y = Math.min(Y0, Y1); Y <= Math.max(Y0, Y1); Y += 2) if (isInner(grid, X0, Y)) setSym(X0, Y, V);
  }
  render();
}
function up() {
  if (!drag) return;
  // a click without dragging turns a crossing into a break, then the other break, then back
  if (opts.tool === "draw" && drag.block === undefined && !drag.axis) {
    const [X, Y] = drag.c;
    setSym(X, Y, (st[idx(grid, X, Y)] + 1) % 3);
  }
  drag = null;
  update();
}
function paint([X, Y], v) {
  if (st[idx(grid, X, Y)] === v) return;
  setSym(X, Y, v);
  render();
}

// ---------------------------------------------------------------- the knot in the address

const ABC = "abcdefghijklmnopqrstuvwxyz_"; // 3 crossings per letter
function encode() {
  const cs = innerCrossings(grid).map(([X, Y]) => st[idx(grid, X, Y)]);
  let out = "";
  for (let i = 0; i < cs.length; i += 3) out += ABC[(cs[i] || 0) * 9 + (cs[i + 1] || 0) * 3 + (cs[i + 2] || 0)];
  return out;
}
function decode(str) {
  const cs = innerCrossings(grid);
  if (str.length !== Math.ceil(cs.length / 3)) return null;
  const s = blank();
  for (let i = 0; i < cs.length; i++) {
    const v = ABC.indexOf(str[Math.floor(i / 3)]);
    if (v < 0) return null;
    s[idx(grid, ...cs[i])] = Math.floor(v / [9, 3, 1][i % 3]) % 3;
  }
  return s;
}
// blocked cells: 4 cells per hex digit
function encodeBlk() {
  let out = "";
  for (let i = 0; i < blk.length; i += 4) out += ((blk[i] | 0) | ((blk[i + 1] | 0) << 1) | ((blk[i + 2] | 0) << 2) | ((blk[i + 3] | 0) << 3)).toString(16);
  return out;
}
function decodeBlk(str) {
  const b = blankBlk();
  if (str && str.length === Math.ceil(b.length / 4)) for (let i = 0; i < b.length; i++) b[i] = (parseInt(str[i >> 2], 16) >> (i & 3)) & 1;
  return b;
}
function writeUrl() {
  const b = blockedCount() ? `&b=${encodeBlk()}` : "";
  const t = opts.text ? `&f=${encodeURIComponent(opts.font)}&t=${encodeURIComponent(opts.text)}` : "";
  history.replaceState(null, "", `#cols=${opts.cols}&rows=${opts.rows}&k=${encode()}${b}${t}`);
}
function readUrl() {
  const q = new URLSearchParams(location.hash.slice(1));
  const c = parseInt(q.get("cols"), 10), r = parseInt(q.get("rows"), 10);
  if (!(c >= 2 && c <= 32 && r >= 2 && r <= 24 && q.get("k"))) return false;
  opts.cols = c;
  opts.rows = r;
  grid = makeGrid();
  blk = decodeBlk(q.get("b"));
  opts.text = q.get("t") || "";
  if (q.get("f")) opts.font = q.get("f");
  st = decode(q.get("k"));
  if (st) applyBlocks(st);
  return !!st;
}

// ---------------------------------------------------------------- controls

const LS = "celtic-knot-maker";
function saveSettings() {
  try {
    const { look, style, sym, band, colors, grid: gr, flip, density, single, laserMm, bridgeMm, font, textMargin } = opts;
    localStorage.setItem(LS, JSON.stringify({ look, style, sym, band, colors, grid: gr, flip, density, single, laserMm, bridgeMm, font, textMargin }));
  } catch (e) {}
}
function loadSettings() {
  try {
    Object.assign(opts, JSON.parse(localStorage.getItem(LS)) || {});
  } catch (e) {}
  if (!LOOKS[opts.look]) opts.look = "kells";
  if (!STYLES[opts.style]) opts.style = "ribbon";
  if (!SYMS[opts.sym]) opts.sym = "four";
}
function update() {
  render();
  writeUrl();
  saveSettings();
}

function chips(id, items, key, onPick) {
  const el = $e(id);
  el.innerHTML = Object.entries(items)
    .map(([k, v]) => `<button type="button" data-k="${k}"${key ? ` aria-pressed="${opts[key] === k}"` : ""}>${v.name}</button>`)
    .join("");
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (key) {
      opts[key] = b.dataset.k;
      el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    }
    onPick(b.dataset.k);
  };
}
function rangeCtl(id, key, fmt, onChange) {
  const el = $e(id);
  el.value = opts[key];
  const show = () => ($e(id + "-val").textContent = fmt(opts[key]));
  show();
  el.addEventListener("input", () => {
    opts[key] = +el.value;
    show();
    onChange();
  });
}
function checkCtl(id, key) {
  $e(id).checked = opts[key];
  $e(id).addEventListener("change", (e) => {
    opts[key] = e.target.checked;
    update();
  });
}
// resizing keeps the breaks that still fit, centered
function resize() {
  const old = grid, olds = st;
  grid = makeGrid();
  st = blank();
  // shift by whole cells (an even number of half cells) to keep the parity
  const dx = 2 * Math.trunc((grid.cw - old.cw) / 2), dy = 2 * Math.trunc((grid.ch - old.ch) / 2);
  for (const [X, Y] of innerCrossings(old)) {
    const x2 = X + dx, y2 = Y + dy;
    if (isInner(grid, x2, y2)) st[idx(grid, x2, y2)] = olds[idx(old, X, Y)];
  }
  const oldb = blk;
  blk = blankBlk();
  for (let c = 0; c < oldb.length; c++) {
    if (!oldb[c]) continue;
    const i = (c % old.cw) + dx / 2, j = Math.floor(c / old.cw) + dy / 2;
    if (i >= 0 && j >= 0 && i < grid.cw && j < grid.ch) blk[j * grid.cw + i] = 1;
  }
  applyBlocks(st);
  update();
}

function download(name, href) {
  const a = document.createElement("a");
  a.download = name;
  a.href = href;
  a.click();
}
function saveSvg() {
  download("celtic-knot.svg", URL.createObjectURL(new Blob([svgMarkup(true)], { type: "image/svg+xml" })));
}
// everything laser-core.js needs, taken from the current knot
function laserKnot() {
  const t = trace(grid, st);
  const crossings = innerCrossings(grid)
    .filter(([X, Y]) => st[idx(grid, X, Y)] === CROSS)
    .map(([X, Y]) => {
      const back = (X % 2 === 0) !== opts.flip;
      return back ? [P(X - 0.5, Y - 0.5), P(X + 0.5, Y + 0.5)] : [P(X - 0.5, Y + 0.5), P(X + 0.5, Y - 0.5)];
    });
  return {
    loopPaths: (() => {
      const skip = blockedLoops(t);
      return t.loops.filter((_, i) => !skip.has(i)).map((pts) => loopPath(pts, 0.45));
    })(),
    crossings,
    w: U * (0.22 + (opts.band / 100) * 0.4),
    ow: Math.max(1.5, U * 0.07),
    vw: grid.W * U + 2 * M,
    vh: grid.H * U + 2 * M,
    widthMm: opts.laserMm > 0 ? opts.laserMm : null,
    bridgeMm: opts.bridgeMm > 0 ? opts.bridgeMm : null,
    textPolys: (textShape() || {}).polys || null,
  };
}
const laserOpts = laserKnot;
// the text box: its size, and whether letter insides would fall out when cut
function textInfo() {
  const tx = textShape();
  let msg = "Type text to place it in the largest rectangle of blocked cells.";
  if (tx && tx.error) msg = tx.error;
  else if (tx) {
    const holes = textOutline(tx.polys, ClipperLib).holes;
    msg = (tx.wMm ? `Text size: ${tx.wMm.toFixed(1)} x ${tx.hMm.toFixed(1)} mm.` : "Text placed.") +
      (holes ? ` Warning: ${holes} letter inside(s) fall out if you cut the text. Engrave it, or use a stencil font.` : " No letter insides fall out when cut.") +
      (tx.missing ? ` Warning: this font has no "${tx.missing}".` : "");
  }
  $e("text-note").textContent = msg;
}
// size of the design in mm; any change to knot or settings makes an earlier test result stale
function laserInfo() {
  textInfo();
  const k = laserOpts();
  $e("laser-size").textContent = k.widthMm
    ? `Design size: ${k.widthMm} x ${(Math.round((k.vh / k.vw) * k.widthMm * 10) / 10)} mm (width x height).`
    : "Enter a width in mm.";
  $e("laser-note").textContent = "Not tested yet. Press Test to check that the board stays in one piece.";
  $e("laser-preview-panel").hidden = true;
}
function laserResult() {
  const r = buildLaserSvg(laserOpts(), ClipperLib);
  $e("laser-note").textContent =
    r.boardPieces === 1
      ? `OK: ${r.ribbons} ribbon outlines. The board stays in one piece.` + (r.bridgeMm ? ` Bridges are ${r.bridgeMm.toFixed(2)} mm wide.` : "")
      : `Warning: the board falls into ${r.boardPieces} pieces. Make the bands narrower or change the knot.`;
  if (r.textHoles) $e("laser-note").textContent += ` Text: ${r.textHoles} letter inside(s) fall out if cut (blue layer).`;
  $e("laser-preview").innerHTML = r.svg;
  $e("laser-preview-panel").hidden = false;
  return r;
}
function saveLaser() {
  const r = laserResult();
  download("celtic-knot-laser.svg", URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })));
}
function savePng() {
  const img = new Image();
  const svg = svgMarkup(true);
  img.onload = () => {
    const c = document.createElement("canvas");
    const scale = 2000 / Math.max(img.width, img.height);
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    download("celtic-knot.png", c.toDataURL("image/png"));
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function initCeltic() {
  loadSettings();
  if (!readUrl()) {
    grid = makeGrid();
    blk = blankBlk();
    st = blank();
    opts.single = opts.single !== false;
    randomKnot();
  }
  chips("tool-chips", TOOLS, "tool", () => {});
  chips("sym-chips", SYMS, "sym", saveSettings);
  chips("look-chips", LOOKS, "look", update);
  chips("style-chips", STYLES, "style", update);
  chips("preset-chips", PRESETS, null, preset);
  $e("cols").value = opts.cols;
  $e("rows").value = opts.rows;
  const showSize = () => {
    $e("cols-val").textContent = opts.cols;
    $e("rows-val").textContent = opts.rows;
  };
  showSize();
  ["cols", "rows"].forEach((id) =>
    $e(id).addEventListener("input", () => {
      opts[id] = +$e(id).value;
      showSize();
      resize();
    }),
  );
  rangeCtl("band", "band", (v) => `${v}%`, update);
  rangeCtl("density", "density", (v) => `${v}%`, () => {});
  checkCtl("o-colors", "colors");
  checkCtl("o-grid", "grid");
  checkCtl("o-flip", "flip");
  $e("o-single").checked = opts.single;
  $e("o-single").addEventListener("change", (e) => ((opts.single = e.target.checked), saveSettings()));
  $e("random").addEventListener("click", randomKnot);
  $e("join").addEventListener("click", () => {
    joinStrands(st, rng(Math.floor(Math.random() * 1e9) + 1));
    update();
  });
  $e("export-png").addEventListener("click", savePng);
  $e("export-svg").addEventListener("click", saveSvg);
  $e("export-laser").addEventListener("click", saveLaser);
  $e("test-laser").addEventListener("click", laserResult);
  // laser and text settings; the width also sets the text margin, so redraw
  const numCtl = (id, key) => {
    $e(id).value = opts[key];
    $e(id).addEventListener("input", () => {
      opts[key] = parseFloat($e(id).value) || 0;
      saveSettings();
      render();
    });
  };
  numCtl("laser-mm", "laserMm");
  numCtl("laser-bridge", "bridgeMm");
  numCtl("text-margin", "textMargin");
  if (!fontList().some((f) => f.name === opts.font) && fontList().length) opts.font = fontList()[0].name;
  $e("font").innerHTML = fontList().map((f) => `<option>${f.name}</option>`).join("");
  $e("font").value = opts.font;
  $e("font").addEventListener("change", () => ((opts.font = $e("font").value), update()));
  $e("text").value = opts.text;
  $e("text").addEventListener("input", () => ((opts.text = $e("text").value), update()));
  const k = $e("knot");
  k.addEventListener("pointerdown", down);
  k.addEventListener("pointermove", move);
  k.addEventListener("pointerup", up);
  k.addEventListener("pointercancel", up);
  update();
}
