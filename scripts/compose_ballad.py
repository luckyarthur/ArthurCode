#!/usr/bin/env python3
"""
Original piano ballad in the style of an Eric Chou (周興哲) Mandarin pop ballad.
Same DNA (piano-led, slow 4/4, 4-5-3-6-2-5-1 chorus, descending-bass verse),
but an original melody. Synthesized from scratch -> WAV (mp3 encoded separately).
"""
import numpy as np
from scipy.signal import fftconvolve

SR = 44100
BPM = 72.0
SPB = 60.0 / BPM          # seconds per beat
KEY = 0                    # C

# ---------- note helpers ----------
NAMES = {'C':0,'C#':1,'Db':1,'D':2,'D#':3,'Eb':3,'E':4,'F':5,'F#':6,'Gb':6,
         'G':7,'G#':8,'Ab':8,'A':9,'A#':10,'Bb':10,'B':11}
def midi(name):
    if name is None:
        return None
    n = name[:-1]; octv = int(name[-1])
    return 12*(octv+1) + NAMES[n]
def freq(m):
    return 440.0 * 2**((m-69)/12.0)

# ---------- piano voice (additive + inharmonicity + piano envelope) ----------
def piano(m, dur_s, vel=1.0):
    f = freq(m)
    # decay time longer for lower notes, like a real piano
    tau = np.interp(m, [33, 60, 84], [3.2, 1.8, 0.9])
    tail = min(tau*2.2, 3.5)
    total = dur_s + tail
    n = int(total*SR)
    t = np.arange(n)/SR
    B = 0.0004  # inharmonicity coefficient
    out = np.zeros(n)
    nharm = 12
    for k in range(1, nharm+1):
        fk = f*k*np.sqrt(1 + B*k*k)
        if fk > SR/2*0.95:
            break
        amp = (1.0/(k**1.3))
        # higher partials decay faster
        dk = tau / (1 + 0.55*(k-1))
        env = np.exp(-t/dk)
        out += amp * env * np.sin(2*np.pi*fk*t + np.random.rand()*0.1)
    # soft attack
    atk = int(0.006*SR)
    out[:atk] *= np.linspace(0, 1, atk)
    # gentle key-off after the held duration
    rel_start = int(dur_s*SR)
    rel_len = int(0.18*SR)
    if rel_start+rel_len < n:
        out[rel_start:rel_start+rel_len] *= np.linspace(1, 0.35, rel_len)
        out[rel_start+rel_len:] *= 0.35
    out *= vel * 0.5
    return out

# ---------- warm pad (for chorus lift) ----------
def pad(m, dur_s, vel=1.0):
    f = freq(m)
    total = dur_s + 0.4
    n = int(total*SR); t = np.arange(n)/SR
    out = np.zeros(n)
    for k,(amp) in enumerate([1.0,0.5,0.33,0.2,0.12], start=1):
        det = 1 + (np.random.rand()-0.5)*0.004
        out += amp*np.sin(2*np.pi*f*k*det*t)
    # slow swell
    a = int(0.25*SR); r = int(0.35*SR)
    env = np.ones(n)
    env[:a] = np.linspace(0,1,a)
    env[-r:] = np.linspace(1,0,r)
    out *= env * vel * 0.10
    return out

# ---------- arrangement engine ----------
class Track:
    def __init__(self):
        self.events = []  # (start_s, samples)
    def add(self, start_beat, samples):
        self.events.append((start_beat*SPB, samples))
    def render(self, total_beats):
        length = int((total_beats*SPB + 4.0)*SR)
        buf = np.zeros(length)
        for st, s in self.events:
            i = int(st*SR)
            buf[i:i+len(s)] += s
        return buf

CHORDS = {
    'C':  ['C3','E3','G3'],   'Cmaj7':['C3','E3','G3','B3'],
    'Dm': ['D3','F3','A3'],   'Dm7':['D3','F3','A3','C4'],
    'Em': ['E3','G3','B3'],   'Em7':['E3','G3','B3','D4'],
    'F':  ['F3','A3','C4'],   'Fmaj7':['F3','A3','C4','E4'],
    'G':  ['G2','B2','D3'],   'G7':['G2','B2','D3','F3'],
    'Am': ['A2','C3','E3'],   'Am7':['A2','C3','E3','G3'],
    'GB': ['B2','D3','G3'],   # G/B
    'CE': ['E3','G3','C4'],   # C/E
}
ROOT = {'C':'C2','Cmaj7':'C2','Dm':'D2','Dm7':'D2','Em':'E2','Em7':'E2',
        'F':'F2','Fmaj7':'F2','G':'G2','G7':'G2','Am':'A2','Am7':'A2',
        'GB':'B1','CE':'E2'}

