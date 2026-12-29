#!/usr/bin/env bash
# 本机编译 harness 并运行整套测试，或用仓库选测入口运行指定的文件和用例。
# bash tests/th16/run.sh [tests/th16/harness/rng.test.mjs -t 'step32 seed 0']
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
port="$root/ports/th16"
if [[ -z "${TH16_HARNESS:-}" ]]; then
  build="$root/artifacts/tests/th16"
  mkdir -p "$build"
  "${CXX:-clang++}" -std=c++17 -O2 -fno-exceptions -fno-rtti -ffp-contract=off -fsigned-char -Wall -Wextra \
    -I"$port/web/cpp" -o "$build/harness" "$here/harness/harness.cpp" "$port"/web/cpp/game/*.cpp
  export TH16_HARNESS="$build/harness"
fi
if (( $# )); then
  exec node "$root/tools/ports/required-tests.mjs" "$@"
fi
exec node --test --test-concurrency=1 "$here"/harness/*.test.mjs
