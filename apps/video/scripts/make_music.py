"""Writes public/music/card-jingle.wav: an original 8 s music-box tune (C major pentatonic arpeggios over a soft pad), mono 24 kHz 16 bit.
Pure standard library, so the file can be rebuilt anywhere: python apps/video/scripts/make_music.py"""
import math, struct, wave, pathlib

SR, SECONDS = 24000, 8
out = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'music' / 'card-jingle.wav'
hz = lambda n: 440.0 * 2 ** ((n - 69) / 12)   # MIDI note -> Hz
buf = [0.0] * (SR * SECONDS)

def bell(t0: float, note: int, length: float, amp: float):
    f = hz(note)
    i0 = int(t0 * SR)
    for i in range(int(length * SR)):
        if i0 + i >= len(buf): break
        t = i / SR
        env = math.exp(-3.2 * t) * min(1.0, t * 400)   # soft attack, long decay
        s = math.sin(2 * math.pi * f * t) + 0.35 * math.sin(2 * math.pi * f * 2.76 * t) * math.exp(-5 * t) + 0.2 * math.sin(2 * math.pi * f * 5.4 * t) * math.exp(-9 * t)
        buf[i0 + i] += amp * env * s

def pad(t0: float, notes, length: float, amp: float):
    i0 = int(t0 * SR)
    for i in range(int(length * SR)):
        if i0 + i >= len(buf): break
        t = i / SR
        env = min(1.0, t / 0.6) * min(1.0, (length - t) / 0.8)
        buf[i0 + i] += amp * env * sum(math.sin(2 * math.pi * hz(n) * t) for n in notes) / len(notes)

beat = 60 / 108
melody = [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84, 83, 79, 76, 72]   # C E G E | D F A F | C E G C' | B G E C
for k, n in enumerate(melody):
    bell(0.15 + k * beat / 2, n, 1.6, 0.30)
for k, (chord, at) in enumerate([((48, 55, 64), 0.0), ((50, 57, 65), 2 * beat), ((48, 55, 64), 4 * beat), ((43, 55, 62), 6 * beat)]):
    pad(at, chord, 2 * beat + 0.4, 0.16)
bell(0.15 + 8 * beat / 2 + 0.0, 84, 2.4, 0.22)
peak = max(abs(x) for x in buf) or 1.0
fade = SR  # 1 s fade out
with wave.open(str(out), 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    frames = bytearray()
    for i, x in enumerate(buf):
        g = min(1.0, (len(buf) - i) / fade)
        frames += struct.pack('<h', int(max(-1, min(1, x / peak * 0.85 * g)) * 32767))
    w.writeframes(bytes(frames))
print(out, out.stat().st_size)
