# Karaoke App Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a local karaoke app with YouTube search, muted IFrame visuals, yt-dlp audio extraction proxied through Express, and real-time Tone.js pitch shifting in the browser.

**Architecture:** React/Vite frontend fetches search results and audio via an Express backend on port 3002. The backend proxies YouTube API calls (hiding the API key) and pipes yt-dlp audio streams to the client. The frontend plays audio through a Tone.js PitchShift node on the Web Audio API while a muted YouTube IFrame shows visuals; the IFrame's `onStateChange` events keep audio in sync.

**Tech Stack:** React 18, TypeScript, Vite, Tailwind CSS, Tone.js; Node.js, Express, TypeScript, ts-node-dev; yt-dlp (system binary); YouTube Data API v3.

---

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json` (root)
- Create: `client/` (Vite React TS app)
- Create: `server/` (Node/Express TS app)

**Step 1: Init root package.json**

```bash
cd /Users/bevan/projects/karaoke
cat > package.json << 'EOF'
{
  "name": "karaoke",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "concurrently \"npm run dev --prefix server\" \"npm run dev --prefix client\"",
    "install:all": "npm install && npm install --prefix client && npm install --prefix server"
  },
  "devDependencies": {
    "concurrently": "^8.2.2"
  }
}
EOF
npm install
```

**Step 2: Scaffold Vite frontend**

```bash
cd /Users/bevan/projects/karaoke
npm create vite@latest client -- --template react-ts
cd client && npm install
```

**Step 3: Install frontend deps**

```bash
cd /Users/bevan/projects/karaoke/client
npm install tone @types/youtube
npm install -D tailwindcss postcss autoprefixer
npx tailwindcss init -p
```

**Step 4: Configure Tailwind**

Edit `client/tailwind.config.js`:
```js
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
}
```

Replace `client/src/index.css` content:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

**Step 5: Scaffold Express backend**

```bash
mkdir -p /Users/bevan/projects/karaoke/server/src
cd /Users/bevan/projects/karaoke/server
cat > package.json << 'EOF'
{
  "name": "karaoke-server",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "ts-node-dev --respawn --transpile-only src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "axios": "^1.6.0",
    "cors": "^2.8.5",
    "dotenv": "^16.3.1",
    "express": "^4.18.2"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "@types/node": "^20.10.0",
    "ts-node-dev": "^2.0.0",
    "typescript": "^5.3.2"
  }
}
EOF
npm install
```

**Step 6: Create server tsconfig**

```bash
cat > /Users/bevan/projects/karaoke/server/tsconfig.json << 'EOF'
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*"]
}
EOF
```

**Step 7: Create .env file**

```bash
cat > /Users/bevan/projects/karaoke/server/.env << 'EOF'
YOUTUBE_API_KEY=your_api_key_here
PORT=3002
EOF
```

Also create `/Users/bevan/projects/karaoke/server/.env.example`:
```
YOUTUBE_API_KEY=your_api_key_here
PORT=3002
```

**Step 8: Create .gitignore**

```bash
cat > /Users/bevan/projects/karaoke/.gitignore << 'EOF'
node_modules/
client/node_modules/
server/node_modules/
server/dist/
server/.env
client/dist/
.DS_Store
EOF
```

**Step 9: Init git**

```bash
cd /Users/bevan/projects/karaoke
git init
git add .
git commit -m "chore: project scaffolding"
```

---

### Task 2: Express Server — Base Setup

**Files:**
- Create: `server/src/index.ts`

**Step 1: Write server entry point**

Create `server/src/index.ts`:
```typescript
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

export default app;
```

**Step 2: Verify server starts**

```bash
cd /Users/bevan/projects/karaoke/server
npm run dev
```
Expected: `Server running on http://localhost:3002`

In another terminal:
```bash
curl http://localhost:3002/health
```
Expected: `{"status":"ok"}`

**Step 3: Commit**

```bash
cd /Users/bevan/projects/karaoke
git add server/src/index.ts
git commit -m "feat: express server base setup"
```

---

### Task 3: YouTube Search Endpoint

