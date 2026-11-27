#!/usr/bin/env node
// Laser-cutter SVG from a Celtic Knot Maker URL (command line).
// Uses the same code as the local page: site/js/celtic.js (knot logic) and
// site/js/laser-core.js (laser geometry).
//
// usage: node laser-svg.js "<url or #fragment>" out.svg [--band 60] [--flip] [--width-mm 200] [--bridge-mm 1]
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const C = require("clipper-lib");
const { buildLaserSvg } = require("./site/js/laser-core.js");

const args = process.argv.slice(2);
const flag = (n) => args.indexOf(n);
const val = (n, d) => (flag(n) >= 0 ? args[flag(n) + 1] : d);
const pos = args.filter((a, i) => !a.startsWith("--") && !["--band", "--width-mm", "--bridge-mm"].includes(args[i - 1]));
const url = pos[0], outFile = pos[1];
if (!url || !outFile) {
  console.error('usage: node laser-svg.js "<url>" out.svg [--band 60] [--flip] [--width-mm 200] [--bridge-mm 1]');
  process.exit(1);
}
const hash = url.includes("#") ? url.slice(url.indexOf("#")) : url;

const ctx = vm.createContext({
  document: { getElementById: () => null },
  window: {}, history: {}, localStorage: {}, location: { hash },
  DOMPoint: class {}, URLSearchParams, Uint16Array, console, Math,
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "site/js/celtic.js"), "utf8"), ctx);
const run = (code) => vm.runInContext(code, ctx);

run(`opts.band = ${Number(val("--band", 60))}; opts.flip = ${flag("--flip") >= 0};`);
if (!run("readUrl()")) { console.error("could not decode cols/rows/k from the URL"); process.exit(1); }

const knot = run("laserKnot()");
const mm = val("--width-mm", null);
knot.widthMm = mm ? Number(mm) : null;
knot.bridgeMm = Number(val("--bridge-mm", 1));
const r = buildLaserSvg(knot, C);
fs.writeFileSync(outFile, r.svg);
console.log(`wrote ${outFile}: ${r.strands} strand(s), ${r.ribbons} ribbon contours, board pieces (incl. wood islands): ${r.boardPieces}` + (r.bridgeMm ? `, bridge ${r.bridgeMm.toFixed(2)} mm` : ""));
