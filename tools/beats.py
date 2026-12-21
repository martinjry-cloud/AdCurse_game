"""Render original 120 BPM, 150-bar looping scores. Requires numpy and ffmpeg."""
import subprocess
from pathlib import Path
import numpy as np

RATE = 24000
SIZE = 300 * RATE
TAU = 2 * np.pi
# Koto-like plucks, bowed pads, a resonant drum on each target second.
SCORES = [
    (50, [0, 2, 3, 7, 10], [0, 4, 3, 1, 2, 0, 5, 3]),
    (48, [0, 2, 5, 7, 9], [3, 4, 6, 5, 3, 2, 1, 0]),
    (45, [0, 3, 5, 7, 10], [5, 3, 2, 0, 1, 2, 4, 3]),
    (52, [0, 1, 5, 7, 8], [1, 0, 3, 4, 2, 3, 5, 1]),
    (47, [0, 2, 4, 7, 9], [4, 2, 6, 5, 0, 1, 3, 2]),
    (53, [0, 3, 5, 8, 10], [0, 2, 3, 6, 4, 3, 2, 4]),
    (46, [0, 2, 5, 7, 10], [3, 5, 1, 4, 0, 2, 1, 3]),
    (49, [0, 4, 5, 7, 11], [5, 3, 1, 0, 2, 4, 3, 6]),
    (51, [0, 2, 3, 7, 8], [2, 1, 0, 5, 4, 6, 2, 3]),
    (44, [0, 3, 5, 7, 9], [6, 5, 4, 3, 0, 2, 1, 5]),
]


def render(index, root, scale, motif):
    mix = np.zeros(SIZE)
    rng = np.random.default_rng(index)

    def add(start, wave):
        pos = int(start * RATE)
        length = min(len(wave), SIZE - pos)
        mix[pos:pos+length] += wave[:length]
        mix[:len(wave)-length] += wave[length:]

    def hz(degree):
        note = root + scale[degree % 5] + 12 * (degree // 5)
        return 440 * 2 ** ((note-69)/12)

    t = np.arange(RATE//2)/RATE
    drum = np.sin(TAU*((68+index)*t + 3*(1-np.exp(-t*36))))*np.exp(-t*11)
    tick = rng.normal(0, .06, len(t))*np.exp(-t*62)
    plucks = {}
    for k in range(10):
        u = np.arange(RATE*2)/RATE
        a = TAU*hz(k)*2*u
        plucks[k] = (np.sin(a)+.29*np.sin(a*2.004)+.14*np.sin(a*3.01))*np.exp(-u*(3+index%3))*(1-np.exp(-u*600))

    for bar in range(150):
        base = [0, -2, -1, -3, -2, 0][bar//2 % 6]
        t0 = bar*2
        u = np.arange(RATE*4)/RATE
        pad = sum(np.sin(TAU*hz(base+k)*u) for k in [-5,0,3])
        add(t0,.042*pad*np.sin(np.pi*u/4)**2)
        for j in range(2):
            add(t0+j,.48*drum+tick)
            add(t0+j+.5,.52*tick)
        phrase = (bar//10)%5
        for step in range(4):
            if phrase==4 and step%2: continue
            k = motif[(bar*4+step)%8]
            if phrase==2: k = 6-k
            if phrase==3: k += 2
            add(t0+step*.5, .15*plucks[k])
            add(t0+step*.5+.375,.035*plucks[k])
        if phrase in [1,3]:
            add(t0+1.75, .08*plucks[(bar+index)%5+4])
    samples = (mix * (29000/np.max(np.abs(mix)))).astype('<i2')
    target = Path('public/music') / f'{index}.mp3'
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','s16le','-ar',str(RATE),
                    '-ac','1','-i','pipe:0','-b:a','48k',str(target)],input=samples.tobytes(),check=True)
    decoded = subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(target),'-f','s16le','-'])
    assert len(decoded)==SIZE*2
    print(target,'300s verified',flush=True)


if __name__ == '__main__':
    for num, score in enumerate(SCORES):
        render(num,*score)
