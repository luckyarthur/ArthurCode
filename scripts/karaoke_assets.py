#!/usr/bin/env python3
"""Render the karaoke assets for the iOS Sing app.

For every song below this writes an instrumental backing track (arpeggiated
piano + bass + pad + a soft guide melody so a singer can find the pitch) and a
`songs.json` manifest carrying word-level lyric timings derived from the same
score — so the audio and the highlighted lyrics can never drift apart.

Synthesis is the piano/pad model from `sing_ballad.py`, minus the vocal.

usage: python3 scripts/karaoke_assets.py
"""
import json
import os
import subprocess
import tempfile

import numpy as np
from scipy.io import wavfile
from scipy.signal import fftconvolve

SR = 44100
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       'apps', 'ios', 'Sing', 'Resources')

# ---------------------------------------------------------------- note names
NAMES = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5,
         'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10,
         'Bb': 10, 'B': 11}


def midi(name):
    return None if name is None else 12 * (int(name[-1]) + 1) + NAMES[name[:-1]]


def freq(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


# ---------------------------------------------------------------- instruments
def piano(m, dur_s, vel=1.0):
    f = freq(m)
    tau = np.interp(m, [33, 60, 84], [3.2, 1.8, 0.9])
    total = dur_s + min(tau * 2.2, 3.5)
    n = int(total * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    B = 0.0004
    for k in range(1, 13):
        fk = f * k * np.sqrt(1 + B * k * k)
        if fk > SR * 0.47:
            break
        dk = tau / (1 + 0.55 * (k - 1))
        out += (1.0 / k ** 1.3) * np.exp(-t / dk) * np.sin(2 * np.pi * fk * t + np.random.rand() * 0.1)
    atk = int(0.006 * SR)
    out[:atk] *= np.linspace(0, 1, atk)
    rs = int(dur_s * SR)
    rl = int(0.18 * SR)
    if rs + rl < n:
        out[rs:rs + rl] *= np.linspace(1, 0.35, rl)
        out[rs + rl:] *= 0.35
    return out * vel * 0.5


def pad(m, dur_s, vel=1.0):
    f = freq(m)
    n = int((dur_s + 0.4) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, amp in enumerate([1.0, 0.5, 0.33, 0.2, 0.12], start=1):
        out += amp * np.sin(2 * np.pi * f * k * (1 + (np.random.rand() - 0.5) * 0.004) * t)
    a = int(0.25 * SR)
    r = int(0.35 * SR)
    env = np.ones(n)
    env[:a] = np.linspace(0, 1, a)
    env[-r:] = np.linspace(1, 0, r)
    return out * env * vel * 0.10


def click(vel=1.0):
    """A short woodblock tick for the count-in."""
    n = int(0.06 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * 1400 * t) * np.exp(-t * 60)
    noise = np.random.randn(n) * np.exp(-t * 180)
    return (body * 0.7 + noise * 0.3) * vel * 0.35


# ---------------------------------------------------------------- chords
QUALITIES = {'': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10],
             'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], 'sus4': [0, 5, 7],
             'add9': [0, 4, 7, 14]}


def parse_chord(sym):
    """'Am7', 'G/B', 'Fmaj7' -> (chord midi notes around octave 3, bass midi)."""
    slash = None
    if '/' in sym:
        sym, slash = sym.split('/')
    i = 1
    if len(sym) > 1 and sym[1] in '#b':
        i = 2
    root, quality = sym[:i], sym[i:]
    root_m = midi(root + '3')
    notes = [root_m + iv for iv in QUALITIES[quality]]
    bass_m = midi((slash or root) + '2')
    return notes, bass_m


class Track:
    def __init__(self, spb):
        self.spb = spb
        self.ev = []

    def add(self, start_beat, samples):
        self.ev.append((start_beat * self.spb, samples))

    def render(self, total_beats):
        buf = np.zeros(int((total_beats * self.spb + 4.0) * SR))
        for start_s, s in self.ev:
            i = int(start_s * SR)
            buf[i:i + len(s)] += s
        return buf


# ---------------------------------------------------------------- reverb
def make_ir(decay, predelay):
    n = int(decay * SR)
    t = np.arange(n) / SR
    ir = np.random.randn(n) * np.exp(-t / (decay / 3.0))
    ir = np.concatenate([np.zeros(int(predelay * SR)), ir])
    ir[:200] = 0
    return ir


IR_L, IR_R = make_ir(2.0, 0.018), make_ir(2.1, 0.026)


# ---------------------------------------------------------------- rendering
def render_song(song):
    bpm = song['bpm']
    spb = 60.0 / bpm
    bpbar = song.get('beats_per_bar', 4)
    harm, bass, pads, pmel, perc = (Track(spb) for _ in range(5))

    beat = 0.0
    for section in song['sections']:
        vel = section.get('vel', 0.46)
        for chord_sym in section['bars']:
            notes, bass_m = parse_chord(chord_sym)
            bass.add(beat, piano(bass_m, bpbar * 0.5 * spb, vel * 0.9))
            bass.add(beat + bpbar * 0.5, piano(bass_m + 12, bpbar * 0.5 * spb, vel * 0.55))
            # eighth-note arpeggio over the bar, rocking through the upper notes
            steps = int(bpbar / 0.5)
            top = notes[1:] or notes
            for i in range(steps):
                mn = notes[0] if i == 0 else top[(i - 1) % len(top)]
                harm.add(beat + i * 0.5,
                         piano(mn + 12, 0.5 * spb * 0.95, vel * (0.55 + 0.1 * np.random.rand())))
            if section.get('pad'):
                for mn in notes:
                    pads.add(beat, pad(mn + 12, bpbar * spb, section.get('pad_vel', 0.8)))
            beat += bpbar
    total_beats = beat

    for b in range(song.get('count_in', 0)):
        perc.add(b, click(1.0 if b % bpbar == 0 else 0.6))

    lines = []
    for line in song['lines']:
        beat = line['start']
        words = []
        for text, notes in line['words']:
            word_start = beat
            for note, dur in notes:
                if note is not None:
                    pmel.add(beat, piano(midi(note), dur * spb * 0.95, 0.34))
                beat += dur
            words.append({'text': text,
                          'start': round(word_start * spb, 3),
                          'end': round(beat * spb, 3)})
        lines.append({'text': ' '.join(w['text'] for w in words),
                      'start': words[0]['start'],
                      'end': words[-1]['end'],
                      'words': words})

    h = harm.render(total_beats)
    bs = bass.render(total_beats)
    pd = pads.render(total_beats)
    pm = pmel.render(total_beats)
    pc = perc.render(total_beats)
    n = max(len(x) for x in (h, bs, pd, pm, pc))
    fit = lambda x: np.concatenate([x, np.zeros(n - len(x))])
    h, bs, pd, pm, pc = (fit(x) for x in (h, bs, pd, pm, pc))

    dry = 0.60 * h + 0.85 * bs + 0.55 * pd + 0.55 * pm + pc
    wet_l = fftconvolve(dry, IR_L)[:n]
    wet_r = fftconvolve(dry, IR_R)[:n]
    wet_l /= (np.max(np.abs(wet_l)) + 1e-9)
    wet_r /= (np.max(np.abs(wet_r)) + 1e-9)
    st = np.stack([dry * 0.97 + 0.24 * wet_l, dry * 0.97 + 0.24 * wet_r], axis=1)
    st /= (np.max(np.abs(st)) + 1e-9)
    st = np.tanh(st * 1.1) * 0.92
    fi, fo = int(0.05 * SR), int(2.0 * SR)
    st[:fi] *= np.linspace(0, 1, fi)[:, None]
    st[-fo:] *= np.linspace(1, 0, fo)[:, None]
    return st, lines


def write_mp3(stereo, path):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        tmp = f.name
    try:
        wavfile.write(tmp, SR, (stereo * 32767).astype(np.int16))
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp,
                        '-codec:a', 'libmp3lame', '-b:a', '128k', path], check=True)
    finally:
        os.unlink(tmp)


