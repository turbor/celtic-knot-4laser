#!/usr/bin/env node
// Laser-cutter SVG from a Celtic Knot Maker URL.
// Uses the site's own celtic.js (celtic.js next to this file) for the knot logic.
//
// usage: node laser-svg.js "<url or #fragment>" out.svg [--band 60] [--flip] [--width-mm 200]
//
// Output: one hairline path (no fill, stroke width irrelevant) along every
// boundary between ribbon and black border of the original drawing.
// At each crossing the under ribbon ends where the over ribbon's black border
// ends, so the ribbons are islands and the board (black border + background)
// stays in one piece.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const C = require("clipper-lib");

const args = process.argv.slice(2);
const flag = (n) => args.indexOf(n);
const val = (n, d) => (flag(n) >= 0 ? args[flag(n) + 1] : d);
const pos = args.filter((a, i) => !a.startsWith("--") && !["--band", "--width-mm"].includes(args[i - 1]));
const url = pos[0], outFile = pos[1];
if (!url || !outFile) {
  console.error('usage: node laser-svg.js "<url>" out.svg [--band 60] [--flip] [--width-mm 200]');
  process.exit(1);
}
const hash = url.includes("#") ? url.slice(url.indexOf("#")) : url;

const ctx = vm.createContext({
  document: { getElementById: () => null },
  window: {}, history: {}, localStorage: {}, location: { hash },
  DOMPoint: class {}, URLSearchParams, Uint16Array, console, Math,
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "celtic.js"), "utf8"), ctx);
const run = (code) => vm.runInContext(code, ctx);

run(`opts.band = ${Number(val("--band", 60))}; opts.flip = ${flag("--flip") >= 0};`);
if (!run("readUrl()")) { console.error("could not decode cols/rows/k from the URL"); process.exit(1); }
run("{ const t = trace(grid, st); loops = t.loops; owner = t.owner; }");

// ---- geometry from the site's own numbers
const U = run("U"), M = run("M"), K = 0.45;
const w = U * (0.22 + (run("opts.band") / 100) * 0.4); // band width, as in svgMarkup
const vw = run("grid.W * U + 2 * M"), vh = run("grid.H * U + 2 * M");
const S = 1000; // clipper wants integers

// flatten "M..L..C..Z" into a polyline
function flatten(d) {
  const t = d.match(/[MLCZ]|-?\d+(?:\.\d+)?/g);
  const pts = [];
  let i = 0, cur = null;
  while (i < t.length) {
    const c = t[i++];
    if (c === "M" || c === "L") { cur = [+t[i++], +t[i++]]; pts.push(cur); }
    else if (c === "C") {
      const [x1, y1, x2, y2, x3, y3] = t.slice(i, i + 6).map(Number); i += 6;
      const [x0, y0] = cur;
      for (let s = 1; s <= 16; s++) {
        const u = s / 16, v = 1 - u;
        pts.push([
          v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3,
          v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3,
        ]);
      }
      cur = [x3, y3];
    }
  }
  pts.pop(); // closing point equals the first
  return pts;
}

const loopPaths = run("loops.map((pts) => loopPath(pts, " + K + "))");
const co = new C.ClipperOffset(2, 0.05 * S);
for (const d of loopPaths) {
  co.AddPath(flatten(d).map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })), C.JoinType.jtRound, C.EndType.etClosedLine);
}
const stroked = new C.Paths();
co.Execute(stroked, (w / 2) * S);

const ow = run("Math.max(1.5, U * 0.07)"); // black border width, as in svgMarkup

// the over band's black border where it covers the under band: two w x ow rectangles per crossing
const crossings = run(`innerCrossings(grid).filter(([X, Y]) => st[idx(grid, X, Y)] === CROSS).map(([X, Y]) => {
  const back = (X % 2 === 0) !== opts.flip;
  return back ? [P(X - 0.5, Y - 0.5), P(X + 0.5, Y + 0.5)] : [P(X - 0.5, Y + 0.5), P(X + 0.5, Y - 0.5)];
})`);
const gaps = new C.Paths();
for (const [a, b] of crossings) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const pt = (td, tn) => ({ X: Math.round((c[0] + td * d[0] + tn * n[0]) * S), Y: Math.round((c[1] + td * d[1] + tn * n[1]) * S) });
  for (const [lo, hi] of [[w / 2, w / 2 + ow], [-w / 2 - ow, -w / 2]]) {
    gaps.push([pt(-w / 2, lo), pt(w / 2, lo), pt(w / 2, hi), pt(-w / 2, hi)]);
  }
}

const clip = new C.Clipper();
clip.AddPaths(stroked, C.PolyType.ptSubject, true);
clip.AddPaths(gaps, C.PolyType.ptClip, true);
const ribbons = new C.Paths();
clip.Execute(C.ClipType.ctDifference, ribbons, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);

// is the board (everything that is not ribbon) still one piece?
const board = new C.Paths();
const bb = [{ X: 0, Y: 0 }, { X: Math.round(vw * S), Y: 0 }, { X: Math.round(vw * S), Y: Math.round(vh * S) }, { X: 0, Y: Math.round(vh * S) }];
const c2 = new C.Clipper();
c2.AddPath(bb, C.PolyType.ptSubject, true);
c2.AddPaths(ribbons, C.PolyType.ptClip, true);
c2.Execute(C.ClipType.ctDifference, board, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
const boardPieces = board.filter((p) => C.Clipper.Orientation(p)).length;

const f = (v) => (Math.round(v * 100) / 100).toString();
let cut = "";
for (const p of ribbons) cut += "M" + p.map((q) => f(q.X / S) + " " + f(q.Y / S)).join("L") + "Z";

const mm = val("--width-mm", null);
const size = mm ? ` width="${mm}mm" height="${f((vh / vw) * mm)}mm"` : ` width="${f(vw)}" height="${f(vh)}"`;
const style = 'fill="none" stroke-width="0.1" vector-effect="non-scaling-stroke"';
fs.writeFileSync(
  outFile,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(vw)} ${f(vh)}"${size}>` +
    `<path id="cut" ${style} stroke="#ff0000" d="${cut}"/>` +
    `</svg>`,
);
console.log(`wrote ${outFile}: ${loopPaths.length} strand(s), ${ribbons.length} ribbon contours, board pieces (incl. wood islands): ${boardPieces}`);
