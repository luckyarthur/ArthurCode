#!/usr/bin/env python3
"""Full ballad with a *sung* lead (macOS `say` -> WORLD-vocoder retune to the
melody). Renders an English take and a Mandarin take over the same arrangement.

usage: python3 scripts/sing_ballad.py en   (or)  zh   (or)  both
"""
import sys
import numpy as np
from scipy.signal import fftconvolve
from scipy.io import wavfile
import sing_lib as SL
from sing_lib import say_syllable, tune, SR

BPM = 72.0
SPB = 60.0/BPM

# ---------- synth voices (piano / pad) ----------
NAMES = {'C':0,'C#':1,'Db':1,'D':2,'D#':3,'Eb':3,'E':4,'F':5,'F#':6,'Gb':6,
         'G':7,'G#':8,'Ab':8,'A':9,'A#':10,'Bb':10,'B':11}
def midi(name):
    return None if name is None else 12*(int(name[-1])+1)+NAMES[name[:-1]]
def freq(m):
    return 440.0*2**((m-69)/12.0)

def piano(m, dur_s, vel=1.0):
    f = freq(m)
    tau = np.interp(m, [33,60,84], [3.2,1.8,0.9])
    total = dur_s + min(tau*2.2, 3.5)
    n = int(total*SR); t = np.arange(n)/SR
    out = np.zeros(n); B = 0.0004
    for k in range(1, 13):
        fk = f*k*np.sqrt(1+B*k*k)
        if fk > SR*0.47: break
        dk = tau/(1+0.55*(k-1))
        out += (1.0/k**1.3)*np.exp(-t/dk)*np.sin(2*np.pi*fk*t+np.random.rand()*0.1)
    atk = int(0.006*SR); out[:atk] *= np.linspace(0,1,atk)
    rs = int(dur_s*SR); rl = int(0.18*SR)
    if rs+rl < n:
        out[rs:rs+rl] *= np.linspace(1,0.35,rl); out[rs+rl:] *= 0.35
    return out*vel*0.5

def pad(m, dur_s, vel=1.0):
    f = freq(m); n = int((dur_s+0.4)*SR); t = np.arange(n)/SR
    out = np.zeros(n)
    for k, amp in enumerate([1.0,0.5,0.33,0.2,0.12], start=1):
        out += amp*np.sin(2*np.pi*f*k*(1+(np.random.rand()-0.5)*0.004)*t)
    a = int(0.25*SR); r = int(0.35*SR); env = np.ones(n)
    env[:a] = np.linspace(0,1,a); env[-r:] = np.linspace(1,0,r)
    return out*env*vel*0.10

class Track:
    def __init__(self): self.ev = []
    def add(self, start_beat, s): self.ev.append((start_beat*SPB, s))
    def render(self, total_beats):
        buf = np.zeros(int((total_beats*SPB+4.0)*SR))
        for st, s in self.ev:
            i = int(st*SR); buf[i:i+len(s)] += s
        return buf

CHORDS = {'Cmaj7':['C3','E3','G3','B3'],'Dm7':['D3','F3','A3','C4'],
          'Em7':['E3','G3','B3','D4'],'Fmaj7':['F3','A3','C4','E4'],
          'G':['G2','B2','D3'],'Am7':['A2','C3','E3','G3'],
          'GB':['B2','D3','G3'],'CE':['E3','G3','C4']}
ROOT = {'Cmaj7':'C2','Dm7':'D2','Em7':'E2','Fmaj7':'F2','G':'G2',
        'Am7':'A2','GB':'B1','CE':'E2'}

harm, bass, pads, pmel = Track(), Track(), Track(), Track()

def add_arp(chord, sb, vel=0.5):
    notes = [midi(n) for n in CHORDS[chord]]; rootn = midi(ROOT[chord])
    bass.add(sb, piano(rootn, 2.0*SPB, vel*0.9))
    bass.add(sb+2, piano(rootn+(12 if rootn<48 else 0), 2.0*SPB, vel*0.55))
    seq = [notes[0],notes[1],notes[2],notes[1],notes[2],notes[1],notes[2],notes[1]]
    for i, mn in enumerate(seq):
        harm.add(sb+i*0.5, piano(mn+12, 0.5*SPB*0.95, vel*(0.55+0.1*np.random.rand())))

