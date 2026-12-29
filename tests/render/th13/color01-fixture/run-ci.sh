#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
outer_root="$(cd "$here/../../../../.." && pwd)"
port="${PWD##*/}"
case "$port" in
  th13|th13-mp) ;;
  *) echo "Run from ports/th13 or ports/th13-mp" >&2; exit 2;;
esac
fixture_rel="../../tests/render/th13/color01-fixture"

if [[ -f /run/.containerenv ]]; then
  echo "run-ci.sh is a host entry; use 'make exec' / 'make shot' inside containers" >&2
  exit 2
fi

make -C "$outer_root" exec CMD="cd eagler-touhou/ports/$port && bash $fixture_rel/build.sh"
make -C "$outer_root" shot CMD="cd eagler-touhou/ports/$port && node $fixture_rel/run-shot.mjs"