**Files:**
- Create: `server/src/routes/search.ts`
- Modify: `server/src/index.ts`

**Step 1: Create search route**

Create `server/src/routes/search.ts`:
```typescript
import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const { q } = req.query;
  if (!q || typeof q !== 'string') {
    res.status(400).json({ error: 'Missing query parameter q' });
    return;
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'YouTube API key not configured' });
    return;
  }

  try {
    const response = await axios.get(
      'https://www.googleapis.com/youtube/v3/search',
      {
        params: {
          part: 'snippet',
          q,
          type: 'video',
          maxResults: 12,
          key: apiKey,
        },
      }
    );

    const items = response.data.items.map((item: any) => ({
      videoId: item.id.videoId,
      title: item.snippet.title,
      channel: item.snippet.channelTitle,
      thumbnail: item.snippet.thumbnails.medium.url,
    }));

    res.json({ items });
  } catch (err: any) {
    const status = err.response?.status || 500;
    const message = err.response?.data?.error?.message || 'Search failed';
    res.status(status).json({ error: message });
  }
});

export default router;
```

**Step 2: Register route in index.ts**

Add to `server/src/index.ts` after the cors/json middleware:
```typescript
import searchRouter from './routes/search';
// ...
app.use('/api/search', searchRouter);
```

**Step 3: Manual test**

```bash
curl "http://localhost:3002/api/search?q=bohemian+rhapsody"
```
Expected: JSON with `items` array containing `videoId`, `title`, `channel`, `thumbnail`.

**Step 4: Commit**

```bash
git add server/src/routes/search.ts server/src/index.ts
git commit -m "feat: youtube search endpoint"
```

---

### Task 4: Audio Proxy Endpoint (yt-dlp)

**Files:**
- Create: `server/src/routes/audio.ts`
- Modify: `server/src/index.ts`

**Step 1: Verify yt-dlp is available**

```bash
yt-dlp --version
```
Expected: version string. If missing, install: `brew install yt-dlp`

**Step 2: Create audio route**

Create `server/src/routes/audio.ts`:
```typescript
import { Router, Request, Response } from 'express';
import { spawn } from 'child_process';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const { videoId } = req.query;
  if (!videoId || typeof videoId !== 'string') {
    res.status(400).json({ error: 'Missing videoId' });
    return;
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;

  // Get the direct audio stream URL from yt-dlp
  const ytdlp = spawn('yt-dlp', [
    '-f', 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio',
    '--get-url',
    url,
  ]);

  let streamUrl = '';
  let errorOutput = '';

  ytdlp.stdout.on('data', (data: Buffer) => {
    streamUrl += data.toString().trim();
  });

  ytdlp.stderr.on('data', (data: Buffer) => {
    errorOutput += data.toString();
  });

  ytdlp.on('close', async (code) => {
    if (code !== 0 || !streamUrl) {
      console.error('yt-dlp error:', errorOutput);
      res.status(500).json({ error: 'Failed to extract audio URL' });
      return;
    }

    // Redirect to the direct stream URL
    // The browser will fetch it directly; for CORS we return the URL
    res.json({ url: streamUrl });
  });
});

export default router;
```

**Step 3: Register audio route in index.ts**

```typescript
import audioRouter from './routes/audio';
// ...
app.use('/api/audio', audioRouter);
```

**Step 4: Manual test**

```bash
curl "http://localhost:3002/api/audio?videoId=dQw4w9WgXcQ"
```
Expected: JSON `{ "url": "https://..." }` — a long googlevideo.com URL.

**Step 5: Commit**

```bash
git add server/src/routes/audio.ts server/src/index.ts
git commit -m "feat: yt-dlp audio URL extraction endpoint"
```

---

### Task 5: Frontend — App Shell & Layout

**Files:**
- Modify: `client/src/App.tsx`
- Modify: `client/src/main.tsx`
- Modify: `client/index.html`

**Step 1: Update index.html title**

In `client/index.html`, change `<title>` to `Karaoke`.

**Step 2: Set dark background in main.tsx**

`client/src/main.tsx` — ensure body has dark bg (add class via index.css or inline). Add to `client/src/index.css`:
```css
body {
  @apply bg-gray-950 text-white min-h-screen;
}
```