def add_pad_chord(chord, sb, vel=1.0):
    for mn in [midi(n) for n in CHORDS[chord]]:
        pads.add(sb, pad(mn+12, 4*SPB, vel))

# ---------- the song: backing chords + melody-with-lyrics ----------
# section -> list of bar chords
SECTIONS = [
    ('intro',  0,  ['Cmaj7','Am7','Fmaj7','G']),
    ('verse',  16, ['Cmaj7','GB','Am7','CE','Fmaj7','CE','Dm7','G']),
    ('pre',    48, ['Fmaj7','G','Em7','Am7']),
    ('chorus', 64, ['Fmaj7','G','Em7','Am7','Dm7','G','Cmaj7','G']),
    ('outro',  96, ['Fmaj7','G','Am7','Cmaj7']),
]
for name, sb, chs in SECTIONS:
    for i, ch in enumerate(chs):
        add_arp(ch, sb+i*4, vel=0.5 if name in ('chorus','pre') else 0.44)
        if name in ('chorus','pre'):
            add_pad_chord(ch, sb+i*4, 0.9 if name=='chorus' else 0.5)
add_pad_chord('Cmaj7', 108, 0.6)

# MELODY: (note, dur_beats, english_syllable, mandarin_char). None = rest.
MELODY = {
 'intro': [('E4',2,None,None),('G4',1,None,None),('E4',1,None,None)],  # piano wisp only
 'verse': [
   ('E4',1,'I','我'),('G4',1,'left','為'),('C5',1.5,'the','你'),('B4',.5,'light','留'),
   ('A4',1,'on','著'),('G4',1,'for','盞'),('E4',2,'you','燈'),
   ('A4',1,'but','每'),('C5',1,'eve','個'),('B4',1.5,'ry','房'),('A4',.5,'room','間'),
   ('G4',1,'feels','都'),('E4',1,'so','太'),('G4',2,'wide','空'),
   ('F4',1,'your','你'),('A4',1,'coff','的'),('C5',1.5,'ee','咖'),('A4',.5,'cup','啡'),
   ('G4',1,'still','還'),('E4',1,'un','沒'),('E4',2,'touched','涼'),
   ('D4',1,'the','寂'),('F4',1,'si','靜'),('A4',1,'lence','輕'),('G4',1,'calls','輕'),
   ('G4',1,'out','喚'),('F4',1,'your','你'),('E4',2,'name','名'),
 ],
 'pre': [
   ('A4',1,'I','我'),('A4',1,'count','數'),('G4',1,'the','著'),('A4',1,'days','每'),
   ('B4',1,'youve','個'),('B4',1,'been','夜'),('A4',2,'gone','晚'),
   ('G4',1,'and','祈'),('A4',1,'pray','禱'),('B4',1,'the','夜'),('C5',1,'night','色'),
   ('D5',1.5,'brings','帶'),('B4',.5,'you','你'),('C5',2,'home','回'),
 ],
 'chorus': [
   ('C5',1,'Im','我'),('D5',1,'miss','好'),('E5',1.5,'ing','想'),('D5',.5,'you','你'),
   ('C5',1,'eve','每'),('D5',1,'ry','一'),('C5',2,'where','處'),
   ('B4',1,'in','每'),('C5',1,'eve','首'),('D5',1.5,'ry','歌'),('B4',.5,'song','裡'),
   ('A4',1,'that','都'),('C5',1,'we','有'),('A4',2,'knew','你'),
   ('A4',1,'Id','我'),('B4',1,'give','願'),('C5',1.5,'the','用'),('D5',.5,'world','全'),
   ('D5',1,'for','世'),('C5',1,'one','界'),('B4',2,'more','換'),
   ('C5',2,'day','再'),('E5',1.5,'to','一'),('D5',.5,'hold','天'),
   ('C5',1,'you','抱'),('B4',1,'so','緊'),('C5',2,'close','你'),
 ],
 'outro': [
   ('C5',2,'come','別'),('A4',2,'home','走'),
   ('G4',2,'to','好'),('E4',2,'me','嗎'),
   ('A4',2,'Ill','我'),('G4',2,'wait','等'),
   (None,1,None,None),('C5',1,'here','你'),('E4',1,'for','回'),('C4',1,'you','來'),
 ],
}

