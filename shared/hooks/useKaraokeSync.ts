import { useState, useEffect, useRef, useCallback } from 'react';
import type { VideoResult, LibrarySong } from '../types';

export interface KaraokeState {
  queue: VideoResult[];
  currentIndex: number;
  pitch: number;
  history: VideoResult[];
}

type ServerMessage =
  | { type: 'state'; queue: VideoResult[]; currentIndex: number; pitch: number; history: VideoResult[] }
  | { type: 'songEnded' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'pitchChange'; semitones: number }
  | { type: 'library'; library: LibrarySong[] };

export interface KaraokeSync {
  state: KaraokeState;
  library: LibrarySong[];
  addToQueue: (video: VideoResult) => void;
  removeFromQueue: (index: number) => void;
  removeFromHistory: (index: number) => void;
  reorder: (fromIndex: number, toIndex: number) => void;
  skip: () => void;
  sendPlaybackCommand: (command: 'play' | 'pause') => void;
  setPitch: (semitones: number) => void;
  requestDownload: (video: VideoResult) => void;
  onSongEnded: (cb: () => void) => void;
  onPlaybackCommand: (cb: (command: 'play' | 'pause') => void) => void;
  onPitchChange: (cb: (semitones: number) => void) => void;
  connected: boolean;
}

export function useKaraokeSync(wsUrl: string): KaraokeSync {
  const [state, setState] = useState<KaraokeState>({
    queue: [],
    currentIndex: -1,
    pitch: 0,
    history: [],
  });
  const [library, setLibrary] = useState<LibrarySong[]>([]);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const songEndedRef = useRef<(() => void) | null>(null);
  const playbackCommandRef = useRef<((cmd: 'play' | 'pause') => void) | null>(null);
  const pitchChangeRef = useRef<((semitones: number) => void) | null>(null);

  useEffect(() => {
    function connect() {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify({ type: 'hello', role: 'remote' }));
      };
      ws.onclose = () => {
        setConnected(false);
        setTimeout(connect, 2000);
      };

      ws.onmessage = (event) => {
        const msg: ServerMessage = JSON.parse(event.data);
        switch (msg.type) {
          case 'state':
            setState({
              queue: msg.queue,
              currentIndex: msg.currentIndex,
              pitch: msg.pitch,
              history: msg.history ?? [],
            });
            break;
          case 'songEnded':
            songEndedRef.current?.();
            break;
          case 'playbackCommand':
            playbackCommandRef.current?.(msg.command);
            break;
          case 'pitchChange':
            pitchChangeRef.current?.(msg.semitones);
            break;
          case 'library':
            setLibrary(msg.library);
            break;
        }
      };
    }

    connect();
    return () => { wsRef.current?.close(); };
  }, [wsUrl]);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const addToQueue = useCallback((video: VideoResult) => send({ type: 'addToQueue', video }), [send]);
  const removeFromQueue = useCallback((index: number) => send({ type: 'removeFromQueue', index }), [send]);
  const removeFromHistory = useCallback((index: number) => send({ type: 'removeFromHistory', index }), [send]);
  const reorder = useCallback((from: number, to: number) => send({ type: 'reorder', fromIndex: from, toIndex: to }), [send]);
  const skip = useCallback(() => send({ type: 'skip' }), [send]);
  const sendPlaybackCommand = useCallback((command: 'play' | 'pause') => send({ type: 'playbackCommand', command }), [send]);
  const setPitch = useCallback((semitones: number) => send({ type: 'setPitch', semitones }), [send]);
  const requestDownload = useCallback((video: VideoResult) => send({ type: 'requestDownload', video }), [send]);
  const onSongEnded = useCallback((cb: () => void) => { songEndedRef.current = cb; }, []);
  const onPlaybackCommand = useCallback((cb: (cmd: 'play' | 'pause') => void) => { playbackCommandRef.current = cb; }, []);
  const onPitchChange = useCallback((cb: (semitones: number) => void) => { pitchChangeRef.current = cb; }, []);

  return {
    state, library, addToQueue, removeFromQueue, removeFromHistory, reorder, skip,
    sendPlaybackCommand, setPitch, requestDownload,
    onSongEnded, onPlaybackCommand, onPitchChange, connected,
  };
}