mel = Track(); harm = Track(); bass = Track(); pads = Track()

def add_mel(seq, start_beat, vel=0.95):
    """seq: list of (note_or_None, dur_beats)"""
    b = start_beat
    for note, d in seq:
        if note is not None:
            harmv = vel*(0.85+0.15*np.random.rand())
            mel.add(b, piano(midi(note), d*SPB*0.96, harmv))
        b += d
    return b

def add_arp(chord, start_beat, bars=1, pattern='ballad', vel=0.5):
    """left-hand piano: bass note + flowing broken chord (eighths)."""
    notes = [midi(n) for n in CHORDS[chord]]
    rootn = midi(ROOT[chord])
    for bar in range(bars):
        b0 = start_beat + bar*4
        bass.add(b0, piano(rootn, 2.0*SPB, vel*0.9))
        bass.add(b0+2, piano(rootn+12 if rootn<48 else rootn, 2.0*SPB, vel*0.55))
        # broken-chord eighths over the bar
        seq = [notes[0], notes[1], notes[2], notes[1],
               notes[2 % len(notes)], notes[1], notes[2], notes[1]]
        for i, mn in enumerate(seq):
            harm.add(b0 + i*0.5, piano(mn+12, 0.5*SPB*0.95, vel*(0.55+0.1*np.random.rand())))

def add_block(chord, start_beat, bars=1, vel=0.5):
    notes=[midi(n) for n in CHORDS[chord]]
    rootn=midi(ROOT[chord])
    for bar in range(bars):
        b0=start_beat+bar*4
        bass.add(b0, piano(rootn,3.6*SPB,vel*0.9))
        for mn in notes:
            harm.add(b0, piano(mn+12,3.6*SPB,vel*0.6))

def add_pad_chord(chord, start_beat, bars=1, vel=1.0):
    for mn in [midi(n) for n in CHORDS[chord]]:
        pads.add(start_beat, pad(mn+12, bars*4*SPB, vel))

# =================== COMPOSITION ===================
B = 0.0  # running bar pointer in beats

# ---- INTRO (4 bars): sparse piano, sets the mood ----
intro_ch = ['Cmaj7','Am7','Fmaj7','G']
for i,ch in enumerate(intro_ch):
    add_arp(ch, B+i*4, 1, vel=0.42)
# a wisp of melody answering
add_mel([(None,2),('E4',1),('G4',1)], B+0, vel=0.6)
add_mel([('E4',1.5),('C4',0.5),('A3',2)], B+4, vel=0.6)
add_mel([(None,2),('A4',1),('G4',1)], B+8, vel=0.6)
add_mel([('F4',2),('G4',2)], B+12, vel=0.6)
B += 16

# ---- VERSE (8 bars): descending-bass canon feel ----
# C  G/B  Am  C/E  F  C/E  Dm7  G
verse_ch = ['Cmaj7','GB','Am7','CE','Fmaj7','CE','Dm7','G']
for i,ch in enumerate(verse_ch):
    add_arp(ch, B+i*4, 1, vel=0.46)
verse_mel = [
    ('E4',1),('G4',1),('C5',1.5),('B4',0.5),     # bar1
    ('A4',1),('G4',1),('E4',2),                   # bar2
    ('A4',1),('C5',1),('B4',1.5),('A4',0.5),      # bar3
    ('G4',1),('E4',1),('G4',2),                   # bar4
    ('F4',1),('A4',1),('C5',1.5),('A4',0.5),      # bar5
    ('G4',1),('E4',1),('E4',2),                   # bar6
    ('D4',1),('F4',1),('A4',1),('G4',1),          # bar7
    ('G4',1),('F4',1),('E4',2),                   # bar8
]
add_mel(verse_mel, B, vel=0.92)
B += 32

# ---- PRE-CHORUS (4 bars): build tension ----
# F  G  Em7  Am   (ii-ish lift)
pre_ch = ['Fmaj7','G','Em7','Am7']
for i,ch in enumerate(pre_ch):
    add_arp(ch, B+i*4, 1, vel=0.52)
