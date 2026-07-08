import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import fs from 'fs';
import path from 'path';

interface QueueItem {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  // Unique per enqueue, so the same video queued twice yields two
  // distinguishable entries (the TV keys playback on this).
  queueId?: number;
}

interface LibrarySong {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  status: 'downloading' | 'cached';
}

type WSMessage =
  | { type: 'hello'; role: 'mac' | 'remote' }
  | { type: 'addToQueue'; video: QueueItem }
  | { type: 'removeFromQueue'; index: number }
  | { type: 'removeFromHistory'; index: number }
  | { type: 'reorder'; fromIndex: number; toIndex: number }
  | { type: 'skip' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'setPitch'; semitones: number }
  | { type: 'getState' }
  | { type: 'libraryUpdate'; library: LibrarySong[] }
  | { type: 'requestDownload'; video: QueueItem };

const HISTORY_LIMIT = 50;
const HISTORY_FILE = process.env.HISTORY_FILE
  ?? path.join(__dirname, '..', 'data', 'history.json');

function loadHistory(): QueueItem[] {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return [];
    const raw = fs.readFileSync(HISTORY_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is QueueItem =>
        e && typeof e.videoId === 'string' && typeof e.title === 'string',
    );
  } catch (err) {
    console.error('[ws] failed to load history:', err);
    return [];
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSaveHistory() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(state.history, null, 2));
    } catch (err) {
      console.error('[ws] failed to save history:', err);
    }
  }, 500);
}

const state = {
  queue: [] as QueueItem[],
  currentIndex: -1,
  history: loadHistory(), // most-recent first
};

let currentPitch = 0;
let librarySnapshot: LibrarySong[] = [];
let nextQueueId = 1;

const clients = new Set<WebSocket>();
let macSocket: WebSocket | null = null;

function broadcast(msg: object) {
  const data = JSON.stringify(msg);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

function broadcastState() {
  broadcast({ type: 'state', ...state, pitch: currentPitch });
}

function broadcastLibrary() {
  broadcast({ type: 'library', library: librarySnapshot });
}

// When the queue empties, pick a random cached song from the library so playback
// keeps going. Returns true if a song was added.
function autoFillFromCache(): boolean {
  if (state.queue.length > 0) return false;
  const cached = librarySnapshot.filter(s => s.status === 'cached');
  if (cached.length === 0) return false;
  const pick = cached[Math.floor(Math.random() * cached.length)];
  state.queue.push({
    videoId: pick.videoId,
    title: pick.title,
    channel: pick.channel,
    thumbnail: pick.thumbnail,
    queueId: nextQueueId++,
  });
  state.currentIndex = 0;
  return true;
}

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    let role: 'mac' | 'remote' = 'remote';
    clients.add(ws);

    ws.send(JSON.stringify({ type: 'state', ...state, pitch: currentPitch }));
    ws.send(JSON.stringify({ type: 'library', library: librarySnapshot }));

    ws.on('message', (raw) => {
      let msg: WSMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      switch (msg.type) {
        case 'hello':
          role = msg.role;
          if (role === 'mac') macSocket = ws;
          break;

        case 'libraryUpdate':
          if (role === 'mac') {
            librarySnapshot = msg.library;
            broadcastLibrary();
            // A library update may bring the first cached song into existence
            // while the queue is empty — auto-fill so playback can start.
            if (autoFillFromCache()) {
              broadcastState();
            }
          }
          break;

        case 'requestDownload':
          if (macSocket?.readyState === WebSocket.OPEN) {
            macSocket.send(JSON.stringify(msg));
          }
          break;

        case 'addToQueue':
          state.queue.push({ ...msg.video, queueId: nextQueueId++ });
          if (state.currentIndex === -1) state.currentIndex = 0;
          broadcastState();
          break;

        case 'removeFromQueue':
          if (msg.index >= 0 && msg.index < state.queue.length) {
            state.queue.splice(msg.index, 1);
            if (msg.index < state.currentIndex) state.currentIndex--;
            if (state.queue.length === 0) {
              state.currentIndex = -1;
              autoFillFromCache();
            } else if (state.currentIndex >= state.queue.length) {
              // Removed the currently playing last item — fall back to the
              // new last item instead of pointing past the end of the queue.
              state.currentIndex = state.queue.length - 1;
            }
            broadcastState();
          }
          break;

        case 'removeFromHistory':
          if (msg.index >= 0 && msg.index < state.history.length) {
            state.history.splice(msg.index, 1);
            scheduleSaveHistory();
            broadcastState();
          }
          break;

        case 'reorder': {
          const { fromIndex, toIndex } = msg;
          if (
            fromIndex >= 0 && fromIndex < state.queue.length &&
            toIndex >= 0 && toIndex < state.queue.length
          ) {
            const [moved] = state.queue.splice(fromIndex, 1);
            state.queue.splice(toIndex, 0, moved);
            // Keep currentIndex pointing at the same song after the move.
            if (fromIndex === state.currentIndex) {
              state.currentIndex = toIndex;
            } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
              state.currentIndex--;
            } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
              state.currentIndex++;
            }
            broadcastState();
          }
          break;
        }

        case 'skip':
          if (state.currentIndex >= 0 && state.currentIndex < state.queue.length) {
            const [played] = state.queue.splice(state.currentIndex, 1);
            state.history.unshift(played);
            if (state.history.length > HISTORY_LIMIT) {
              state.history.length = HISTORY_LIMIT;
            }
            scheduleSaveHistory();
            if (state.queue.length === 0) {
              state.currentIndex = -1;
              autoFillFromCache();
            } else if (state.currentIndex >= state.queue.length) {
              state.currentIndex = state.queue.length - 1;
            }
            // else: currentIndex stays the same and now points at the next song
          }
          broadcastState();
          broadcast({ type: 'songEnded' });
          break;

        case 'playbackCommand':
          broadcast({ type: 'playbackCommand', command: msg.command });
          break;

        case 'setPitch':
          currentPitch = msg.semitones;
          broadcast({ type: 'pitchChange', semitones: msg.semitones });
          broadcastState();
          break;

        case 'getState':
          ws.send(JSON.stringify({ type: 'state', ...state, pitch: currentPitch }));
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (ws === macSocket) macSocket = null;
    });
  });

  return wss;
}
