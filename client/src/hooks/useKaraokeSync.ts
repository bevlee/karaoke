import { useState, useEffect, useRef, useCallback } from 'react';
import type { VideoResult } from '../types';

export interface KaraokeState {
  queue: VideoResult[];
  currentIndex: number;
  pitch: number;
}

type ServerMessage =
  | { type: 'state'; queue: VideoResult[]; currentIndex: number; pitch: number }
  | { type: 'songEnded' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'pitchChange'; semitones: number };

export interface KaraokeSync {
  state: KaraokeState;
  addToQueue: (video: VideoResult) => void;
  removeFromQueue: (index: number) => void;
  reorder: (fromIndex: number, toIndex: number) => void;
  skip: () => void;
  sendPlaybackCommand: (command: 'play' | 'pause') => void;
  setPitch: (semitones: number) => void;
  onSongEnded: (cb: () => void) => void;
  onPlaybackCommand: (cb: (command: 'play' | 'pause') => void) => void;
  onPitchChange: (cb: (semitones: number) => void) => void;
  connected: boolean;
}

export function useKaraokeSync(): KaraokeSync {
  const [state, setState] = useState<KaraokeState>({
    queue: [],
    currentIndex: -1,
    pitch: 0,
  });
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const songEndedRef = useRef<(() => void) | null>(null);
  const playbackCommandRef = useRef<((cmd: 'play' | 'pause') => void) | null>(null);
  const pitchChangeRef = useRef<((semitones: number) => void) | null>(null);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.hostname}:3002`;

    function connect() {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        // Reconnect after 2s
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
        }
      };
    }

    connect();

    return () => {
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const addToQueue = useCallback((video: VideoResult) => {
    send({ type: 'addToQueue', video });
  }, [send]);

  const removeFromQueue = useCallback((index: number) => {
    send({ type: 'removeFromQueue', index });
  }, [send]);

  const reorder = useCallback((fromIndex: number, toIndex: number) => {
    send({ type: 'reorder', fromIndex, toIndex });
  }, [send]);

  const skip = useCallback(() => {
    send({ type: 'skip' });
  }, [send]);

  const sendPlaybackCommand = useCallback((command: 'play' | 'pause') => {
    send({ type: 'playbackCommand', command });
  }, [send]);

  const setPitch = useCallback((semitones: number) => {
    send({ type: 'setPitch', semitones });
  }, [send]);

  const onSongEnded = useCallback((cb: () => void) => {
    songEndedRef.current = cb;
  }, []);

  const onPlaybackCommand = useCallback((cb: (command: 'play' | 'pause') => void) => {
    playbackCommandRef.current = cb;
  }, []);

  const onPitchChange = useCallback((cb: (semitones: number) => void) => {
    pitchChangeRef.current = cb;
  }, []);

  return {
    state,
    addToQueue,
    removeFromQueue,
    reorder,
    skip,
    sendPlaybackCommand,
    setPitch,
    onSongEnded,
    onPlaybackCommand,
    onPitchChange,
    connected,
  };
}
