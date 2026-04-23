# Plan: Split Karaoke into State Service + Mac App

## Context

Today the karaoke app is a single Node server ([server/src/index.ts](server/src/index.ts)) that does two unrelated jobs:

1. **State coordination** — a tiny in-memory queue + WebSocket fan-out ([server/src/ws.ts](server/src/ws.ts)). ~130 lines, no dependencies beyond `ws`.
2. **Media pipeline** — yt-dlp downloads, SQLite cache, audio streaming ([server/src/routes/cache.ts](server/src/routes/cache.ts), [audio.ts](server/src/routes/audio.ts)). Needs a 50Gi PVC and `ffmpeg`+`yt-dlp` binaries.

It all runs on OKE in one pod ([k8s/statefulset.yaml](k8s/statefulset.yaml)), so every karaoke session pushes audio bytes out of the cluster and pays for cloud disk that could live on the Mac.

**Target: two deployable apps, two frontends, one small shared folder.**

- **State service** — tiny, always-on, on OKE at `karaoke.beta.bevsoft.com`. Holds queue + library snapshot, fans out via WS, proxies YouTube search. Serves the **Remote** SPA (search, queue, downloaded library, pitch, skip). No media, no disk.
- **Mac app** — the existing monolith minus state/search. Express + the **TV** SPA (audio engine, YouTube iframe, cast-to-TV display). Adds a WS client that connects out to the state service. Owns all media: yt-dlp, SQLite, audio streaming. Binds to `127.0.0.1` only.
- **Frontends are split.** The Remote and TV are separate Vite apps with their own bundles, dependencies, and build outputs — they share only a small `shared/` folder for types and the two WS hooks. The TV drags in Tone.js + YouTube iframe (big); the Remote doesn't.

**User stories this addresses:**
- Remote searches YouTube → state service proxies the API → Remote adds results to queue.
- Queue propagates to state service → Mac's TV view plays on its turn.
- Remote has a "Downloaded" tab fed by the Mac's library (via WS), with thumbnail + title for each song.
- Remote can add and delete from the queue.
- Mac is the sole owner of downloaded media; it publishes library changes to the state service.
- Mac binds to localhost only — phones never reach Mac's network.

The Remote is a **pure SPA** — no Express of its own. The state service is effectively its backend: WS for queue/library, HTTP for search.

## Target Architecture

```
┌─────────────────────────────────────┐
│ OKE: state service                  │
│ • Express + WS                      │
│ • /api/search (YT proxy)            │
│ • Serves Remote SPA                 │
│ • Holds queue + library snapshot    │
└──────┬──────────────────────┬───────┘
       │ wss                  │ wss (client)
       │                      │
┌──────▼────────┐   ┌─────────▼────────────────┐
│ Phone Remote  │   │ Mac (monolith)           │
│ (remote/ SPA) │   │ ┌──────────────────────┐ │
│               │   │ │ tv/ SPA (React+Tone) │ │
└───────────────┘   │ └──────────┬───────────┘ │
                    │            │ http local  │
                    │ ┌──────────▼───────────┐ │
                    │ │ Express (127.0.0.1): │ │
                    │ │ • WS client → OKE    │ │
                    │ │ • yt-dlp, cache, DB  │ │
                    │ │ • Serves tv/ bundle  │ │
                    │ └──────────────────────┘ │
                    └──────────────────────────┘
                    (no inbound network)
```

## Repo Layout

