"""Check the two published executables with isolated Windows profile data."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen
from uuid import uuid4

@contextmanager
def launch(version, root):
    original = Path(f'Inyeon-{version}-Windows-x64.exe')
    digest = Path(str(original) + '.sha256').read_text().split()[0]
    assert hashlib.sha256(original.read_bytes()).hexdigest() == digest
    exe = root / ('인연록 ' + version + '.exe')
    shutil.copyfile(original, exe)
    out = root / 'output.log'
    with out.open('wb') as log:
        proc = subprocess.Popen([str(exe), '--no-browser'], cwd=root,
            env=dict(os.environ, LOCALAPPDATA=str(root)), stdout=log,
            stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
        try:
            for _ in range(150):
                data = out.read_bytes()
                match = re.search(rb'http://127\.0\.0\.1:\d+', data)
                if match:
                    break
                if proc.poll() is not None:
                    raise RuntimeError(data)
                time.sleep(.2)
            if not match:
                raise RuntimeError('Timed out waiting for game')
            url = match[0].decode()
            with urlopen(url + '/healthz', timeout=5) as health:
                assert health.headers.get('X-Inyeon-Local') == version
                assert health.read() == b'ok'
            def api(op, **details):
                body = json.dumps(dict(op=op, id=str(uuid4()), **details)).encode()
                req = Request(url + '/api', body,
                    {'Content-Type':'application/json', 'Origin':url})
                with urlopen(req, timeout=6) as response:
                    return json.load(response)
            yield api
        finally:
            if proc.poll() is None:
                subprocess.run(['taskkill','/T','/F','/PID',str(proc.pid)],check=True)
            proc.wait(10)

def play(old):
    with tempfile.TemporaryDirectory(prefix='인연록 테스트 ') as name:
        root = Path(name)
        with launch(old, root) as send:
            state = send('state')
            assert state['solo'] and not state['dolls']
            params = dict(w=state['w'], account=state['local'])
            doll = send('join', side=0, **params)['dolls'][0]
            send('place', index=0, doll=doll['id'], **params)
            hit = send('hit', count=5, index=0, doll=doll['id'], **params)
            assert hit['dolls'][0]['n'][0]['h'] == 5
        with launch("2.3", root) as send:
            state = send('state')
            assert state['local'] == params['account']
            assert state['dolls'][0]['n'][0]['h'] == 5
            assert send('copy', **params)['copy']['n'][0]['left'] > 0
        print('PASS', old, 'to 2.3')

if __name__ == '__main__':
    if os.name != 'nt':
        raise SystemExit('Run on a Windows x64 test machine.')
    play("2.3")
    play("2.2")
