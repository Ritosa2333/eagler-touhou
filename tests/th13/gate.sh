#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
container="$root/ports/th13/tools/container.sh"
usage() { echo '用法 | bash tests/th13/gate.sh --normal|--mp [--browser]'; }
flags=()
case "${1:-}" in
  --normal) variant=normal ;;
  --mp) variant=multiplayer; flags+=(--mp) ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac
shift
if (( $# > 1 )) || [[ $# == 1 && $1 != --browser ]]; then usage >&2; exit 2; fi

gate=(node ../../tests/th13/gate.mjs --variant "$variant")
"$container" "${flags[@]}" "${gate[@]}" --group all --prepare
if [[ $# == 1 ]]; then
  "$container" --shot "${flags[@]}" "${gate[@]}" --group browser
fi