```
karaoke/
├── shared/                  NEW — imported by tv/ and remote/ via relative path
│   ├── types.ts             VideoResult, LibrarySong, WSMessage types
│   └── hooks/
│       ├── useKaraokeSync.ts  Lifted from client/src/hooks/useKaraokeSync.ts
│       └── useLibrary.ts      NEW — library snapshot + requestDownload
├── tv/                      NEW — Mac TV frontend (ex-TVView + audio engine)
│   ├── src/
│   │   ├── main.tsx
│   │   ├── TVView.tsx       Moved from client/src/views/TVView.tsx
│   │   └── audio/           Moved from client/src/hooks/useAudioEngine.ts etc.
│   ├── vite.config.ts       outDir: ../server/public
│   ├── tsconfig.json        paths: { "@shared/*": ["../shared/*"] }
│   └── package.json         deps: react, tone, tailwind (no queue/search UI)
├── remote/                  NEW — phone/browser Remote frontend
│   ├── src/
│   │   ├── main.tsx
│   │   ├── RemoteView.tsx   Moved from client/src/views/RemoteView.tsx
│   │   └── components/      SearchBar, SearchResults, QueueSidebar, LibraryTab
│   ├── vite.config.ts       outDir: ../state-service/public
│   ├── tsconfig.json        paths: { "@shared/*": ["../shared/*"] }
│   └── package.json         deps: react, tailwind (no Tone, no YT iframe)
├── state-service/           NEW — deploys to OKE, serves remote/ bundle
│   ├── src/
│   │   ├── index.ts         Express + ws server + static SPA
│   │   ├── ws.ts            Extended from server/src/ws.ts
│   │   └── routes/search.ts Moved as-is
│   ├── Dockerfile
│   └── package.json
├── server/                  STAYS — Mac app, serves tv/ bundle
│   ├── src/
│   │   ├── index.ts         Keep Express + static SPA
│   │   ├── wsClient.ts      NEW — outbound WS to state service
│   │   ├── library.ts       NEW — snapshot + publisher
│   │   └── routes/
│   │       ├── audio.ts     Unchanged
│   │       └── cache.ts     Slight tweak (see below)
│   └── package.json
├── client/                  DELETED at end, once tv/ + remote/ both work
└── k8s/                     Updated — no PVC, smaller image
```

**Sharing strategy:** no npm workspaces, no monorepo tool. Both `tv/` and `remote/` reference `shared/` via a TS path alias `@shared/*`. Vite picks it up through `vite-tsconfig-paths` or an explicit `resolve.alias` entry. If sharing grows beyond ~5 files it's worth promoting to npm workspaces; until then, relative path + alias is enough.

