// Laser-cutter SVG geometry, shared by the page (browser) and laser-svg.js (node).
//
// Cuts run along every boundary between a ribbon and its black border in the
// original drawing. At each crossing the under ribbon stops where the over
// ribbon's black border ends, so the ribbons are islands and the board
// (black border + background) stays in one piece.
//
// buildLaserSvg(k, ClipperLib) with k = {
//   loopPaths: SVG path strings ("M..L..C..Z") of the strand centre lines,
//   crossings: [[a, b], ...] end points of the over band at every crossing,
//   w: ribbon width, ow: black border width, vw/vh: drawing size,
//   widthMm: optional output width in mm,
//   bridgeMm: optional width of the wood bridge between an under ribbon end and the over ribbon (needs widthMm),
//   textPolys: optional text outlines, [[[x, y], ...], ...] in drawing units
// }
// The text goes into its own blue path, so the laser software can cut or engrave it.
(function (root) {
  const S = 1000; // clipper wants integers

  function flatten(d) {
    const t = d.match(/[MLCZ]|-?\d+(?:\.\d+)?/g);
    const pts = [];
    let i = 0, cur = null;
    while (i < t.length) {
      const c = t[i++];
      if (c === "M" || c === "L") {
        cur = [+t[i++], +t[i++]];
        pts.push(cur);
      } else if (c === "C") {
        const [x1, y1, x2, y2, x3, y3] = t.slice(i, i + 6).map(Number);
        i += 6;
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

  // the text merged into outlines; every hole (the inside of an O, A, e...) falls out when the text is cut
  function textOutline(polys, C) {
    const NZ = C.PolyFillType.pftNonZero;
    const c = new C.Clipper();
    c.AddPaths(polys.map((p) => p.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }))), C.PolyType.ptSubject, true);
    const out = new C.Paths();
    c.Execute(C.ClipType.ctUnion, out, NZ, NZ);
    return { paths: out, holes: out.filter((p) => !C.Clipper.Orientation(p)).length };
  }

  function buildLaserSvg(k, C) {
    const { w, vw, vh } = k;
    // with a size in mm the black border (the wood bridge) gets its own width in mm
    const ow = k.widthMm && k.bridgeMm ? (k.bridgeMm * vw) / k.widthMm : k.ow;
    const f = (v) => (Math.round(v * 100) / 100).toString();

    const co = new C.ClipperOffset(2, 0.05 * S);
    for (const d of k.loopPaths) {
      co.AddPath(flatten(d).map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })), C.JoinType.jtRound, C.EndType.etClosedLine);
    }
    const stroked = new C.Paths();
    co.Execute(stroked, (w / 2) * S);

    // the over band's black border where it covers the under band: two w x ow rectangles per crossing
    const gaps = new C.Paths();
    for (const [a, b] of k.crossings) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
      const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const pt = (td, tn) => ({ X: Math.round((c[0] + td * d[0] + tn * n[0]) * S), Y: Math.round((c[1] + td * d[1] + tn * n[1]) * S) });
      // reach past the under band's edges, so rounding never leaves a sliver joining the pieces
      const e = w / 2 + ow;
      for (const [lo, hi] of [[w / 2, w / 2 + ow], [-w / 2 - ow, -w / 2]]) {
        gaps.push([pt(-e, lo), pt(e, lo), pt(e, hi), pt(-e, hi)]);
      }
    }

    const NZ = C.PolyFillType.pftNonZero;
    const clip = new C.Clipper();
    clip.AddPaths(stroked, C.PolyType.ptSubject, true);
    clip.AddPaths(gaps, C.PolyType.ptClip, true);
    const ribbons = new C.Paths();
    clip.Execute(C.ClipType.ctDifference, ribbons, NZ, NZ);

    // is the board (everything that is not ribbon) still one piece?
    const board = new C.Paths();
    const W = Math.round(vw * S), H = Math.round(vh * S);
    const c2 = new C.Clipper();
    c2.AddPath([{ X: 0, Y: 0 }, { X: W, Y: 0 }, { X: W, Y: H }, { X: 0, Y: H }], C.PolyType.ptSubject, true);
    c2.AddPaths(ribbons, C.PolyType.ptClip, true);
    c2.Execute(C.ClipType.ctDifference, board, NZ, NZ);
    const boardPieces = board.filter((p) => C.Clipper.Orientation(p)).length;

    const pathData = (paths) => paths.map((p) => "M" + p.map((q) => f(q.X / S) + " " + f(q.Y / S)).join("L") + "Z").join("");
    const cut = pathData(ribbons);
    const text = k.textPolys && k.textPolys.length ? textOutline(k.textPolys, C) : null;
    const mm = k.widthMm;
    const size = mm ? ` width="${mm}mm" height="${f((vh / vw) * mm)}mm"` : ` width="${f(vw)}" height="${f(vh)}"`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(vw)} ${f(vh)}"${size}>` +
      `<path id="cut" fill="#ff0000" fill-rule="evenodd" stroke="#ff0000" stroke-width="0.1" vector-effect="non-scaling-stroke" d="${cut}"/>` +
      (text ? `<path id="text" fill="#0000ff" fill-rule="evenodd" stroke="#0000ff" stroke-width="0.1" vector-effect="non-scaling-stroke" d="${pathData(text.paths)}"/>` : "") +
      `</svg>`;
    return {
      svg, ribbons: ribbons.length, boardPieces, strands: k.loopPaths.length, bridgeMm: mm ? (ow * mm) / vw : null,
      textHoles: text ? text.holes : null,
    };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { buildLaserSvg, textOutline };
  else (root.buildLaserSvg = buildLaserSvg), (root.textOutline = textOutline);
})(typeof self !== "undefined" ? self : this);