# ================================================================== the songs
# A word is (text, [(note, beats), ...]) — a word may span several notes, and a
# None note is a rest. Line `start` is an absolute beat from the top of the song.

LIGHT_ON = {
    'id': 'light-on',
    'title': 'Light On',
    'artist': 'ArthurCode Originals',
    'mood': 'Slow ballad · 72 BPM · key of C',
    'bpm': 72,
    'beats_per_bar': 4,
    'sections': [
        {'name': 'intro', 'bars': ['Cmaj7', 'Am7', 'Fmaj7', 'G'], 'vel': 0.44},
        {'name': 'verse', 'bars': ['Cmaj7', 'G/B', 'Am7', 'C/E', 'Fmaj7', 'C/E', 'Dm7', 'G'], 'vel': 0.44},
        {'name': 'pre', 'bars': ['Fmaj7', 'G', 'Em7', 'Am7'], 'vel': 0.5, 'pad': True, 'pad_vel': 0.5},
        {'name': 'chorus', 'bars': ['Fmaj7', 'G', 'Em7', 'Am7', 'Dm7', 'G', 'Cmaj7', 'G'], 'vel': 0.5,
         'pad': True, 'pad_vel': 0.9},
        {'name': 'outro', 'bars': ['Fmaj7', 'G', 'Am7', 'Cmaj7'], 'vel': 0.44, 'pad': True, 'pad_vel': 0.6},
    ],
    'lines': [
        {'start': 16, 'words': [('I', [('E4', 1)]), ('left', [('G4', 1)]), ('the', [('C5', 1.5)]),
                                ('light', [('B4', 0.5)]), ('on', [('A4', 1)]), ('for', [('G4', 1)]),
                                ('you', [('E4', 2)])]},
        {'start': 24, 'words': [('but', [('A4', 1)]), ('every', [('C5', 1), ('B4', 1.5)]),
                                ('room', [('A4', 0.5)]), ('feels', [('G4', 1)]), ('so', [('E4', 1)]),
                                ('wide', [('G4', 2)])]},
        {'start': 32, 'words': [('your', [('F4', 1)]), ('coffee', [('A4', 1), ('C5', 1.5)]),
                                ('cup', [('A4', 0.5)]), ('still', [('G4', 1)]),
                                ('untouched', [('E4', 1), ('E4', 2)])]},
        {'start': 40, 'words': [('the', [('D4', 1)]), ('silence', [('F4', 1), ('A4', 1)]),
                                ('calls', [('G4', 1)]), ('out', [('G4', 1)]), ('your', [('F4', 1)]),
                                ('name', [('E4', 2)])]},
        {'start': 48, 'words': [('I', [('A4', 1)]), ('count', [('A4', 1)]), ('the', [('G4', 1)]),
                                ('days', [('A4', 1)]), ("you've", [('B4', 1)]), ('been', [('B4', 1)]),
                                ('gone', [('A4', 2)])]},
        {'start': 56, 'words': [('and', [('G4', 1)]), ('pray', [('A4', 1)]), ('the', [('B4', 1)]),
                                ('night', [('C5', 1)]), ('brings', [('D5', 1.5)]), ('you', [('B4', 0.5)]),
                                ('home', [('C5', 2)])]},
        {'start': 64, 'words': [("I'm", [('C5', 1)]), ('missing', [('D5', 1), ('E5', 1.5)]),
                                ('you', [('D5', 0.5)]),
                                ('everywhere', [('C5', 1), ('D5', 1), ('C5', 2)])]},
        {'start': 72, 'words': [('in', [('B4', 1)]), ('every', [('C5', 1), ('D5', 1.5)]),
                                ('song', [('B4', 0.5)]), ('that', [('A4', 1)]), ('we', [('C5', 1)]),
                                ('knew', [('A4', 2)])]},
        {'start': 80, 'words': [("I'd", [('A4', 1)]), ('give', [('B4', 1)]), ('the', [('C5', 1.5)]),
                                ('world', [('D5', 0.5)]), ('for', [('D5', 1)]), ('one', [('C5', 1)]),
                                ('more', [('B4', 2)])]},
        {'start': 88, 'words': [('day', [('C5', 2)]), ('to', [('E5', 1.5)]), ('hold', [('D5', 0.5)]),
                                ('you', [('C5', 1)]), ('so', [('B4', 1)]), ('close', [('C5', 2)])]},
        {'start': 96, 'words': [('come', [('C5', 2)]), ('home', [('A4', 2)]), ('to', [('G4', 2)]),
                                ('me', [('E4', 2)])]},
        {'start': 104, 'words': [("I'll", [('A4', 2)]), ('wait', [('G4', 2), (None, 1)]),
                                 ('here', [('C5', 1)]), ('for', [('E4', 1)]), ('you', [('C4', 1)])]},
    ],
}