add_pad_chord('Fmaj7',B,1,0.5); add_pad_chord('G',B+4,1,0.5)
add_pad_chord('Em7',B+8,1,0.5); add_pad_chord('Am7',B+12,1,0.6)
pre_mel = [
    ('A4',1),('A4',1),('G4',1),('A4',1),          # bar1
    ('B4',1),('B4',1),('A4',2),                    # bar2
    ('G4',1),('A4',1),('B4',1),('C5',1),          # bar3
    ('D5',1.5),('B4',0.5),('C5',2),               # bar4 -> pushes into chorus
]
add_mel(pre_mel, B, vel=0.95)
B += 16

# ---- CHORUS (8 bars): the 4-5-3-6-2-5-1 + tag ----
# F  G  Em  Am  Dm  G  C  (C/G->G)
chorus_ch = ['Fmaj7','G','Em7','Am7','Dm7','G','Cmaj7','G']
for i,ch in enumerate(chorus_ch):
    add_arp(ch, B+i*4, 1, vel=0.6)
    add_pad_chord(ch, B+i*4, 1, 0.9)
chorus_mel = [
    ('C5',1),('D5',1),('E5',1.5),('D5',0.5),      # F : climax entry
    ('C5',1),('D5',1),('C5',2),                    # G
    ('B4',1),('C5',1),('D5',1.5),('B4',0.5),       # Em
    ('A4',1),('C5',1),('A4',2),                    # Am
    ('A4',1),('B4',1),('C5',1.5),('D5',0.5),       # Dm
    ('D5',1),('C5',1),('B4',2),                    # G
    ('C5',2),('E5',1.5),('D5',0.5),               # C  (high resolve)
    ('C5',1),('B4',1),('C5',2),                    # G  turn-around
]
add_mel(chorus_mel, B, vel=1.0)
B += 32

# ---- OUTRO (4 bars): resolve and fade ----
outro_ch=['Fmaj7','G','Am7','Cmaj7']
for i,ch in enumerate(outro_ch):
    add_arp(ch,B+i*4,1,vel=0.42)
add_pad_chord('Cmaj7',B+12,1,0.6)
add_mel([('C5',2),('A4',2)],B,vel=0.8)
add_mel([('G4',2),('E4',2)],B+4,vel=0.75)
add_mel([('A4',2),('G4',2)],B+8,vel=0.7)
add_mel([(None,1),('C5',1),('E4',1),('C4',1)],B+12,vel=0.7)
B += 16

TOTAL = B

# =================== MIX ===================
m = mel.render(TOTAL)
h = harm.render(TOTAL)
bs = bass.render(TOTAL)
pd = pads.render(TOTAL)
L = max(len(m),len(h),len(bs),len(pd))
def pad_to(x,L):
    return np.concatenate([x,np.zeros(L-len(x))]) if len(x)<L else x[:L]
m,h,bs,pd = (pad_to(x,L) for x in (m,h,bs,pd))

dry = 1.00*m + 0.62*h + 0.85*bs + 0.55*pd

# ---- reverb: exponentially-decaying noise impulse, stereo decorrelated ----
def make_ir(decay=1.8, predelay=0.02):
    n=int(decay*SR); t=np.arange(n)/SR
    ir=np.random.randn(n)*np.exp(-t/(decay/3.0))
    pd_n=int(predelay*SR)
    ir=np.concatenate([np.zeros(pd_n),ir])
    ir[:200]=0  # keep transient clean
    return ir
irL=make_ir(2.0,0.018); irR=make_ir(2.1,0.026)
wetL=fftconvolve(dry,irL)[:L]; wetR=fftconvolve(dry,irR)[:L]
wetL/= (np.max(np.abs(wetL))+1e-9); wetR/=(np.max(np.abs(wetR))+1e-9)

# slight stereo spread of the dry signal too
left  = dry*0.95 + 0.30*wetL
right = dry*0.95 + 0.30*wetR

stereo=np.stack([left,right],axis=1)
# normalize with headroom + gentle soft-clip
stereo/= (np.max(np.abs(stereo))+1e-9)
stereo=np.tanh(stereo*1.1)*0.92
# final fade-out tail
fade=int(2.2*SR)
stereo[-fade:]*=np.linspace(1,0,fade)[:,None]
# tiny fade-in
fi=int(0.05*SR); stereo[:fi]*=np.linspace(0,1,fi)[:,None]

# write WAV (16-bit)
from scipy.io import wavfile
out=(stereo*32767).astype(np.int16)
wavfile.write('/Users/personal/Claude/AI/ArthurCode/docs/audio/ballad.wav', SR, out)
print(f"duration: {L/SR:.1f}s  bars: {int(TOTAL/4)}  peak ok")
