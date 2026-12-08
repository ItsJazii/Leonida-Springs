"""Leonida audio: every sound is synthesised here with numpy (no samples from anywhere), tuned against measurements of the reference video's
sound track (4-stroke inline-4 outboard: harmonics every f_fire/4, strongest at the firing frequency, muffled above ~1.5 kHz).
run: python tools/audio/synth.py   ->  leonida/public/audio/*.wav (seamless loops + one-shots)"""
import numpy as np, os
from scipy.io import wavfile

SR = 32000
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'leonida', 'public', 'audio'); os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)


def spec_noise(n, shape):
    """periodic (seamlessly loopable) noise with magnitude spectrum shape(f)"""
    f = np.fft.rfftfreq(n, 1 / SR); x = np.fft.irfft(shape(f) * np.exp(1j * rng.uniform(0, 2 * np.pi, len(f))), n)
    return x / (np.abs(x).max() + 1e-12)


def band(lo, hi, tilt=0.0):
    return lambda f: np.clip((f - lo * 0.75) / (lo * 0.25 + 1e-9), 0, 1) * np.clip((hi * 1.3 - f) / (hi * 0.3 + 1e-9), 0, 1) * (np.maximum(f, 20.0) / 1000.0) ** tilt


def slow(n, rate, power=1.0, floor=0.0):
    """periodic slow random envelope in floor..1"""
    x = spec_noise(n, band(0.03, rate)); x = (x - x.min()) / (x.max() - x.min() + 1e-12)
    return floor + (1 - floor) * x ** power


def filt(x, H):
    """zero-phase circular filtering (keeps loops seamless)"""
    f = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(np.fft.rfft(x) * H(f), len(x))


def norm(x, peak=0.89):
    return x / (np.abs(x).max() + 1e-12) * peak


def save(name, x):
    wavfile.write(os.path.join(OUT, name + '.wav'), SR, (np.clip(x, -1, 1) * 32767).astype(np.int16)); print('wrote', name, x.shape, round(len(x) / SR, 2), 's')


# ------------------------------------------------------------------ engine
def engine(f_fire, load, dur=4.0):
    cyc = f_fire / 4.0; n_cyc = max(4, int(round(dur * cyc))); n = int(round(n_cyc / cyc * SR)); x = np.zeros(n)
    cyl = np.array([1.0, 0.6, 0.9, 0.48])                        # uneven cylinders -> the lumpy half- and quarter-order harmonics
    w = int(SR * 0.46 / f_fire); pulse = np.sin(np.linspace(0, np.pi, w)) ** 2 * np.linspace(1.0, 0.25, w)
    env = np.zeros(n)
    for k in range(n_cyc * 4):
        i0 = int(round((k / f_fire + rng.normal(0, 0.00045)) * SR)); a = cyl[k % 4] * (1 + rng.normal(0, 0.05))
        idx = (i0 + np.arange(w)) % n; x[idx] += a * pulse; env[idx] += a * pulse
    x -= x.mean()
    res = lambda f, f0, bw, g: g / (1 + ((f - f0) / (bw / 2)) ** 2)
    H = lambda f: (1 + res(f, 112, 60, 2.2) + res(f, 330, 130, 0.9) + res(f, 720, 260, 0.5)) / (1 + (f / 560.0) ** 2) ** 0.5 / (1 + (f / 2600.0) ** 4)
    x = norm(filt(x, H), 1.0)
    burble = spec_noise(n, band(140, 1300, -0.6)) * (0.25 + 0.75 * env / env.max()) * (0.9 + 0.5 * load)        # exhaust through water
    gurgle = spec_noise(n, band(280, 950, -0.3)) * slow(n, 8, 3.0) * 0.9 * (1 - load)                            # tell-tale stream + bubbles at idle
    hiss = spec_noise(n, band(900, 4200, -1.2)) * (0.75 + 0.25 * env / env.max()) * (0.12 + 0.2 * load)         # intake / prop wash
    sub = spec_noise(n, band(22, 70, -0.5)) * 0.14
    return norm(x + burble + gurgle + hiss + sub)


# ------------------------------------------------------------------ water
def water_rush(dur=8.0):
    n = int(dur * SR)
    body = spec_noise(n, band(220, 1900, -0.9)) * slow(n, 1.3, 1.0, 0.6)
    spray = spec_noise(n, band(1800, 7500, -0.8)) * slow(n, 3.5, 2.0, 0.15) * 0.42
    rumble = spec_noise(n, band(35, 150, -0.4)) * slow(n, 0.8, 1.0, 0.5) * 0.4
    return norm(body + spray + rumble)


