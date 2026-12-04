#!/usr/bin/env node
// Laser-cutter SVG from a Celtic Knot Maker URL (command line).
// Uses the same code as the local page: site/js/celtic.js (knot logic) and
// site/js/laser-core.js (laser geometry).
//
// usage: node laser-svg.js "<url or #fragment>" out.svg [--band 60] [--flip] [--width-mm 200] [--bridge-mm 1] [--margin-mm 3]
// Text (t= and f= in the URL) uses the fonts in site/js/fonts.js. [--bridge-mm 1]
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const C = require("clipper-lib");
const { buildLaserSvg } = require("./site/js/laser-core.js");

const args = process.argv.slice(2);
const flag = (n) => args.indexOf(n);
const val = (n, d) => (flag(n) >= 0 ? args[flag(n) + 1] : d);
const pos = args.filter((a, i) => !a.startsWith("--") && !["--band", "--width-mm", "--bridge-mm", "--margin-mm"].includes(args[i - 1]));
const url = pos[0], outFile = pos[1];
if (!url || !outFile) {
  console.error('usage: node laser-svg.js "<url>" out.svg [--band 60] [--flip] [--width-mm 200] [--bridge-mm 1] [--margin-mm 3]');
  process.exit(1);
}
const hash = url.includes("#") ? url.slice(url.indexOf("#")) : url;

const ctx = vm.createContext({
  document: { getElementById: () => null },
  window: {}, history: {}, localStorage: {}, location: { hash },
  DOMPoint: class {}, URLSearchParams, TextDecoder, atob, console,
});
for (const f of ["opentype.js", "fonts.js", "laser-core.js", "celtic.js"])
  vm.runInContext(fs.readFileSync(path.join(__dirname, "site/js", f), "utf8"), ctx, { filename: f });
const run = (code) => vm.runInContext(code, ctx);

const mm = val("--width-mm", null);
run(`opts.band = ${Number(val("--band", 60))}; opts.flip = ${flag("--flip") >= 0};
  opts.laserMm = ${mm ? Number(mm) : 0}; opts.bridgeMm = ${Number(val("--bridge-mm", 1))}; opts.textMargin = ${Number(val("--margin-mm", 3))};`);
if (!run("readUrl()")) { console.error("could not decode cols/rows/k from the URL"); process.exit(1); }

const tx = run("textShape()");
if (tx && tx.error) console.error("text: " + tx.error);
if (tx && tx.missing) console.error(`text: the font has no "${tx.missing}"`);
const r = buildLaserSvg(run("laserKnot()"), C);
fs.writeFileSync(outFile, r.svg);
console.log(`wrote ${outFile}: ${r.strands} strand(s), ${r.ribbons} ribbon contours, board pieces (incl. wood islands): ${r.boardPieces}` + (r.bridgeMm ? `, bridge ${r.bridgeMm.toFixed(2)} mm` : "") +
  (r.textHoles !== null ? `, text: ${r.textHoles} letter inside(s) fall out if cut` : ""));