**Step 3: Write App.tsx shell**

Replace `client/src/App.tsx`:
```tsx
import { useState } from 'react';
import SearchBar from './components/SearchBar';
import SearchResults from './components/SearchResults';
import Player from './components/Player';

export interface VideoResult {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

function App() {
  const [results, setResults] = useState<VideoResult[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<VideoResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const handleSearch = async (query: string) => {
    if (!query.trim()) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`http://localhost:3002/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setResults(data.items);
    } catch (err: any) {
      setSearchError(err.message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelect = (video: VideoResult) => {
    setSelectedVideo(video);
  };

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col">
      <header className="p-6 border-b border-gray-800">
        <h1 className="text-4xl font-bold text-center text-purple-400 tracking-widest uppercase">
          🎤 Karaoke
        </h1>
      </header>

      {!selectedVideo ? (
        <main className="flex-1 flex flex-col items-center p-6 gap-8">
          <SearchBar onSearch={handleSearch} isLoading={isSearching} />
          {searchError && (
            <p className="text-red-400 text-lg">{searchError}</p>
          )}
          {results.length > 0 && (
            <SearchResults results={results} onSelect={handleSelect} />
          )}
        </main>
      ) : (
        <Player
          video={selectedVideo}
          onBack={() => setSelectedVideo(null)}
        />
      )}
    </div>
  );
}

export default App;
```

**Step 4: Create components directory**

```bash
mkdir -p /Users/bevan/projects/karaoke/client/src/components
```

**Step 5: Commit**

```bash
git add client/src/App.tsx client/src/main.tsx client/src/index.css client/index.html
git commit -m "feat: app shell layout"
```

---

### Task 6: SearchBar Component

**Files:**
- Create: `client/src/components/SearchBar.tsx`

**Step 1: Write SearchBar**

Create `client/src/components/SearchBar.tsx`:
```tsx
import { useState, KeyboardEvent } from 'react';

interface Props {
  onSearch: (query: string) => void;
  isLoading: boolean;
}