def bubble(f0, f1, dur, amp):
    t = np.arange(int(dur * SR)) / SR; f = f0 * (f1 / f0) ** (t / dur)
    return amp * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (dur * 0.35)) * np.minimum(t / 0.004, 1)


def add(x, y, t0, gain=1.0):
    i = (int(t0 * SR) + np.arange(len(y))) % len(x); np.add.at(x, i, y * gain)


def lapping(dur=11.0):
    n = int(dur * SR); x = np.zeros(n)
    for _ in range(17):                                           # small waves folding against the hull / bank
        d = rng.uniform(0.35, 0.9); m = int(d * SR); t = np.arange(m) / SR
        e = np.minimum(t / rng.uniform(0.05, 0.14), 1) * np.exp(-t / (d * 0.33))
        add(x, spec_noise(m, band(rng.uniform(250, 450), rng.uniform(1300, 2600), -0.9)) * e, rng.uniform(0, dur), rng.uniform(0.25, 1.0))
    for _ in range(26): add(x, bubble(rng.uniform(380, 700), rng.uniform(800, 1500), rng.uniform(0.03, 0.09), 1.0), rng.uniform(0, dur), rng.uniform(0.08, 0.35))
    return norm(x + spec_noise(n, band(150, 900, -1.2)) * 0.05 * np.abs(x).max())


# ------------------------------------------------------------------ ambience (stereo)
def tone(freqs, dur, harm=(1.0, 0.12, 0.04), vib=0.0, vibf=6.0):
    """whistle following a frequency contour (list of (t 0..1, Hz)), smooth attack/decay"""
    m = int(dur * SR); u = np.linspace(0, 1, m); f = np.interp(u, [p[0] for p in freqs], [p[1] for p in freqs])
    f = f * (1 + vib * np.sin(2 * np.pi * vibf * u * dur)); ph = 2 * np.pi * np.cumsum(f) / SR
    y = sum(a * np.sin(ph * (k + 1)) for k, a in enumerate(harm)); return y * np.sin(np.pi * u) ** 0.6


def call_cardinal():
    out = []; up = rng.random() < 0.5; n = rng.integers(4, 8); f_hi = rng.uniform(3700, 4400); f_lo = rng.uniform(1900, 2300)
    for i in range(n):
        d = rng.uniform(0.17, 0.26); out += [tone([(0, f_lo), (1, f_hi)] if up else [(0, f_hi), (0.7, f_lo * 1.1), (1, f_lo)], d), np.zeros(int(SR * rng.uniform(0.05, 0.1)))]
    return np.concatenate(out)


def call_wren():
    notes = [rng.uniform(2500, 3100), rng.uniform(3400, 4200), rng.uniform(2200, 2700)]; out = []
    for _ in range(rng.integers(3, 6)):
        for f in notes: out += [tone([(0, f * 0.92), (0.3, f), (1, f * 0.96)], 0.075, (1, 0.2, 0.08)), np.zeros(int(SR * 0.012))]
        out.append(np.zeros(int(SR * 0.05)))
    return np.concatenate(out)


def call_titmouse():
    out = []; a = rng.uniform(3000, 3500); b = a * 0.78
    for _ in range(rng.integers(3, 5)): out += [tone([(0, a), (0.5, a), (0.62, b), (1, b * 0.97)], 0.3), np.zeros(int(SR * 0.09))]
    return np.concatenate(out)


def call_dove():
    f = rng.uniform(430, 500); out = [tone([(0, f * 0.92), (0.35, f * 1.12), (1, f)], 0.75, (1, 0.25, 0.05)), np.zeros(int(SR * 0.3))]
    for _ in range(3): out += [tone([(0, f), (1, f * 0.97)], 0.42, (1, 0.25, 0.05)), np.zeros(int(SR * 0.22))]
    return np.concatenate(out) * 0.8


def call_hawk():
    out = []
    for _ in range(rng.integers(2, 5)): out += [tone([(0, 2500), (0.12, 3100), (1, 2250)], rng.uniform(0.45, 0.6), (1, 0.35, 0.15), vib=0.012, vibf=11), np.zeros(int(SR * 0.22))]
    return np.concatenate(out)


def call_woodpecker():
    m = int(0.9 * SR); t = np.arange(m) / SR; y = np.zeros(m); rate = rng.uniform(19, 24)
    for k in range(int(0.8 * rate)):
        i0 = int(k / rate * SR); w = int(0.012 * SR); tt = np.arange(w) / SR
        y[i0:i0 + w] += np.sin(2 * np.pi * rng.uniform(1100, 1300) * tt) * np.exp(-tt / 0.003) * (1 - 0.5 * k / (0.8 * rate))
    return y


