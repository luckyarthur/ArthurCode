# Sing — the iOS karaoke app

A standalone SwiftUI app (iOS 17+): pick a song, sing along to a backing track
with the lyrics scrolling and lighting up word by word, and record your voice
over it. Takes are saved on-device and can be played back with your voice mixed
against the music. No accounts, no network, no backend.

## Run it

```bash
cd apps/ios && xcodegen generate && open Sing.xcodeproj
```

`Sing.xcodeproj` is generated from `project.yml` (`brew install xcodegen`) and is
gitignored — regenerate it after adding files. From the command line:

```bash
cd apps/ios && xcodebuild -project Sing.xcodeproj -scheme Sing -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Plus' -derivedDataPath build build
```

## Layout

```
apps/ios/
  project.yml                  XcodeGen spec (bundle id, Info.plist, iOS 17 target)
  Sing/
    Sources/
      sing-app.swift           @main + the two-tab root
      models/song.swift        Song / LyricLine / LyricWord + SongLibrary (reads songs.json)
      models/take-store.swift  Take + the on-device store (Documents/Recordings + takes.json)
      audio/karaoke-engine.swift  Backing playback + synced mic recording + the playhead
      audio/take-player.swift  Take playback: voice and music started together, with balance
      views/                   library, sing, lyrics, take review, takes list, theme
    Resources/
      songs.json               Song manifest with word-level lyric timings
      Songs/*.mp3              Backing tracks
      Assets.xcassets          App icon, accent colour, launch background
```

File names are kebab-case to match the repo convention in `AGENTS.md`; the types
inside them are PascalCase as usual for Swift.

## Songs

The backing tracks and the lyric timings are **generated from one score** by
`scripts/karaoke_assets.py`, so they can't drift apart:

```bash
python3 scripts/karaoke_assets.py    # needs numpy, scipy and ffmpeg
python3 scripts/app_icon.py          # redraws the app icon
```

Each song is a chord progression plus a melody where every word carries its
notes and their lengths in beats. The script renders piano, bass, pad and a soft
guide melody (so a singer can find the pitch), writes the mix as MP3, and emits
`songs.json` with each word's start/end in seconds.

To add a song: append a spec to `SONGS` in that script and re-run it. Nothing in
the app needs to change.

Two of the three songs are originals written for this app; "Twinkle, Twinkle,
Little Star" is traditional. Don't add commercial recordings to `Resources/` —
the app has no licence for them.

## How the audio fits together

- **Recording in sync.** The backing player and the recorder are both started at
  a shared future point on the audio device clock (`deviceCurrentTime + 0.35`),
  so the saved vocal lines up with the music on playback.
- **Session categories.** `.playAndRecord` (speaker-defaulted) while recording,
  `.playback` for practice mode and for take playback.
- **Practice mode** skips the mic entirely — you can scrub the progress bar and
  pause. Both are disabled while recording so a take can't drift.
- **Takes** are AAC in `Documents/Recordings/`, indexed by `Documents/takes.json`.
  Entries whose audio has gone missing are dropped on load.
