#!/bin/bash
set -euo pipefail
dir=/var/tmp/issue344-nat34-experiment
prefix=e344x
ns(){ ip netns exec "$prefix$1" "${@:2}"; }
case "$1" in
start)
 for n in hub a b ra rb; do ip netns add "$prefix$n"; ns "$n" ip link set lo up; done
 ns hub ip link add name bridge0 type bridge
 for i in 1 2; do ns hub ip addr add "198.18.0.$i/24" dev bridge0; done
 ns hub ip link set bridge0 up
 for side in a b; do
  i=1; [[ "$side" != b ]] || i=2
  ns hub ip link add name "port$side" type veth peer name wan netns "$prefix""r$side"
  ns hub ip link set "port$side" master bridge0
  ns hub ip link set "port$side" up
  ns "r$side" ip addr add "198.18.0.1$i/24" dev wan
  ns "r$side" ip link set wan up
  ns "r$side" ip link add name lan type veth peer name eth0 netns "$prefix$side"
  ns "r$side" ip addr add "10.36.$i.1/24" dev lan
  ns "r$side" ip link set lan up
  ns "$side" ip addr add "10.36.$i.2/24" dev eth0
  ns "$side" ip link set eth0 up
  ns "$side" ip route add default via "10.36.$i.1"
  ns "$side" sysctl -qw 'net.ipv4.ip_local_port_range=40000 40031'
  ns "r$side" sysctl -qw net.ipv4.ip_forward=1
  for device in all default lan wan; do
   ns "r$side" sysctl -qw "net.ipv4.conf.$device.rp_filter=0" "net.ipv4.conf.$device.accept_local=1"
  done
  ns "r$side" iptables -t raw -A PREROUTING -p udp -j NOTRACK
  ns "r$side" iptables -t raw -A PREROUTING -p udp -j NFQUEUE --queue-num 34
  systemd-run --quiet --unit="e344x-nat-$side" -p RuntimeMaxSec=3600 -p MemoryMax=96M ip netns exec "$prefix""r$side" env LD_LIBRARY_PATH="$dir/root/usr/lib/x86_64-linux-gnu" PYTHONPATH="$dir/root/usr/lib/python3/dist-packages" python3 "$dir/nat.py" "$side"
  systemd-run --quiet --unit="e344x-http-$side" -p RuntimeMaxSec=3600 -p MemoryMax=64M ip netns exec "$prefix$side" setpriv --reuid=nobody --regid=nogroup --clear-groups python3 -m http.server 9899 --bind 127.0.0.1 --directory "$dir"
 done
 systemd-run --quiet --unit=e344x-stun -p RuntimeMaxSec=3600 -p MemoryMax=64M ip netns exec e344xhub setpriv --reuid=nobody --regid=nogroup --clear-groups python3 "$dir/stun.py" serve
 systemd-run --quiet --unit=e344x-turn -p RuntimeMaxSec=3600 -p MemoryMax=128M ip netns exec e344xhub env LD_LIBRARY_PATH="$dir/root/usr/lib/x86_64-linux-gnu" "$dir/root/usr/bin/turnserver" --listening-ip=198.18.0.1 --relay-ip=198.18.0.1 --listening-port=3479 --realm=qa.invalid --lt-cred-mech --user=test:test-secret --no-cli --no-tls --no-dtls --no-tcp-relay --min-port=49300 --max-port=49363 --allow-loopback-peers --no-multicast-peers --log-file=stdout --simple-log --pidfile="$dir/turn.pid"
 ;;
probe)
 for side in a b; do ns "$side" python3 "$dir/stun.py" probe; done
 ;;
stop)
 for unit in e344x-browser-a.scope e344x-browser-b.scope e344x-http-a e344x-http-b e344x-stun e344x-turn e344x-nat-a e344x-nat-b; do systemctl stop "$unit" 2>/dev/null || true; done
 for n in a b ra rb hub; do
  if ip netns list | cut -d' ' -f1 | grep -qx "$prefix$n"; then ip netns del "$prefix$n"; fi
 done
 ;;
esac