export default function SearchBar({ onSearch, isLoading }: Props) {
  const [query, setQuery] = useState('');

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') onSearch(query);
  };

  return (
    <div className="flex gap-4 w-full max-w-3xl">
      <input
        type="text"
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Search for a song..."
        className="flex-1 bg-gray-800 text-white text-2xl px-6 py-4 rounded-xl border border-gray-600 focus:outline-none focus:border-purple-500 placeholder-gray-500"
      />
      <button
        onClick={() => onSearch(query)}
        disabled={isLoading}
        className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-2xl px-8 py-4 rounded-xl font-semibold transition-colors"
      >
        {isLoading ? '...' : 'Search'}
      </button>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add client/src/components/SearchBar.tsx
git commit -m "feat: search bar component"
```

---

### Task 7: SearchResults Component

**Files:**
- Create: `client/src/components/SearchResults.tsx`

**Step 1: Write SearchResults**

Create `client/src/components/SearchResults.tsx`:
```tsx
import { VideoResult } from '../App';

interface Props {
  results: VideoResult[];
  onSelect: (video: VideoResult) => void;
}

export default function SearchResults({ results, onSelect }: Props) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 w-full max-w-6xl">
      {results.map(video => (
        <button
          key={video.videoId}
          onClick={() => onSelect(video)}
          className="bg-gray-800 rounded-xl overflow-hidden hover:bg-gray-700 hover:scale-105 transition-all text-left group"
        >
          <img
            src={video.thumbnail}
            alt={video.title}
            className="w-full aspect-video object-cover"
          />
          <div className="p-4">
            <p className="text-white text-lg font-semibold line-clamp-2 group-hover:text-purple-300">
              {video.title}
            </p>
            <p className="text-gray-400 text-base mt-1">{video.channel}</p>
          </div>
        </button>
      ))}
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add client/src/components/SearchResults.tsx
git commit -m "feat: search results grid component"
```

---

### Task 8: Audio Engine (Tone.js Pitch Shifting)

**Files:**
- Create: `client/src/hooks/useAudioEngine.ts`

**Step 1: Write audio engine hook**

Create `client/src/hooks/useAudioEngine.ts`:
```typescript
import { useRef, useCallback, useEffect } from 'react';
import * as Tone from 'tone';

export interface AudioEngine {
  load: (videoId: string) => Promise<void>;
  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  setPitch: (semitones: number) => void;
  isReady: () => boolean;
}

export function useAudioEngine(): AudioEngine {
  const playerRef = useRef<Tone.Player | null>(null);
  const pitchShiftRef = useRef<Tone.PitchShift | null>(null);
  const currentPitchRef = useRef(0);

  // Clean up previous audio graph
  const cleanup = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.stop();
      playerRef.current.disconnect();
      playerRef.current.dispose();
      playerRef.current = null;
    }
    if (pitchShiftRef.current) {
      pitchShiftRef.current.disconnect();
      pitchShiftRef.current.dispose();
      pitchShiftRef.current = null;
    }
  }, []);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const load = useCallback(async (videoId: string) => {
    cleanup();

    // Fetch audio URL from backend
    const res = await fetch(`http://localhost:3002/api/audio?videoId=${videoId}`);
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to fetch audio URL');
    }
    const { url } = await res.json();

    // Ensure AudioContext is started (requires user gesture)
    await Tone.start();

    // Build Tone.js graph: Player -> PitchShift -> Destination
    const pitchShift = new Tone.PitchShift(currentPitchRef.current).toDestination();
    const player = new Tone.Player(url).connect(pitchShift);

    // Wait for player to load the audio buffer
    await Tone.loaded();

    pitchShiftRef.current = pitchShift;
    playerRef.current = player;
  }, [cleanup]);

  const play = useCallback(async () => {
    if (!playerRef.current) return;
    await Tone.start();
    if (playerRef.current.state !== 'started') {
      playerRef.current.start();
    }
  }, []);

  const pause = useCallback(() => {
    if (playerRef.current && playerRef.current.state === 'started') {
      playerRef.current.stop();
    }
  }, []);

  const stop = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.stop();
    }
  }, []);

  const setPitch = useCallback((semitones: number) => {
    currentPitchRef.current = semitones;
    if (pitchShiftRef.current) {
      pitchShiftRef.current.pitch = semitones;
    }
  }, []);

  const isReady = useCallback(() => {
    return playerRef.current !== null;
  }, []);

  return { load, play, pause, stop, setPitch, isReady };
}
```

**Step 2: Create hooks directory and commit**

```bash
mkdir -p /Users/bevan/projects/karaoke/client/src/hooks
git add client/src/hooks/useAudioEngine.ts
git commit -m "feat: tone.js audio engine hook with pitch shifting"
```

---

### Task 9: PitchControl Component

**Files:**
- Create: `client/src/components/PitchControl.tsx`

**Step 1: Write PitchControl**

Create `client/src/components/PitchControl.tsx`:
```tsx
interface Props {
  pitch: number;
  onChange: (semitones: number) => void;
}

const MIN = -12;
const MAX = 12;

