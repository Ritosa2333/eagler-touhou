import json, os, random, select, signal, socket, struct, sys
from collections import Counter
from netfilterqueue import NetfilterQueue
side = sys.argv[1]
root = '/var/tmp/issue344-nat34-experiment'
private = '10.36.' + ('1' if side == 'a' else '2') + '.2'
public = '198.18.0.' + ('11' if side == 'a' else '12')
mode = 'nat3'
maps = {}
reverse = {}
next_ports = {}
events = []
counts = Counter()
epoch = 0
reused = set()
rng = random.Random(344)

def checksum(data):
    values = struct.unpack('!' + str(len(data) // 2) + 'H', data)
    total = sum(values)
    while total >> 16:
        total = (total & 65535) + (total >> 16)
    return ~total & 65535

def rewrite(packet, data, header, address, port, outgoing):
    offset = 12 if outgoing else 16
    data[offset:offset + 4] = socket.inet_aton(address)
    struct.pack_into('!H', data, header + (0 if outgoing else 2), port)
    data[header + 6:header + 8] = b'\x00\x00'
    data[10:12] = b'\x00\x00'
    struct.pack_into('!H', data, 10, checksum(bytes(data[:header])))
    packet.set_payload(bytes(data))
    packet.accept()

def choose_port(local, remote):
    used = lambda p: any((m['local'] != local for m in reverse.get(p, [])))
    if mode in ('nat3', 'address', 'open', 'preserve'):
        p = local[1]
    elif mode == 'random':
        p = rng.randint(20000, 60000)
    else:
        p = next_ports.get(local, local[1])
    while used(p) or (mode != 'preserve' and reverse.get(p)):
        p = 20000 if p >= 60000 else p + 1
    next_ports[local] = p + 1
    return p

def handle(packet):
    data = bytearray(packet.get_payload())
    if len(data) < 28 or data[0] >> 4 != 4 or data[9] != 17:
        packet.accept()
        return
    header = (data[0] & 15) * 4
    if len(data) < header + 8 or struct.unpack_from('!H', data, 6)[0] & 16383:
        packet.drop()
        return
    src, dst = (socket.inet_ntoa(data[12:16]), socket.inet_ntoa(data[16:20]))
    sport, dport = struct.unpack_from('!HH', data, header)
    if src == private:
        if not dst.startswith('198.18.0.'):
            packet.drop()
            return
        local = (src, sport)
        remote = (dst, dport)
        key = (local, remote if mode in ('seq', 'random', 'preserve') else None)
        record = maps.get(key)
        if record is None:
            p = choose_port(local, remote)
            record = {'local': local, 'remote': remote if key[1] else None, 'port': p, 'destinations': set(), 'epoch': epoch}
            maps[key] = record
            reverse.setdefault(p, []).append(record)
            events.append({'localPort': sport, 'destination': remote, 'publicPort': p})
            counts['allocations'] += 1
        else:
            counts['existingMappingPackets'] += 1
            if record['epoch'] != epoch:
                reused.add((sport, dst, dport, record['port']))
        record['destinations'].add(remote)
        counts['out'] += 1
        rewrite(packet, data, header, public, record['port'], True)
    elif dst == public:
        remote = (src, sport)
        candidates = reverse.get(dport, [])

        def allowed(mapping):
            if mapping['remote']:
                return mapping['remote'] == remote
            if mode == 'open':
                return True
            if mode == 'address':
                return any((t[0] == src for t in mapping['destinations']))
            return remote in mapping['destinations']
        record = next((m for m in candidates if allowed(m)), None)
        if record is None:
            counts['blocked'] += 1
            packet.drop()
            return
        counts['in'] += 1
        rewrite(packet, data, header, private, record['local'][1], False)
    else:
        packet.accept()

def reset():
    maps.clear()
    reverse.clear()
    next_ports.clear()
    events.clear()
    counts.clear()
    reused.clear()
    rng.seed(344)
control = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
control.bind(root + '/nat-' + side + '.sock')
control.listen()
queue = NetfilterQueue()
queue.bind(34, handle)
running = True

def stop(*_):
    global running
    running = False
signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)
try:
    while running:
        ready = select.select([queue.get_fd(), control], [], [], 0.5)[0]
        if queue.get_fd() in ready:
            queue.run(block=False)
        if control in ready:
            client, _ = control.accept()
            with client:
                command = json.loads(client.recv(8192))
                if 'mode' in command:
                    mode = command['mode']
                    reset()
                if command.get('reset'):
                    reset()
                if command.get('beginRound'):
                    epoch += 1
                    counts.clear()
                    reused.clear()
                result = {'mode': mode, 'epoch': epoch, 'counts': dict(counts), 'mappings': len(maps), 'reusedMappings': sorted(reused), 'allocations': events[-300:]}
                client.sendall(json.dumps(result).encode())
finally:
    queue.unbind()
    control.close()
    os.unlink(root + '/nat-' + side + '.sock')