CITY_LIGHTS = {
    'id': 'city-lights',
    'title': 'City Lights',
    'artist': 'ArthurCode Originals',
    'mood': 'Upbeat pop · 108 BPM · key of C',
    'bpm': 108,
    'beats_per_bar': 4,
    'count_in': 4,
    'sections': [
        {'name': 'intro', 'bars': ['C', 'G', 'Am', 'F'], 'vel': 0.46},
        {'name': 'verse1', 'bars': ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'], 'vel': 0.46},
        {'name': 'chorus1', 'bars': ['F', 'G', 'C', 'Am', 'F', 'G', 'C', 'G'], 'vel': 0.52,
         'pad': True, 'pad_vel': 0.9},
        {'name': 'verse2', 'bars': ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'], 'vel': 0.46},
        {'name': 'chorus2', 'bars': ['F', 'G', 'C', 'Am', 'F', 'G', 'C', 'G'], 'vel': 0.52,
         'pad': True, 'pad_vel': 0.9},
        {'name': 'outro', 'bars': ['F', 'G', 'C', 'C'], 'vel': 0.46, 'pad': True, 'pad_vel': 0.7},
    ],
    'lines': [
        {'start': 16, 'words': [('We', [('G4', 1)]), ('take', [('C5', 1)]), ('the', [('C5', 0.5)]),
                                ('last', [('D5', 1.5)]), ('train', [('C5', 1)]), ('out', [('A4', 3)])]},
        {'start': 24, 'words': [('the', [('G4', 1)]), ('platform', [('A4', 1), ('C5', 1)]),
                                ('almost', [('C5', 1), ('D5', 1)]), ('empty', [('E5', 1), ('D5', 2)])]},
        {'start': 32, 'words': [('you', [('G4', 1)]), ('laugh', [('C5', 1)]), ('at', [('C5', 0.5)]),
                                ('something', [('D5', 1.5), ('C5', 1)]), ('small', [('A4', 3)])]},
        {'start': 40, 'words': [('and', [('A4', 1)]), ('suddenly', [('C5', 1), ('D5', 1), ('E5', 1)]),
                                ('the', [('D5', 1)]), ('night', [('C5', 1)]), ('is', [('D5', 1)]),
                                ('ours', [('G4', 1)])]},
        {'start': 48, 'words': [('So', [('F4', 1)]), ('turn', [('A4', 1)]), ('the', [('C5', 1)]),
                                ('city', [('D5', 1), ('E5', 1)]), ('lights', [('D5', 3)])]},
        {'start': 56, 'words': [('up', [('E5', 1)]), ('till', [('F5', 1)]), ('the', [('E5', 1)]),
                                ('morning', [('D5', 1), ('C5', 1)]), ('finds', [('D5', 1)]),
                                ('us', [('C5', 2)])]},
        {'start': 64, 'words': [('sing', [('A4', 1)]), ('it', [('C5', 1)]), ('like', [('D5', 1)]),
                                ('nobody', [('E5', 1), ('D5', 1), ('C5', 1)]), ('knows', [('D5', 2)])]},
        {'start': 72, 'words': [('the', [('G4', 1)]), ('words', [('C5', 1)]), ('but', [('D5', 1)]),
                                ('us', [('E5', 1)]), ('two', [('C5', 4)])]},
        {'start': 80, 'words': [('The', [('G4', 1)]), ('shopfronts', [('C5', 1), ('C5', 0.5)]),
                                ('all', [('D5', 1.5)]), ('go', [('C5', 1)]), ('dark', [('A4', 3)])]},
        {'start': 88, 'words': [('the', [('G4', 1)]), ('river', [('A4', 1), ('C5', 1)]),
                                ('keeps', [('C5', 1)]), ('the', [('D5', 1)]), ('neon', [('E5', 1), ('D5', 2)])]},
        {'start': 96, 'words': [('we', [('G4', 1)]), ('write', [('C5', 1)]), ('our', [('C5', 0.5)]),
                                ('names', [('D5', 1.5)]), ('in', [('C5', 1)]), ('steam', [('A4', 3)])]},
        {'start': 104, 'words': [('on', [('A4', 1)]), ('every', [('C5', 1), ('D5', 1)]),
                                 ('window', [('E5', 1), ('D5', 1)]), ('that', [('C5', 1)]),
                                 ('we', [('D5', 1)]), ('pass', [('G4', 1)])]},
        {'start': 112, 'words': [('So', [('F4', 1)]), ('turn', [('A4', 1)]), ('the', [('C5', 1)]),
                                 ('city', [('D5', 1), ('E5', 1)]), ('lights', [('D5', 3)])]},
        {'start': 120, 'words': [('up', [('E5', 1)]), ('till', [('F5', 1)]), ('the', [('E5', 1)]),
                                 ('morning', [('D5', 1), ('C5', 1)]), ('finds', [('D5', 1)]),
                                 ('us', [('C5', 2)])]},
        {'start': 128, 'words': [('sing', [('A4', 1)]), ('it', [('C5', 1)]), ('like', [('D5', 1)]),
                                 ('nobody', [('E5', 1), ('D5', 1), ('C5', 1)]), ('knows', [('D5', 2)])]},
        {'start': 136, 'words': [('the', [('G4', 1)]), ('words', [('C5', 1)]), ('but', [('D5', 1)]),
                                 ('us', [('E5', 1)]), ('two', [('C5', 4)])]},
        {'start': 144, 'words': [('la', [('F4', 2)]), ('la', [('A4', 2)]), ('la', [('C5', 2)]),
                                 ('la', [('D5', 2)])]},
        {'start': 152, 'words': [('till', [('E5', 2)]), ('the', [('D5', 1)]), ('morning', [('C5', 1), ('G4', 1)]),
                                 ('comes', [('C5', 3)])]},
    ],
}

TWINKLE = {
    'id': 'twinkle',
    'title': 'Twinkle, Twinkle, Little Star',
    'artist': 'Traditional · warm-up',
    'mood': 'Easy warm-up · 96 BPM · key of C',
    'bpm': 96,
    'beats_per_bar': 4,
    'count_in': 4,
    'sections': [
        {'name': 'intro', 'bars': ['C', 'G'], 'vel': 0.46},
        {'name': 'a', 'bars': ['C', 'F', 'F', 'C'], 'vel': 0.46},
        {'name': 'b', 'bars': ['C', 'G', 'C', 'G'], 'vel': 0.46, 'pad': True, 'pad_vel': 0.6},
        {'name': 'a2', 'bars': ['C', 'F', 'F', 'C'], 'vel': 0.46, 'pad': True, 'pad_vel': 0.6},
    ],
    'lines': [
        {'start': 8, 'words': [('Twinkle', [('C4', 1), ('C4', 1)]), ('twinkle', [('G4', 1), ('G4', 1)]),
                               ('little', [('A4', 1), ('A4', 1)]), ('star', [('G4', 2)])]},
        {'start': 16, 'words': [('how', [('F4', 1)]), ('I', [('F4', 1)]),
                                ('wonder', [('E4', 1), ('E4', 1)]), ('what', [('D4', 1)]),
                                ('you', [('D4', 1)]), ('are', [('C4', 2)])]},
        {'start': 24, 'words': [('Up', [('G4', 1)]), ('above', [('G4', 1), ('F4', 1)]),
                                ('the', [('F4', 1)]), ('world', [('E4', 1)]), ('so', [('E4', 1)]),
                                ('high', [('D4', 2)])]},
        {'start': 32, 'words': [('like', [('G4', 1)]), ('a', [('G4', 1)]),
                                ('diamond', [('F4', 1), ('F4', 1)]), ('in', [('E4', 1)]),
                                ('the', [('E4', 1)]), ('sky', [('D4', 2)])]},
        {'start': 40, 'words': [('Twinkle', [('C4', 1), ('C4', 1)]), ('twinkle', [('G4', 1), ('G4', 1)]),
                                ('little', [('A4', 1), ('A4', 1)]), ('star', [('G4', 2)])]},
        {'start': 48, 'words': [('how', [('F4', 1)]), ('I', [('F4', 1)]),
                                ('wonder', [('E4', 1), ('E4', 1)]), ('what', [('D4', 1)]),
                                ('you', [('D4', 1)]), ('are', [('C4', 2)])]},
    ],
}

SONGS = [LIGHT_ON, CITY_LIGHTS, TWINKLE]


def main():
    songs_dir = os.path.join(OUT_DIR, 'Songs')
    os.makedirs(songs_dir, exist_ok=True)
    manifest = []
    for song in SONGS:
        print(f"rendering {song['title']}...")
        np.random.seed(7)
        stereo, lines = render_song(song)
        audio_name = f"{song['id']}.mp3"
        write_mp3(stereo, os.path.join(songs_dir, audio_name))
        duration = round(len(stereo) / SR, 2)
        manifest.append({
            'id': song['id'],
            'title': song['title'],
            'artist': song['artist'],
            'mood': song['mood'],
            'bpm': song['bpm'],
            'duration': duration,
            'audio': audio_name,
            'lines': lines,
        })
        print(f"  {audio_name}  {duration:.1f}s  {len(lines)} lines")
    path = os.path.join(OUT_DIR, 'songs.json')
    with open(path, 'w') as f:
        json.dump({'songs': manifest}, f, indent=2, ensure_ascii=False)
    print(f"wrote {path}")


if __name__ == '__main__':
    main()
