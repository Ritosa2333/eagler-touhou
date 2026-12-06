import os, sys, struct, socket, select, json
COOKIE = 554869826
ips = ['198.18.0.1', '198.18.0.2']

def serve():
    sockets = []
    same_address = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    same_address.bind((ips[0], 3477))
    for address in ips:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.bind((address, 3478))
        sockets.append(s)
    while True:
        for s in select.select(sockets, [], [])[0]:
            msg, src = s.recvfrom(2048)
            if len(msg) < 20 or msg[:2] != b'\x00\x01' or msg[4:8] != struct.pack('!I', COOKIE):
                continue
            addr = struct.pack('!BBHI', 0, 1, src[1] ^ COOKIE >> 16, int.from_bytes(socket.inet_aton(src[0]), 'big') ^ COOKIE)
            s.sendto(struct.pack('!HHI', 257, 12, COOKIE) + msg[8:20] + struct.pack('!HH', 32, 8) + addr, src)
            if s is sockets[0] and msg[8:12] == b'QA34':
                sockets[1].sendto(b'UNCONTACTED' + msg[8:20], src)
                same_address.sendto(b'SAMEADDRESS' + msg[8:20], src)

def probe():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(0.4)
    ports = []
    uncontacted = False
    same_address = False
    for ip in ips:
        tid = b'QA34' + os.urandom(8)
        s.sendto(struct.pack('!HHI', 1, 0, COOKIE) + tid, (ip, 3478))
        while True:
            try:
                m, source = s.recvfrom(1024)
            except socket.timeout:
                break
            if m == b'UNCONTACTED' + tid and source[0] == ips[1]:
                uncontacted = True
            if m == b'SAMEADDRESS' + tid and source == (ips[0], 3477):
                same_address = True
            if len(m) == 32 and m[:2] == b'\x01\x01' and (m[8:20] == tid):
                ports.append(struct.unpack('!H', m[26:28])[0] ^ COOKIE >> 16)
    assert len(ports) == 2, ports
    print(json.dumps(dict(sameMapping=ports[0] == ports[1], acceptedUncontactedSource=uncontacted, acceptedNewPortOnContactedAddress=same_address)))
if sys.argv[1] == 'serve':
    serve()
else:
    probe()
