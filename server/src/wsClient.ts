import WebSocket from 'ws';
import { getSnapshot, LibrarySong } from './library';

interface QueueItem {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

const STATE_SERVICE_URL = process.env.STATE_SERVICE_URL || 'wss://karaoke.bevsoft.com';
const LOCAL_PORT = process.env.PORT || 3002;

let ws: WebSocket | null = null;
const pendingDownloads = new Set<string>();

function send(msg: object) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function sendLibraryUpdate(library: LibrarySong[]) {
  send({ type: 'libraryUpdate', library });
}

async function triggerCacheDownload(video: QueueItem): Promise<void> {
  if (pendingDownloads.has(video.videoId)) return;
  const snapshot = getSnapshot();
  if (snapshot.some(s => s.videoId === video.videoId)) return;

  pendingDownloads.add(video.videoId);
  try {
    const res = await fetch(`http://127.0.0.1:${LOCAL_PORT}/api/cache/${video.videoId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: video.title, channel: video.channel, thumbnailUrl: video.thumbnail }),
    });
    if (!res.ok) {
      console.error(`[wsClient] Cache POST failed for ${video.videoId}: ${res.status}`);
    }
  } catch (err) {
    console.error(`[wsClient] Download trigger failed for ${video.videoId}:`, err);
  } finally {
    pendingDownloads.delete(video.videoId);
  }
}

function handleMessage(raw: string) {
  let msg: { type: string; [key: string]: unknown };
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }

  switch (msg.type) {
    case 'state': {
      const queue = (msg.queue as QueueItem[]) ?? [];
      const snapshot = getSnapshot();
      const cachedIds = new Set(snapshot.map(s => s.videoId));
      console.log(`[wsClient] state received: ${queue.length} queued, ${snapshot.length} cached`);
      for (const video of queue) {
        if (!cachedIds.has(video.videoId)) {
          console.log(`[wsClient] triggering download for ${video.videoId}`);
          void triggerCacheDownload(video);
        }
      }
      break;
    }

    case 'requestDownload': {
      const video = msg.video as QueueItem;
      if (video?.videoId) {
        void triggerCacheDownload(video);
      }
      break;
    }
  }
}

function connect() {
  console.log(`[wsClient] Connecting to state service: ${STATE_SERVICE_URL}`);
  ws = new WebSocket(STATE_SERVICE_URL);

  ws.on('open', () => {
    console.log('[wsClient] Connected to state service');
    send({ type: 'hello', role: 'mac' });
    const snapshot = getSnapshot();
    if (snapshot.length > 0) {
      send({ type: 'libraryUpdate', library: snapshot });
    }
  });

  ws.on('message', (raw) => {
    handleMessage(raw.toString());
  });

  ws.on('close', () => {
    console.log('[wsClient] Disconnected from state service, reconnecting in 2s...');
    ws = null;
    setTimeout(connect, 2000);
  });

  ws.on('error', (err) => {
    console.error('[wsClient] WebSocket error:', err.message);
  });
}

export function start() {
  connect();
}
