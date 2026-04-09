import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';

export interface KaraokeState {
  queue: QueueItem[];
  currentIndex: number;
}

export interface QueueItem {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

type WSMessage =
  | { type: 'addToQueue'; video: QueueItem }
  | { type: 'removeFromQueue'; index: number }
  | { type: 'reorder'; fromIndex: number; toIndex: number }
  | { type: 'skip' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'setPitch'; semitones: number }
  | { type: 'getState' };

const state: KaraokeState = {
  queue: [],
  currentIndex: -1,
};

let currentPitch = 0;

const clients = new Set<WebSocket>();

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

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    clients.add(ws);

    // Send current state to new client
    ws.send(JSON.stringify({ type: 'state', ...state, pitch: currentPitch }));

    ws.on('message', (raw) => {
      let msg: WSMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      switch (msg.type) {
        case 'addToQueue':
          state.queue.push(msg.video);
          if (state.currentIndex === -1) {
            state.currentIndex = 0;
          }
          broadcastState();
          break;

        case 'removeFromQueue':
          if (msg.index >= 0 && msg.index < state.queue.length) {
            state.queue.splice(msg.index, 1);
            if (msg.index < state.currentIndex) {
              state.currentIndex--;
            }
            if (state.queue.length === 0) {
              state.currentIndex = -1;
            }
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
          if (state.currentIndex < state.queue.length - 1) {
            state.currentIndex++;
          }
          broadcastState();
          // Also tell TV to advance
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
    });
  });

  return wss;
}