def ambience(dur, seed):
    global rng
    rng = np.random.default_rng(seed); n = int(dur * SR); L = np.zeros(n); R = np.zeros(n)
    # a quiet wood: a bird now and then, most of them far off (the first version had 26 calls per loop, two loops at once: about one call a second, far too busy)
    calls = [(call_cardinal, 2, 1.0), (call_wren, 1, 0.8), (call_titmouse, 1, 0.8), (call_dove, 1, 0.9), (call_hawk, 1 if seed % 2 else 0, 0.6), (call_woodpecker, 1, 0.5)]
    for fn, count, g in calls:
        for _ in range(count):
            y = fn(); dist = rng.uniform(0.35, 1.0); pan = rng.uniform(-0.9, 0.9); gain = g * (0.9 - 0.75 * dist)
            y = filt(y, lambda f, d=dist: 1 / (1 + (f / (9000 - 6000 * d)) ** 4))                       # far birds lose their top
            t0 = rng.uniform(0, dur); add(L, y, t0, gain * np.sqrt(0.5 * (1 - pan))); add(R, y, t0, gain * np.sqrt(0.5 * (1 + pan)))
    # woodland reverb: the calls ring between the trunks
    tail = int(1.3 * SR); t = np.arange(tail) / SR
    for ch in (L, R):
        ir = np.zeros(n); ir[:tail] = rng.normal(0, 1, tail) * np.exp(-t / 0.33); ir[0] = 0; ir = filt(ir, lambda f: 1 / (1 + (f / 3200.0) ** 2))
        wet = np.fft.irfft(np.fft.rfft(ch) * np.fft.rfft(ir), n); ch += wet / (np.abs(wet).max() + 1e-9) * np.abs(ch).max() * 0.5
    birds = max(np.abs(L).max(), np.abs(R).max()); L /= birds; R /= birds
    for ch, s in ((L, 1), (R, 2)):
        insects = spec_noise(n, band(4300, 7200, 0.3)) * (0.55 + 0.45 * np.sin(2 * np.pi * 52 * np.arange(n) / SR + s)) * slow(n, 0.12, 2.0, 0.1) * 0.05      # cicadas swelling and fading
        leaves = spec_noise(n, band(180, 3800, -1.1)) * slow(n, 0.18, 1.5, 0.25) * 0.085                                                                   # breeze in the canopy
        air = spec_noise(n, band(60, 500, -0.8)) * 0.03
        ch *= 0.3; ch += insects + leaves + air
    return norm(np.stack([L, R], 1), 0.55)      # (peak lowered with the birds, so the leaf / insect bed keeps its level)


# ------------------------------------------------------------------ one-shots
def breath():                                                    # a manatee surfacing: a soft blow, then the nostrils closing
    m = int(0.7 * SR); t = np.arange(m) / SR
    y = spec_noise(m, band(500, 3600, -0.7)) * np.minimum(t / 0.03, 1) * np.exp(-t / 0.16)
    add(y, bubble(420, 900, 0.08, 0.35), 0.38)
    return norm(y, 0.8)


def splash():
    m = int(0.8 * SR); t = np.arange(m) / SR; y = spec_noise(m, band(350, 6000, -0.8)) * np.minimum(t / 0.008, 1) * np.exp(-t / 0.14)
    for _ in range(9): add(y, bubble(rng.uniform(400, 800), rng.uniform(900, 1700), rng.uniform(0.03, 0.07), 0.3), rng.uniform(0.1, 0.6))
    return norm(y, 0.85)


def quack():
    out = []
    for i in range(4):
        d = 0.17 - i * 0.012; m = int(d * SR); u = np.linspace(0, 1, m); f0 = (255 - i * 12) * (1 - 0.18 * u); ph = 2 * np.pi * np.cumsum(f0) / SR
        y = sum(np.sin(ph * k) * (1 / (1 + ((f0.mean() * k - 1050) / 380) ** 2) + 0.7 / (1 + ((f0.mean() * k - 2300) / 500) ** 2) + 0.06) for k in range(1, 22))
        out += [y * np.sin(np.pi * u) ** 0.5 * (1 - 0.15 * i), np.zeros(int(SR * 0.07))]
    return norm(np.concatenate(out), 0.8)


if __name__ == '__main__':
    for name, f, load in (('engine_0', 38.0, 0.0), ('engine_1', 66.0, 0.35), ('engine_2', 104.0, 0.7), ('engine_3', 142.0, 1.0)): save(name, engine(f, load))
    save('water_rush', water_rush()); save('water_lap', lapping())
    save('amb_a', ambience(47.0, 3)); save('amb_b', ambience(61.0, 8))
    rng = np.random.default_rng(5); save('breath', breath()); save('splash', splash()); save('quack', quack())