TOTAL = 112

# piano melody (subtle doubling, low in the mix)
for name, sb, _ in SECTIONS:
    b = sb
    for note, d, en, zh in MELODY[name]:
        if note is not None:
            pmel.add(b, piano(midi(note), d*SPB*0.95, 0.4))
        b += d

# ---------- vocal synthesis ----------
VOICE = {'en':'Samantha', 'zh':'Tingting'}
# bilingual plan: which language sings each section
BILINGUAL = {'verse':'zh', 'pre':'zh', 'chorus':'en', 'outro':'zh'}

def build_vocal(lang):
    """lang is 'en', 'zh', or 'mix' (per-section via BILINGUAL)."""
    voc = Track()
    cache = {}
    for name, sb, _ in SECTIONS:
        if name == 'intro':
            continue
        sec_lang = BILINGUAL[name] if lang == 'mix' else lang
        voice_name = VOICE[sec_lang]
        b = sb
        for note, d, en, zh in MELODY[name]:
            text = en if sec_lang == 'en' else zh
            if note is not None and text:
                key = (voice_name, text)
                if key not in cache:
                    cache[key] = say_syllable(text, voice_name)
                y = tune(cache[key], freq(midi(note)), d*SPB)
                voc.add(b, y)
            b += d
    return voc.render(TOTAL)

# ---------- mix ----------
def make_ir(decay, predelay):
    n = int(decay*SR); t = np.arange(n)/SR
    ir = np.random.randn(n)*np.exp(-t/(decay/3.0))
    ir = np.concatenate([np.zeros(int(predelay*SR)), ir]); ir[:200] = 0
    return ir
IR_L, IR_R = make_ir(2.0,0.018), make_ir(2.1,0.026)

def mixdown(vocal):
    h = harm.render(TOTAL); bs = bass.render(TOTAL)
    pd = pads.render(TOTAL); pm = pmel.render(TOTAL)
    L = max(len(h),len(bs),len(pd),len(pm),len(vocal))
    f = lambda x: np.concatenate([x, np.zeros(L-len(x))])
    h,bs,pd,pm,vo = f(h),f(bs),f(pd),f(pm),f(vocal)
    vo /= (np.max(np.abs(vo))+1e-9)            # vocal up front
    accomp = 0.6*h + 0.85*bs + 0.5*pd + 0.30*pm
    dry = accomp + 1.15*vo
    wetL = fftconvolve(dry, IR_L)[:L]; wetR = fftconvolve(dry, IR_R)[:L]
    wetL /= (np.max(np.abs(wetL))+1e-9); wetR /= (np.max(np.abs(wetR))+1e-9)
    # a touch less reverb on the vocal-heavy dry so words stay clear
    left  = dry*0.97 + 0.26*wetL
    right = dry*0.97 + 0.26*wetR
    st = np.stack([left, right], axis=1)
    st /= (np.max(np.abs(st))+1e-9)
    st = np.tanh(st*1.1)*0.92
    fo = int(2.2*SR); st[-fo:] *= np.linspace(1,0,fo)[:,None]
    fi = int(0.05*SR); st[:fi] *= np.linspace(0,1,fi)[:,None]
    return st

def render_lang(lang):
    print(f'[{lang}] synthesizing vocal...')
    vocal = build_vocal(lang)
    st = mixdown(vocal)
    out = (st*32767).astype(np.int16)
    path = f'/Users/personal/Claude/AI/ArthurCode/docs/audio/ballad_{lang}.wav'
    wavfile.write(path, SR, out)
    print(f'[{lang}] wrote {path}  ({len(st)/SR:.1f}s)')
    return path

if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'both'
    langs = ['en','zh'] if which == 'both' else [which]
    if which == 'all':
        langs = ['en','zh','mix']
    for lg in langs:
        render_lang(lg)
