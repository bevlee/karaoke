import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';

interface QueueItem {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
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
  | { type: 'reorder'; fromIndex: number; toIndex: number }
  | { type: 'skip' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'setPitch'; semitones: number }
  | { type: 'getState' }
  | { type: 'libraryUpdate'; library: LibrarySong[] }
  | { type: 'requestDownload'; video: QueueItem };

const state = {
  queue: [] as QueueItem[],
  currentIndex: -1,
};

let currentPitch = 0;
let librarySnapshot: LibrarySong[] = [];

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
          }
          break;

        case 'requestDownload':
          if (macSocket?.readyState === WebSocket.OPEN) {
            macSocket.send(JSON.stringify(msg));
          }
          break;

        case 'addToQueue':
          state.queue.push(msg.video);
          if (state.currentIndex === -1) state.currentIndex = 0;
          broadcastState();
          break;

        case 'removeFromQueue':
          if (msg.index >= 0 && msg.index < state.queue.length) {
            state.queue.splice(msg.index, 1);
            if (msg.index < state.currentIndex) state.currentIndex--;
            if (state.queue.length === 0) state.currentIndex = -1;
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
            broadcastState();
          }
          break;
        }

        case 'skip':
          if (state.currentIndex < state.queue.length - 1) state.currentIndex++;
          broadcastState();
          broadcast({ type: 'songEnded' });
          break;

        case 'playbackCommand':
          broadcast({ type: 'playbackCommand', command: msg.command });
          break;

        case 'setPitch':
          currentPitch = msg.semitones;
          broadcast({ type: 'pitchChange', semitones: msg.semitones });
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
