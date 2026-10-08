"""DSP for turning macOS `say` syllables into sung notes: retune to a target
pitch and time-stretch to a target duration via a phase vocoder."""
import subprocess, tempfile, os
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
import pyworld as pw

SR = 44100

def say_syllable(text, voice):
    """Render one syllable to a float mono array at SR via macOS `say`."""
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        path = f.name
    try:
        subprocess.run(['say', '-v', voice, '--data-format=LEI16@%d' % SR,
                        '-o', path, text], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        sr, x = wavfile.read(path)
        x = x.astype(np.float32)
        if x.ndim > 1:
            x = x.mean(axis=1)
        x /= (np.max(np.abs(x)) + 1e-9)
        return x
    finally:
        os.unlink(path)

def trim(x, thr=0.02):
    a = np.abs(x)
    if a.max() < 1e-6:
        return x
    idx = np.where(a > thr*a.max())[0]
    if len(idx) == 0:
        return x
    return x[max(0, idx[0]-200):idx[-1]+400]

def est_f0(x, fmin=70, fmax=400):
    """Autocorrelation f0 on the most energetic central segment."""
    n = len(x)
    if n < SR*0.03:
        return None
    a, b = int(n*0.2), int(n*0.8)
    seg = x[a:b] * np.hanning(b-a)
    seg = seg - np.mean(seg)
    corr = np.correlate(seg, seg, 'full')[len(seg)-1:]
    if corr[0] <= 0:
        return None
    lo, hi = int(SR/fmax), int(SR/fmin)
    window = corr[lo:hi]
    if len(window) == 0:
        return None
    lag = lo + int(np.argmax(window))
    if corr[lag]/corr[0] < 0.18:
        return None
    return SR/lag

# ---- phase vocoder ----
def _stft(x, n_fft, hop):
    win = np.hanning(n_fft).astype(np.float32)
    x = np.concatenate([np.zeros(n_fft), x, np.zeros(n_fft)])
    frames = 1 + (len(x)-n_fft)//hop
    S = np.empty((n_fft//2+1, frames), dtype=np.complex64)
    for i in range(frames):
        S[:, i] = np.fft.rfft(win*x[i*hop:i*hop+n_fft])
    return S

def _istft(S, n_fft, hop):
    win = np.hanning(n_fft).astype(np.float32)
    frames = S.shape[1]
    length = n_fft + hop*(frames-1)
    out = np.zeros(length); wsum = np.zeros(length)
    for i in range(frames):
        fr = np.fft.irfft(S[:, i], n=n_fft) * win
        out[i*hop:i*hop+n_fft] += fr
        wsum[i*hop:i*hop+n_fft] += win**2
    out /= np.where(wsum > 1e-8, wsum, 1.0)
    return out[n_fft:-n_fft] if length > 2*n_fft else out

def _pv(S, rate, hop):
    """rate>1 -> fewer output frames (faster). Identity phase locking."""
    nbins = S.shape[0]
    steps = np.arange(0, S.shape[1]-1, rate)
    out = np.zeros((nbins, len(steps)), dtype=np.complex64)
    phase = np.angle(S[:, 0])
    expct = hop * 2*np.pi * np.arange(nbins) / ((nbins-1)*2)
    two_pi = 2*np.pi
    for t, st in enumerate(steps):
        i = int(st); frac = st - i
        mag = (1-frac)*np.abs(S[:, i]) + frac*np.abs(S[:, i+1])
        out[:, t] = mag * np.exp(1j*phase)
        dp = np.angle(S[:, i+1]) - np.angle(S[:, i]) - expct
        dp = dp - two_pi*np.round(dp/two_pi)
        phase = phase + expct + dp
    return out

def time_stretch(x, factor, n_fft=2048, hop=512):
    """Output length ~= len(x)*factor (factor>1 slower/longer)."""
    if abs(factor-1) < 1e-3:
        return x
    S = _stft(x, n_fft, hop)
    S2 = _pv(S, 1.0/factor, hop)
    return _istft(S2, n_fft, hop)

def resample_ratio(x, ratio):
    """Resample so len -> len*ratio (ratio<1 raises pitch)."""
    from fractions import Fraction
    fr = Fraction(ratio).limit_denominator(2000)
    return resample_poly(x, fr.numerator, fr.denominator)

FP = 5.0  # WORLD frame period (ms)

def tune(x, target_f0, target_dur, fade=0.012, vib_depth=0.018, vib_hz=5.3):
    """WORLD-vocoder retune: decompose the spoken syllable into f0 / spectral
    envelope / aperiodicity, replace f0 with a steady target (with settling
    vibrato), resample frames to target_dur, and resynthesize. In tune, steady,
    and the words survive."""
    x = trim(x).astype(np.float64)
    tgt = int(target_dur*SR)
    if len(x) < 256:
        return np.zeros(tgt)
    f0, t = pw.harvest(x, SR, frame_period=FP)
    sp = pw.cheaptrick(x, f0, t, SR)
    ap = pw.d4c(x, f0, t, SR)
    n_src = len(f0)
    n_dst = max(2, int(round(target_dur*1000.0/FP)))
    idx = np.linspace(0, n_src-1, n_dst)
    lo = np.floor(idx).astype(int); hi = np.minimum(lo+1, n_src-1)
    fr = (idx-lo)
    def rs(M):
        return np.ascontiguousarray(M[lo]*(1-fr)[:, None] + M[hi]*fr[:, None])
    sp2, ap2 = rs(sp), rs(ap)
    voiced = (f0 > 0).astype(np.float64)
    v2 = voiced[lo]*(1-fr) + voiced[hi]*fr
    tt = np.arange(n_dst)*FP/1000.0
    vib = 1 + vib_depth*np.sin(2*np.pi*vib_hz*tt) * np.clip((tt-0.18)/0.3, 0, 1)
    f0_2 = np.ascontiguousarray(target_f0*vib*(v2 > 0.5))
    y = pw.synthesize(f0_2, sp2, ap2, SR, frame_period=FP)
    if len(y) < tgt:
        y = np.concatenate([y, np.zeros(tgt-len(y))])
    else:
        y = y[:tgt]
    nf = int(fade*SR)
    if len(y) > 2*nf:
        y[:nf] *= np.linspace(0, 1, nf)
        y[-nf:] *= np.linspace(1, 0, nf)
    m = np.max(np.abs(y))
    return (y/m) if m > 1e-9 else y

if __name__ == '__main__':
    # smoke test: sing "love" on C4, E4, G4 each 0.5s
    from scipy.io import wavfile as wf
    parts = []
    for m in [60, 64, 67, 72]:
        f = 440*2**((m-69)/12)
        raw = say_syllable('love', 'Samantha')
        parts.append(tune(raw, f, 0.6))
        parts.append(np.zeros(int(0.1*SR)))
    out = np.concatenate(parts)
    out = (out/np.max(np.abs(out))*0.9*32767).astype(np.int16)
    wf.write('/tmp/sing_smoke.wav', SR, out)
    print('wrote /tmp/sing_smoke.wav', len(out)/SR, 's')
