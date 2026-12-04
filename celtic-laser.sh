#!/usr/bin/env bash
# Wrapper around laser-svg.js: validates arguments, then runs it.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<EOF
Usage: $(basename "$0") [options] <url> <output.svg>

Turns a Celtic Knot Maker URL into an SVG for a laser cutter.

Arguments:
  url           address of the knot, e.g. 'https://evoluteur.github.io/celtic-knot-maker/#cols=13&rows=6&k=...'
                (quote it, otherwise bash cuts it at the first &)
  output.svg    file to write

Options:
  -w, --width-mm N   width of the SVG in millimetres (number > 0). Default: pixel units
  -g, --bridge-mm N  width of the wood bridge between an under ribbon end and the over ribbon,
                     in mm (number > 0, needs --width-mm). Default: 1
  -m, --margin-mm N  space between text and ribbons in mm (number >= 0). Default: 3
                     (the text itself comes from the URL: t= text, f= font)
  -b, --band N       band width setting of the site, 0-100 in steps of 5. Default: 60
  -f, --flip         swap over and under (the site's "flip" setting)
  -h, --help         show this help

Example:
  $(basename "$0") -w 200 'https://evoluteur.github.io/celtic-knot-maker/#cols=13&rows=6&k=aatcg...' knot.svg
EOF
}

die() { echo "error: $*" >&2; echo >&2; usage >&2; exit 1; }

width=""; bridge=1; margin=3; band=60; flip=0; pos=()

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    -f|--flip) flip=1; shift ;;
    -w|--width-mm) [ $# -ge 2 ] || die "$1 needs a value"; width="$2"; shift 2 ;;
    -g|--bridge-mm) [ $# -ge 2 ] || die "$1 needs a value"; bridge="$2"; shift 2 ;;
    -m|--margin-mm) [ $# -ge 2 ] || die "$1 needs a value"; margin="$2"; shift 2 ;;
    -b|--band) [ $# -ge 2 ] || die "$1 needs a value"; band="$2"; shift 2 ;;
    -*) die "unknown option: $1" ;;
    *) pos+=("$1"); shift ;;
  esac
done

[ ${#pos[@]} -eq 2 ] || die "expected 2 arguments (url and output file), got ${#pos[@]}"
url="${pos[0]}"; out="${pos[1]}"

case "$url" in
  *"#"*cols=*rows=*k=*) ;;
  *) die "url must contain a fragment like #cols=..&rows=..&k=.. (did you quote it?)" ;;
esac
case "$out" in
  *.svg) ;;
  *) die "output file must end in .svg" ;;
esac
[ -d "$(dirname "$out")" ] || die "directory of the output file does not exist: $(dirname "$out")"

[[ "$band" =~ ^[0-9]+$ ]] && [ "$band" -le 100 ] && [ $((band % 5)) -eq 0 ] \
  || die "--band must be 0-100 in steps of 5, got '$band'"
if [ -n "$width" ]; then
  [[ "$width" =~ ^[0-9]+([.][0-9]+)?$ ]] && awk "BEGIN{exit !($width > 0)}" \
    || die "--width-mm must be a number > 0, got '$width'"
fi

[[ "$bridge" =~ ^[0-9]+([.][0-9]+)?$ ]] && awk "BEGIN{exit !($bridge > 0)}" \
  || die "--bridge-mm must be a number > 0, got '$bridge'"

[[ "$margin" =~ ^[0-9]+([.][0-9]+)?$ ]] || die "--margin-mm must be a number >= 0, got '$margin'"

command -v node >/dev/null || die "node is not installed"
[ -d "$DIR/node_modules/clipper-lib" ] || die "missing dependency, run: (cd '$DIR' && npm install)"

cmd=(node "$DIR/laser-svg.js" "$url" "$out" --band "$band" --bridge-mm "$bridge" --margin-mm "$margin")
[ "$flip" -eq 1 ] && cmd+=(--flip)
[ -n "$width" ] && cmd+=(--width-mm "$width")
"${cmd[@]}"
