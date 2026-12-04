import json, socket, subprocess, sys
root = '/var/tmp/issue344-nat34-experiment'
for line in sys.stdin:
    request = json.loads(line)
    try:
        if request.get('op') == 'probe':
            result = []
            for side in 'ab':
                raw = subprocess.check_output(['ip', 'netns', 'exec', 'e344x' + side, 'python3', root + '/stun.py', 'probe'], text=True, timeout=5)
                result.append(json.loads(raw))
        else:
            result = []
            for side in request['sides'].split(','):
                command = request.get('command', {})
                if side in command:
                    command = command[side]
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
                    s.settimeout(5)
                    s.connect(root + '/nat-' + side + '.sock')
                    s.sendall(json.dumps(command).encode())
                    parts = []
                    while True:
                        data = s.recv(65536)
                        if not data:
                            break
                        parts.append(data)
                    result.append(json.loads(b''.join(parts)))
            if ',' not in request['sides']:
                result = result[0]
        response = {'id': request['id'], 'result': result}
    except Exception as exc:
        response = {'id': request['id'], 'error': str(exc)}
    print(json.dumps(response), flush=True)
