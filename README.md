# Karaoke App

A local karaoke app. Search YouTube, pick a song — video plays muted via YouTube IFrame while audio is extracted server-side via yt-dlp and pitch-shifted in real time using Tone.js.

## Prerequisites

### 1. YouTube Data API v3 Key

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project → Enable **YouTube Data API v3**
3. Go to **Credentials** → **Create Credentials** → **API key**
4. Copy the key

### 2. yt-dlp

```bash
brew install yt-dlp
# or
pip install yt-dlp
```

### 3. Node.js 18+

## Setup

```bash
cd karaoke
npm run install:all
```

Create `server/.env`:

```
YOUTUBE_API_KEY=your_key_here
PORT=3002
```

## Running

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:3002

## How It Works

1. **Search** — frontend calls `/api/search` which proxies the YouTube Data API v3 (keeps your key server-side)
2. **Select a song** — YouTube IFrame loads muted; server runs `yt-dlp --get-url` to extract a direct audio stream URL
3. **Audio** — Tone.js fetches the audio buffer and routes it through a `PitchShift` node to your speakers
4. **Sync** — YouTube IFrame `onStateChange` events (play/pause/end) mirror to the Web Audio playback
5. **Pitch** — real-time shifting from −12 to +12 semitones, no reloading required

## Pitch Controls

| Control | Action |
|---------|--------|
| Slider | Continuously shift pitch −12 to +12 semitones |
| − / + buttons | Step by 1 semitone |
| Reset | Return to 0 (original pitch) |

## Troubleshooting

- **"Failed to extract audio URL"** — make sure `yt-dlp` is installed and up to date (`yt-dlp -U`)
- **"YouTube API key not configured"** — check `server/.env` exists with a valid key
- **No audio** — click somewhere on the page first; browsers require a user gesture before Web Audio starts
