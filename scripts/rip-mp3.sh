#!/usr/bin/env bash
#
# rip-mp3.sh — extract the audio from a video stream URL as an MP3.
#
# Usage:
#   ./scripts/rip-mp3.sh <video-url> [output-dir]
#
# Examples:
#   ./scripts/rip-mp3.sh "https://www.youtube.com/watch?v=..."
#   ./scripts/rip-mp3.sh "https://example.com/stream.m3u8" ~/Music
#
# Depends on: yt-dlp (the downloader) and ffmpeg (the audio extractor).

set -euo pipefail

url="${1:-}"
out_dir="${2:-.}"

if [[ -z "$url" ]]; then
  echo "Usage: $0 <video-url> [output-dir]" >&2
  exit 64
fi

# --- dependency checks -------------------------------------------------------
missing=()
command -v yt-dlp >/dev/null 2>&1 || missing+=("yt-dlp")
command -v ffmpeg  >/dev/null 2>&1 || missing+=("ffmpeg")

if (( ${#missing[@]} > 0 )); then
  echo "Missing required tool(s): ${missing[*]}" >&2
  echo "Install on macOS with:" >&2
  echo "  brew install ${missing[*]}" >&2
  exit 69
fi

mkdir -p "$out_dir"

# --- rip ---------------------------------------------------------------------
# -x / --extract-audio : keep only the audio track
# --audio-format mp3   : transcode to mp3 (via ffmpeg)
# --audio-quality 0    : best VBR quality
# -o ...               : "<title>.<ext>" inside the output dir
exec yt-dlp \
  --extract-audio \
  --audio-format mp3 \
  --audio-quality 0 \
  --embed-thumbnail \
  --add-metadata \
  -o "${out_dir%/}/%(title)s.%(ext)s" \
  "$url"
