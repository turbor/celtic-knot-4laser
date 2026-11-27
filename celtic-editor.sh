#!/usr/bin/env bash
# Opens the local Celtic Knot Maker (with the "Download laser SVG" button) in your browser.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<USAGE
Usage: $(basename "$0") [-h]

Opens site/index.html in your default browser (via xdg-open). No internet needed.
Draw the knot, then use "Download laser SVG" in the Save panel.

Options:
  -h, --help   show this help
USAGE
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  "") ;;
  *) echo "error: unknown argument: $1" >&2; echo >&2; usage >&2; exit 1 ;;
esac

command -v xdg-open >/dev/null || { echo "error: xdg-open is not installed" >&2; exit 1; }
[ -f "$DIR/site/index.html" ] || { echo "error: $DIR/site/index.html not found" >&2; exit 1; }
xdg-open "file://$DIR/site/index.html"