export default function PitchControl({ pitch, onChange }: Props) {
  const clamp = (v: number) => Math.max(MIN, Math.min(MAX, v));

  return (
    <div className="flex flex-col items-center gap-4 bg-gray-800 rounded-2xl p-6 w-full max-w-md">
      <h2 className="text-gray-300 text-xl font-semibold uppercase tracking-widest">Pitch</h2>

      {/* Current value display */}
      <div className="text-6xl font-bold text-purple-400 w-32 text-center">
        {pitch > 0 ? `+${pitch}` : pitch}
      </div>

      {/* Slider */}
      <input
        type="range"
        min={MIN}
        max={MAX}
        step={1}
        value={pitch}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full h-4 accent-purple-500 cursor-pointer"
      />
      <div className="flex justify-between w-full text-gray-500 text-sm">
        <span>{MIN}</span>
        <span>0</span>
        <span>+{MAX}</span>
      </div>

      {/* Buttons */}
      <div className="flex gap-4 items-center mt-2">
        <button
          onClick={() => onChange(clamp(pitch - 1))}
          className="bg-gray-700 hover:bg-gray-600 text-white text-3xl w-16 h-16 rounded-full font-bold transition-colors"
        >
          −
        </button>
        <button
          onClick={() => onChange(0)}
          className="bg-gray-600 hover:bg-gray-500 text-white text-lg px-6 h-16 rounded-full font-semibold transition-colors"
        >
          Reset
        </button>
        <button
          onClick={() => onChange(clamp(pitch + 1))}
          className="bg-gray-700 hover:bg-gray-600 text-white text-3xl w-16 h-16 rounded-full font-bold transition-colors"
        >
          +
        </button>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add client/src/components/PitchControl.tsx
git commit -m "feat: pitch control component"
```

---

### Task 10: Player Component (IFrame + Audio + Pitch Sync)

**Files:**
- Create: `client/src/components/Player.tsx`

**Step 1: Add YouTube IFrame API type declarations**

The `@types/youtube` package provides `YT` global types. Verify it's installed:
```bash
cd /Users/bevan/projects/karaoke/client
ls node_modules/@types/youtube 2>/dev/null || npm install @types/youtube
```

**Step 2: Write Player component**

Create `client/src/components/Player.tsx`:
```tsx
import { useEffect, useRef, useState, useCallback } from 'react';
import { VideoResult } from '../App';
import PitchControl from './PitchControl';
import { useAudioEngine } from '../hooks/useAudioEngine';

interface Props {
  video: VideoResult;
  onBack: () => void;
}

declare global {
  interface Window {
    onYouTubeIframeAPIReady: () => void;
    YT: typeof YT;
  }
}

let ytApiLoaded = false;

function loadYouTubeAPI(): Promise<void> {
  if (ytApiLoaded || window.YT?.Player) {
    ytApiLoaded = true;
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
    window.onYouTubeIframeAPIReady = () => {
      ytApiLoaded = true;
      resolve();
    };
  });
}

export default function Player({ video, onBack }: Props) {
  const iframeContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YT.Player | null>(null);
  const [pitch, setPitch] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(true);
  const audioEngine = useAudioEngine();

  const handlePitchChange = useCallback((semitones: number) => {
    setPitch(semitones);
    audioEngine.setPitch(semitones);
  }, [audioEngine]);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      // Load audio
      setIsLoadingAudio(true);
      setAudioError(null);
      try {
        await audioEngine.load(video.videoId);
        if (!cancelled) setIsLoadingAudio(false);
      } catch (err: any) {
        if (!cancelled) {
          setAudioError(err.message || 'Failed to load audio');
          setIsLoadingAudio(false);
        }
        return;
      }

      // Load YouTube IFrame API
      await loadYouTubeAPI();
      if (cancelled || !iframeContainerRef.current) return;

      ytPlayerRef.current = new window.YT.Player(iframeContainerRef.current, {
        videoId: video.videoId,
        playerVars: {
          autoplay: 0,
          controls: 1,
          mute: 1,          // Muted — audio comes from Web Audio API
          rel: 0,
          modestbranding: 1,
        },
        events: {
          onStateChange: (event: YT.OnStateChangeEvent) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              audioEngine.play();
            } else if (
              event.data === window.YT.PlayerState.PAUSED ||
              event.data === window.YT.PlayerState.ENDED
            ) {
              audioEngine.pause();
            }
          },
        },
      });
    }

    init();

    return () => {
      cancelled = true;
      audioEngine.stop();
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
    };
  }, [video.videoId]);

  return (
    <div className="flex-1 flex flex-col items-center gap-8 p-6">
      {/* Back button */}
      <div className="w-full max-w-5xl">
        <button
          onClick={onBack}
          className="text-gray-400 hover:text-white text-xl flex items-center gap-2 transition-colors"
        >
          ← Back to search
        </button>
      </div>

      {/* Video title */}
      <h2 className="text-3xl font-bold text-white text-center max-w-4xl">
        {video.title}
      </h2>
      <p className="text-gray-400 text-xl -mt-4">{video.channel}</p>

      {/* YouTube IFrame */}
      <div className="w-full max-w-4xl aspect-video bg-gray-900 rounded-2xl overflow-hidden">
        <div ref={iframeContainerRef} className="w-full h-full" />
      </div>

      {/* Audio status */}
      {isLoadingAudio && (
        <p className="text-yellow-400 text-lg">Loading audio...</p>
      )}
      {audioError && (
        <p className="text-red-400 text-lg">Audio error: {audioError}</p>
      )}

      {/* Pitch control */}
      <PitchControl pitch={pitch} onChange={handlePitchChange} />
    </div>
  );
}
```

**Step 3: Verify TypeScript compiles**

```bash
cd /Users/bevan/projects/karaoke/client
npx tsc --noEmit
```
Expected: no errors (or only minor type warnings, not errors).

**Step 4: Commit**

```bash
git add client/src/components/Player.tsx
git commit -m "feat: player component with yt iframe + audio sync + pitch control"
```

---

### Task 11: Vite Proxy Config (avoid CORS on audio)

**Files:**
- Modify: `client/vite.config.ts`

**Step 1: Update vite.config.ts to proxy /api to backend**

Replace `client/vite.config.ts`:
```typescript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
    },
  },
})
```

**Step 2: Update App.tsx and Player.tsx fetch URLs**

With the proxy in place, change all `http://localhost:3002/api/...` references to `/api/...` in:
- `client/src/App.tsx` (search fetch)
- `client/src/hooks/useAudioEngine.ts` (audio fetch)