**Build wiring:**
- `tv/` builds into `server/public/` (replaces today's `client → public`). Mac Express serves it.
- `remote/` builds into `state-service/public/`. State service Express serves it.
- Root-level npm scripts coordinate: `npm run dev:tv` (tv + server), `npm run dev:remote` (remote + state-service), `npm run build` (both).

## State Service ([state-service/](state-service/))

**1. Move files.**
- [server/src/ws.ts](server/src/ws.ts) → `state-service/src/ws.ts`. Extend with library-snapshot logic (see WS Protocol).
- [server/src/routes/search.ts](server/src/routes/search.ts) → `state-service/src/routes/search.ts`. Unchanged.
- `state-service/src/index.ts` = new, wires search + WS + `/health` + static SPA serving (so phones hitting `karaoke.beta.bevsoft.com` get the Remote view).

**2. Distinguish Mac from Remotes on the WS.** The Mac needs to be identifiable so the service knows where to relay `requestDownload` and which socket's `libraryUpdate` to trust. Simplest: first message after connect is `{ type: 'hello', role: 'mac' | 'remote' }`. Default to `remote` if unspecified.

**3. `/health`** drops the yt-dlp probe ([server/src/index.ts:27-31](server/src/index.ts#L27-L31)). Keep `YOUTUBE_API_KEY` check.

**4. Dockerfile.** Strip `ffmpeg` and `pip install yt-dlp` from the current [Dockerfile](Dockerfile). Much slimmer image.

## Mac App ([server/](server/))

**1. Remove the embedded WS server.** Delete the `setupWebSocket(server)` call in [server/src/index.ts:52](server/src/index.ts#L52). The Mac is no longer a WS server; it's a WS client.

**2. Add `server/src/wsClient.ts`.** Opens a WebSocket to the state service (`STATE_SERVICE_URL`, default `wss://karaoke.beta.bevsoft.com`). On connect, sends `{ type: 'hello', role: 'mac' }`, then the current library snapshot. Receives `state` broadcasts and uses them to trigger downloads for queued songs that aren't cached. Reconnects on close (same 2s retry pattern as [useKaraokeSync.ts:53](client/src/hooks/useKaraokeSync.ts#L53)).

**3. Add `server/src/library.ts`.** Small module that reads current SQLite rows as `LibrarySong[]` (videoId, title, channel, thumbnail, status). Exposes `getSnapshot()` and `publish()` — the latter called after any download completes or song is deleted, pushing `libraryUpdate` via the WS client. Debounce publish by ~500ms so a burst of completed downloads coalesces into one broadcast. Sizes are tiny (few KB even for hundreds of songs), so no delta protocol needed.

**4. Remove `/api/search` from the Mac.** Delete the `app.use('/api/search', ...)` line and the search route import. Search lives on the state service now.

**5. [server/src/routes/cache.ts](server/src/routes/cache.ts).** Keep as-is, but on successful download completion and on delete, call `library.publish()`. Listen for a new internal "download-requested" trigger from the wsClient (when a Remote sends `requestDownload` or when the queue introduces a new song).

**6. Bind Express to 127.0.0.1.** `app.listen(PORT, '127.0.0.1', ...)` ([server/src/index.ts:54](server/src/index.ts#L54)). Enforces "no inbound network" at the socket level — phones can't reach the Mac even by IP.

**7. CORS.** No longer needed for phones. Can keep a permissive `cors()` for dev, or drop it entirely since only the Mac's own browser hits it (same origin).

## Frontends

### `shared/`

Contains only what both apps need:

- `types.ts` — `VideoResult`, `LibrarySong`, and the full set of `WSMessage` types (client→server and server→client). This replaces the type duplication that would otherwise show up in both `tv/` and `remote/`, and ideally is also consumed by `state-service/` via its own tsconfig alias so the wire format has a single source of truth. The Mac's `server/` can pull the same types through another alias — keeps the four moving parts (remote ↔ state, mac ↔ state) honest.
- `hooks/useKaraokeSync.ts` — lifted from [client/src/hooks/useKaraokeSync.ts](client/src/hooks/useKaraokeSync.ts). One change: target URL is a parameter or env-resolved, not hardcoded to `window.location.hostname`. The Remote passes `window.location`; the TV passes `import.meta.env.VITE_STATE_SERVICE_WS_URL` (default `wss://karaoke.beta.bevsoft.com`).
- `hooks/useLibrary.ts` — new. Thin wrapper over the shared WS connection exposing `{ library: LibrarySong[], requestDownload(video) }`.

### `tv/`

What moves in from [client/](client/):
- [TVView.tsx](client/src/views/TVView.tsx)
- [useAudioEngine.ts](client/src/hooks/useAudioEngine.ts) and anything it pulls in (Tone.js setup)
- Tailwind bits it uses

What stays *out*: `SearchBar`, `SearchResults`, `QueueSidebar`, `LibraryTab`, `useCache` in its remote-facing role.

TV keeps calling its own Mac Express for audio (`/api/cache/:id/audio`, `/api/audio/stream`) — same-origin since Express serves the bundle. No env var needed for media URLs.

### `remote/`

What moves in from [client/](client/):
- [RemoteView.tsx](client/src/views/RemoteView.tsx)
- [SearchBar.tsx](client/src/components/SearchBar.tsx), [SearchResults.tsx](client/src/components/SearchResults.tsx), [QueueSidebar.tsx](client/src/components/QueueSidebar.tsx), [LibraryTab.tsx](client/src/components/LibraryTab.tsx)

What changes:
- `useCache` is **gone** from the Remote. `SearchResults.tsx` and `LibraryTab.tsx` rebind to `useLibrary` — badges and library list come from the WS broadcast, download triggers use `requestDownload`.
- Search still calls `GET /api/search` same-origin (state service hosts it).

No Tone.js, no YouTube iframe — both drop out of the bundle.

### Deletion

Delete [client/](client/) once both `tv/` and `remote/` build and smoke-test cleanly.

## WebSocket Protocol

Existing types in [server/src/ws.ts:16-23](server/src/ws.ts#L16-L23) (`addToQueue`, `removeFromQueue`, `reorder`, `skip`, `playbackCommand`, `setPitch`, `getState`) carry over verbatim. Add:

```ts
interface LibrarySong {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  status: 'downloading' | 'cached';
}
```

**Client → state service:**
- `{ type: 'hello', role: 'mac' | 'remote' }` — sent once on connect.
- `{ type: 'libraryUpdate', library: LibrarySong[] }` — Mac only. Full snapshot, debounced on Mac side.
- `{ type: 'requestDownload', video: VideoResult }` — Remote → state service → Mac.

**State service → clients:**
- `{ type: 'library', library: LibrarySong[] }` — broadcast to all on any change, and on each client's connect.

State service stores the latest library snapshot in memory (one per connected Mac; in practice one Mac). If the Mac disconnects, the snapshot persists until it reconnects and pushes a fresh one.

Queue add/delete/reorder/skip already exist — no changes; they satisfy "Remote can add and delete" directly.

## Data Flow Walkthroughs

**Remote adds a YouTube search result:**
1. Remote GETs `/api/search?q=...` on state service → JSON results.
2. Remote sends `addToQueue` via WS.
3. State service appends to queue, broadcasts `state`.
4. Mac's wsClient receives `state`, sees a new videoId in the queue that isn't in its library, triggers `POST /api/cache/:videoId` locally.
5. Cache download completes → `library.publish()` → `libraryUpdate` to state service → broadcast as `library` to all Remotes + Mac.
6. Mac's TV view sees the cached song and plays it when its turn comes.

**Remote queues from the Downloaded tab:**
1. Remote picks a song from its `useLibrary` list.
2. Sends `addToQueue` as usual — no download needed, it's already cached.
3. State broadcast → Mac TV plays.

**Remote pre-warms a download without queuing:**
1. Remote sends `requestDownload` for a search result.
2. State service relays to the Mac WS.
3. Mac triggers local cache download.
4. On completion, `libraryUpdate` → broadcast → Remote now shows it in the Downloaded tab.

**Remote removes a song from the queue:**
1. Remote sends `removeFromQueue`, index N.
2. State service mutates queue, rebroadcasts `state`.
3. All clients including Mac TV see the new queue.

## Kubernetes ([k8s/](k8s/))

**1. [k8s/statefulset.yaml](k8s/statefulset.yaml) becomes a Deployment.** No PVC. State is in-memory (matches current behaviour — pod restart loses queue). Drop `volumeClaimTemplates`, `cache` volumeMount, rename kind, drop `serviceName`.

**2. Resources.** 256Mi→128Mi requests, 512Mi→256Mi limits.

**3. Image.** New tag `bevdev1/karaoke-state:0.1`, built from `state-service/Dockerfile`.

**4. Ingress/Service.** Unchanged. Still `karaoke.beta.bevsoft.com` → service → pod:80.

## Critical Files

- New: `shared/types.ts`, `shared/hooks/useKaraokeSync.ts` (lifted), `shared/hooks/useLibrary.ts`
- New: `tv/{src/main.tsx, src/TVView.tsx, src/audio/..., vite.config.ts, tsconfig.json, package.json}`
- New: `remote/{src/main.tsx, src/RemoteView.tsx, src/components/..., vite.config.ts, tsconfig.json, package.json}`
- New: `state-service/src/{index.ts,ws.ts,routes/search.ts}`, `state-service/Dockerfile`, `state-service/package.json`
- New: [server/src/wsClient.ts](server/src/wsClient.ts), [server/src/library.ts](server/src/library.ts)
- Modified: [server/src/index.ts](server/src/index.ts) — drop WS server, drop search route, bind 127.0.0.1, start wsClient, serve `tv/` bundle from `server/public/`
- Modified: [server/src/routes/cache.ts](server/src/routes/cache.ts) — call `library.publish()` on complete/delete
- Modified: [k8s/statefulset.yaml](k8s/statefulset.yaml) → Deployment, no PVC
- Modified: [Dockerfile](Dockerfile) — fork into `state-service/Dockerfile` (slim, builds `remote/`) and keep a thinner Mac Dockerfile (builds `tv/`) if user wants containerised Mac app
- Deleted at end: [client/](client/)

## Verification

1. **State service locally:** `cd state-service && npm run dev`. Two browser tabs on `http://localhost:3002`. `/api/search?q=test` returns results. Queue in one tab, confirm state broadcast in the other. No audio expected.

2. **Mac app locally against local state service:** `STATE_SERVICE_URL=ws://localhost:3002 npm run dev` in `server/`. Confirm on Mac startup: wsClient connects, sends `hello` + initial library. Queue a song via the Remote tab → Mac logs download start → `libraryUpdate` arrives → Remote's Downloaded tab updates.

3. **End-to-end on the Mac with OKE state service:** deploy state service, point Mac at `wss://karaoke.beta.bevsoft.com`. Open TV view at `http://localhost:3002/tv`. Queue a song from phone on `https://karaoke.beta.bevsoft.com`. Confirm audio+video play, pitch/skip work, queue updates propagate to both.

4. **Security check:** from another device on the same LAN, try `curl http://<mac-ip>:3002/api/audio/stream` — should fail to connect (Express bound to 127.0.0.1).

5. **Resilience:** kill the Mac app mid-song. Queue stays intact on OKE. Restart the Mac app → library re-published → phones re-sync. Kill the state-service pod — Remote and Mac both reconnect via 2s retry; in-flight queue is lost (acceptable).

## Out of Scope

- Auth on the state service. `karaoke.beta.bevsoft.com` is currently open; shared secret is a follow-up.
- Persisting the queue across state-service restarts. Keep in-memory.
- Library deltas. Full snapshot with debounce is fine at expected sizes.
- Auto-launch of the Mac app on login. Manual `npm run start` is the documented recipe.
- Multiple concurrent Macs. Last writer wins on the library snapshot. Acceptable.
