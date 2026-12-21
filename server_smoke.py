"""Windows CI smoke test. Keep all temporary invitation codes in memory."""
from contextlib import closing, contextmanager
from hashlib import sha256
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time
from uuid import uuid4

FILE = Path('Inyeon-Server-2.3-Windows-x64.exe')
HOST, PORT = '127.0.0.1', 3188
URL = f'http://{HOST}:{PORT}'
INVITE = re.compile(rb'(?<![\da-f])(?:[\da-f]{4}-){7}[\da-f]{4}(?![\da-f])', re.I)


def client():
    cookie = None

    def send(op, expected=200, **values):
        nonlocal cookie
        headers = {'Content-Type': 'application/json', 'Origin': URL}
        if cookie:
            headers['Cookie'] = cookie
        body = json.dumps(dict(op=op, id=str(uuid4()), **values)).encode()
        with closing(HTTPConnection(HOST, PORT, timeout=6)) as conn:
            conn.request('POST', '/api', body, headers)
            response = conn.getresponse()
            assert response.status == expected, f'{op} returned HTTP {response.status}'
            if op == 'login' and expected == 200:
                token = response.getheader('Set-Cookie', '')
                assert 'HttpOnly' in token and 'SameSite=Strict' in token
                cookie = token.split(';')[0]
            return json.loads(response.read())

    return send


def login(code):
    send = client()
    assert send('login', code=code)['ok']
    state = send('state')
    assert state['solo'] is False
    return send, state


@contextmanager
def launch(exe, root, first):
    # No terminal output, command-line codes, or console transcript on disk.
    proc = subprocess.Popen(
        [str(exe), '--no-browser'], cwd=root,
        env=dict(os.environ, LOCALAPPDATA=str(root)),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    output = bytearray()

    def drain():
        while block := proc.stdout.read1(4096):
            output.extend(block)

    def type_line(line):
        proc.stdin.write(line + b'\n')
        proc.stdin.flush()

    def wait_for(n):
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                raise RuntimeError(f'Server exited during startup, exit {proc.returncode}')
            codes = INVITE.findall(output)
            if URL.encode() in output and len(codes) >= n:
                assert len(codes) == n, 'Unexpected number of invitation codes'
                return [code.decode('ascii') for code in codes]
            time.sleep(.1)
        raise TimeoutError('Server URL or expected invitation count not received')

    reader = Thread(target=drain, daemon=True)
    reader.start()
    try:
        codes = wait_for(int(first))
        with closing(HTTPConnection(HOST, PORT, timeout=6)) as conn:
            conn.request('GET', '/healthz')
            response = conn.getresponse()
            assert response.status == 200 and response.read() == b'ok'
            assert response.getheader('X-Inyeon-Local') is None
        assert client()('state', expected=401)['error']
        yield codes, type_line, wait_for
    finally:
        try:
            if proc.poll() is None:
                type_line(b'0')
            assert proc.wait(timeout=20) == 0, 'Unclean console shutdown'
        finally:
            if proc.poll() is None:
                subprocess.run(['taskkill', '/T', '/F', '/PID', str(proc.pid)], check=True)
                proc.wait(timeout=10)
            reader.join(timeout=5)
            assert not reader.is_alive(), 'Child process kept the console open'
            proc.stdin.close()
            proc.stdout.close()
    assert len(INVITE.findall(output)) == (2 if first else 0), 'Unexpected invitation on restart'


def verify_db(folder):
    live = folder / 'game.sqlite'
    assert live.is_file()
    with closing(sqlite3.connect(live.as_uri() + '?mode=ro', uri=True)) as db:
        assert db.execute('pragma integrity_check').fetchone() == ('ok',)
        assert db.execute('select count(*) from invites').fetchone() == (2,)
    backups = list((folder / 'backups').glob('*.sqlite'))
    assert backups, 'No automatic backup found'
    for snapshot in backups:
        with closing(sqlite3.connect(snapshot.as_uri() + '?mode=ro', uri=True)) as db:
            assert db.execute('pragma integrity_check').fetchone() == ('ok',)
            assert db.execute('select count(*) from sessions').fetchone() == (0,)


def main():
    expected = Path(str(FILE) + '.sha256').read_text(encoding='utf-8-sig').split()[0]
    assert sha256(FILE.read_bytes()).hexdigest() == expected.lower(), 'SHA-256 mismatch'
    with TemporaryDirectory(prefix='인연록 서버 테스트 ') as tmp:
        root = Path(tmp).resolve()
        exe = root / '인연록 서버.exe'
        shutil.copyfile(FILE, exe)
        with launch(exe, root, True) as (codes, type_line, wait_for):
            first = codes[0]
            send, state = login(first)
            args = dict(w=state['w'], account=state['local'])
            doll = send('join', side=0, **args)['dolls'][0]
            args.update(index=0, doll=doll['id'])
            send('place', **args)
            assert send('hit', count=5, **args)['dolls'][0]['n'][0]['h'] == 5
            type_line(b'1')
            second = wait_for(2)[1]
            assert first != second
            _, other = login(second)
            assert state['local'] != other['local'] and not other['dolls']
        verify_db(root / 'InyeonServer')
        print('PASS Windows server launch, invite requirement, separate profiles, five hits, backup')
        with launch(exe, root, False):
            _, a = login(first)
            _, b = login(second)
            assert a['local'] == state['local'] and b['local'] == other['local']
            assert a['dolls'][0]['id'] == doll['id']
            assert a['dolls'][0]['n'][0]['h'] == 5 and not b['dolls']
        verify_db(root / 'InyeonServer')
        print('PASS graceful shutdown, restart, both original invitations, saved counts, no extra code')


if __name__ == '__main__':
    if os.name != 'nt' or not __debug__:
        raise SystemExit('Run on Windows x64 with Python assertions enabled.')
    main()
