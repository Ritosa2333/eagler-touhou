#!/bin/bash
set -euo pipefail
dir=/var/tmp/issue344-nat34-experiment
case "$1" in a|b) net=(ip netns exec "e344x$1");; *) exit 2;; esac
id="$1"
profile=$(mktemp -d "$dir/peer-$id-XXXXXXXX")
chown nobody:nogroup "$profile"
export LD_LIBRARY_PATH="$dir/root/usr/lib/x86_64-linux-gnu"
exec systemd-run --scope --quiet --unit="e344x-browser-$id" -p MemoryMax=384M -p CPUQuota=65% "${net[@]}" setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$profile" nice -n 12 "$dir/chrome-headless-shell-linux64/chrome-headless-shell" --no-sandbox --disable-dev-shm-usage --disable-background-networking --disable-gpu --no-proxy-server --no-first-run --headless --remote-debugging-pipe --user-data-dir="$profile" about:blank 3<&0 4>&1 1>/dev/null 2>"$dir/browser-$id.log"