**Step 3: Commit**

```bash
git add client/vite.config.ts client/src/App.tsx client/src/hooks/useAudioEngine.ts
git commit -m "feat: vite proxy for api routes"
```

---

### Task 12: README

**Files:**
- Create: `README.md`

**Step 1: Write README**

Create `/Users/bevan/projects/karaoke/README.md`:
```markdown
# Karaoke App

A local karaoke app. Search YouTube, pick a song — video plays muted via YouTube IFrame while audio is extracted server-side via yt-dlp and pitch-shifted in real time using Tone.js.

## Prerequisites

### 1. YouTube Data API v3 Key
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project → Enable **YouTube Data API v3**
3. Create an API key under Credentials

### 2. yt-dlp
```bash
brew install yt-dlp
# or
pip install yt-dlp
```

### 3. Node.js 18+

## Setup

```bash
git clone <repo>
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

1. **Search** — frontend calls `/api/search` which proxies YouTube Data API v3
2. **Select a song** — YouTube IFrame loads (muted); server calls `yt-dlp --get-url` to extract audio stream URL
3. **Audio** — Tone.js fetches audio buffer and routes it through a `PitchShift` node to speakers
4. **Sync** — YouTube IFrame `onStateChange` events (play/pause) mirror to the Web Audio playback
5. **Pitch** — slider ±12 semitones, ±1 buttons, reset button

## Pitch Control

| Control | Action |
|---------|--------|
| Slider | Continuously shift pitch −12 to +12 semitones |
| − / + buttons | Step by 1 semitone |
| Reset | Return to 0 (original pitch) |
```

**Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup instructions"
```

---

### Task 13: End-to-End Smoke Test

**Step 1: Start the app**

```bash
cd /Users/bevan/projects/karaoke
npm run dev
```

**Step 2: Open browser at http://localhost:5173**

**Step 3: Verify search**
- Type "bohemian rhapsody" → click Search
- Expected: grid of video results with thumbnails

**Step 4: Verify player**
- Click any result
- Expected: video title shown, YouTube IFrame loads, "Loading audio..." appears briefly, then disappears
- Expected: pitch control visible (slider, −/+/Reset buttons, value display)

**Step 5: Verify playback sync**
- Click play on YouTube IFrame
- Expected: audio plays through speakers (not from YouTube — IFrame is muted)
- Expected: pitch slider at 0 = normal pitch

**Step 6: Verify pitch shifting**
- While playing, drag slider to +4
- Expected: audio pitch shifts up noticeably
- Click Reset → pitch returns to 0

**Step 7: Commit final state**

```bash
git add -A
git commit -m "chore: final smoke test verified"
```
