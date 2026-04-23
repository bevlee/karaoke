# Karaoke

Two-service karaoke app. Phones control the queue via a hosted Remote UI; a Mac plays the video + pitch-shifted audio locally.

```
OKE (always-on)               Mac (run on party night)
─────────────────             ─────────────────────────
state-service                 server (Express, 127.0.0.1)
 • WebSocket hub               • yt-dlp download + cache
 • /api/search (YT proxy)      • Audio streaming
 • Serves Remote SPA           • Serves TV SPA → browser
```

Remote: `https://karaoke.beta.bevsoft.com` (phones open this in browser)  
TV: `http://localhost:3002` (Mac opens this, cast to TV via HDMI/AirPlay)

---

## Prerequisites

| Tool | Install |
|------|---------|
| Node 20+ | `brew install node` |
| Docker | [docker.com](https://docs.docker.com/desktop/mac/install/) |
| kubectl | `brew install kubectl` |
| yt-dlp | `brew install yt-dlp` |
| ffmpeg | `brew install ffmpeg` |

You also need a **YouTube Data API v3** key:
1. [Google Cloud Console](https://console.cloud.google.com/) → Create project → Enable **YouTube Data API v3**
2. Credentials → Create Credentials → API key

---

## Repo layout

```
karaoke/
├── shared/          Types + WS hooks shared between tv/ and remote/
├── tv/              TV frontend (Vite → builds into server/public/)
├── remote/          Remote frontend (Vite → builds into state-service/public/)
├── server/          Mac app: Express + yt-dlp + WS client to state service
├── state-service/   OKE app: Express + WebSocket hub + search proxy
└── k8s/             Kubernetes manifests
```

---

## Development

Install all dependencies once:

```bash
npm run install:all
```

### Run everything locally

**Terminal 1 — state service + Remote UI:**
```bash
npm run dev:remote
# state-service on :3001, Remote Vite dev server on :5174
```

**Terminal 2 — Mac server + TV UI:**
```bash
# Create server/.env first (see below)
npm run dev:tv
# server on :3002, TV Vite dev server on :5173
```

Point the TV at the local state service by setting in `tv/.env.local`:
```
VITE_STATE_SERVICE_WS_URL=ws://localhost:3001
```
(Without this the TV dev server falls back to `window.location`, which is wrong in dev.)

Create `server/.env`:
```
YOUTUBE_API_KEY=your_key_here
PORT=3002
STATE_SERVICE_URL=ws://localhost:3001
```

---

## Deploying the state service to OKE

The state service runs on OKE permanently. Deploy it whenever you change `state-service/` or `remote/`.

### 1. Build and push the image

The Dockerfile is at `state-service/Dockerfile`. It must be built from the **repo root** so it can copy `shared/` and `remote/`.

**One-time setup** (enables cross-platform builds on an Apple Silicon Mac):

```bash
docker buildx create --name karaoke-builder --use
docker buildx inspect --bootstrap
```

**Build for arm64** (OKE Ampere A1 nodes) and push in one step:

```bash
# From repo root
docker buildx build \
  --platform linux/arm64 \
  -t bevdev1/karaoke-state:0.3 \
  -f state-service/Dockerfile \
  --push \
  .
```

`buildx` + `--push` is required so the manifest is published as an arm64 image in Docker Hub. A plain `docker build` on an M-series Mac would produce an arm64 image locally, but `docker push` afterwards can strip the platform or push the host arch by accident — `buildx --push` is the reliable path.

If your OKE nodes are amd64, swap to `--platform linux/amd64`. For a multi-arch image that runs on either:

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t bevdev1/karaoke-state:0.3 \
  -f state-service/Dockerfile \
  --push \
  .
```

Bump the tag in [k8s/deployment.yaml](k8s/deployment.yaml):
```yaml
image: docker.io/bevdev1/karaoke-state:0.3
```

Verify the pushed image's architecture:
```bash
docker buildx imagetools inspect bevdev1/karaoke-state:0.3
```

### 2. Apply manifests

First deploy (or after changing secrets):
```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/secret.yaml        # see Secrets section below
kubectl apply -f k8s/cluster-issuer.yaml
kubectl apply -f k8s/
```

Rolling redeploy only:
```bash
kubectl apply -f k8s/deployment.yaml
kubectl rollout status -n karaoke deployment/karaoke
```

### 3. Smoke test

```bash
curl https://karaoke.beta.bevsoft.com/health
curl "https://karaoke.beta.bevsoft.com/api/search?q=test"
# Open https://karaoke.beta.bevsoft.com on a phone
```

### Secrets

`k8s/secret.yaml` is not committed. Create it once:

```bash
kubectl create secret generic karaoke-secret \
  --namespace karaoke \
  --from-literal=YOUTUBE_API_KEY=your_key_here \
  --dry-run=client -o yaml > k8s/secret.yaml

kubectl apply -f k8s/secret.yaml
```

---

## Running the Mac app (party night)

### 1. Build the TV frontend (once, or after TV changes)

```bash
npm run build:tv
# Outputs to server/public/ with wss://karaoke.beta.bevsoft.com hardcoded
# (via tv/.env.production)
```

### 2. Build the Mac server

```bash
npm run build:server
```

### 3. Start

```bash
npm start
# Starts server on http://127.0.0.1:3002 and opens the TV tab in your browser
# Cast that tab to your TV via HDMI or AirPlay
```

The Mac connects to `wss://karaoke.beta.bevsoft.com` automatically. Phones on any network open that URL and can immediately queue songs.

To override the state service URL (e.g. local testing):
```bash
STATE_SERVICE_URL=ws://localhost:3001 npm start
```

---

## How it works

1. **Phone searches** → Remote calls `/api/search` on the state service (YouTube Data API v3, key stays server-side)
2. **Phone queues a song** → `addToQueue` WebSocket message → state service broadcasts to all clients including Mac
3. **Mac downloads** → wsClient sees the new queue item, POSTs to its own `/api/cache/:videoId`, yt-dlp downloads audio to disk
4. **Mac plays** → TV view loads audio from local Express, routes through Tone.js `PitchShift` node, YouTube IFrame plays video muted in sync
5. **Phone adjusts pitch** → `setPitch` message → state service broadcasts `pitchChange` → Mac TV applies in real time
6. **Library sync** → when download completes, Mac pushes a `libraryUpdate` to the state service which broadcasts it; phones see the Downloaded tab update

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `yt-dlp not found` | `brew install yt-dlp` then restart the Mac server |
| `yt-dlp` errors / blocked | `yt-dlp -U` to update |
| No audio on TV | Click the TV tab first — browsers require a user gesture before Web Audio starts |
| Remote shows "Disconnected" | Check state service is running: `kubectl get pods -n karaoke` |
| Mac not connecting to state service | Check `STATE_SERVICE_URL` env var and that `wss://karaoke.beta.bevsoft.com` is reachable |
| Songs not downloading on Mac | Check Mac server logs for wsClient errors; verify yt-dlp works: `yt-dlp --version` |
