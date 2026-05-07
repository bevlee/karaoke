import { useRef, useCallback, useEffect, useMemo } from 'react';
import { SoundTouchNode } from '@soundtouchjs/audio-worklet';

const PROCESSOR_URL = '/soundtouch-processor.js';

// One AudioContext per page. Created lazily on first user gesture (TVView click-to-start).
let sharedCtx: AudioContext | null = null;
let workletRegistered = false;

async function getContext(): Promise<AudioContext> {
  if (!sharedCtx) {
    sharedCtx = new AudioContext();
  }
  if (sharedCtx.state === 'suspended') {
    await sharedCtx.resume();
  }
  if (!workletRegistered) {
    await SoundTouchNode.register(sharedCtx, PROCESSOR_URL);
    workletRegistered = true;
  }
  return sharedCtx;
}

// Call from a user-gesture handler (click/tap) to satisfy the browser's
// autoplay policy. Must run synchronously inside the gesture's call stack,
// so we create the AudioContext here rather than waiting for first preload.
export async function unlockAudio(): Promise<void> {
  await getContext();
}

export interface PreloadedAudio {
  audioBuffer: AudioBuffer;
}

interface ActivePlayback {
  source: AudioBufferSourceNode;
  stNode: SoundTouchNode;
  startedAtCtxTime: number; // ctx.currentTime when source.start() was called
  startOffset: number;       // offset (s) within the buffer at which we started
}

export interface AudioEngine {
  load: (videoId: string) => Promise<void>;
  preload: (videoId: string) => Promise<PreloadedAudio>;
  activatePreloaded: (preloaded: PreloadedAudio) => void;
  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  setPitch: (semitones: number) => void;
  onEnded: (cb: () => void) => void;
}

export function useAudioEngine(): AudioEngine {
  const bufferRef = useRef<AudioBuffer | null>(null);
  const playbackRef = useRef<ActivePlayback | null>(null);
  const pausedOffsetRef = useRef(0);
  const currentPitchRef = useRef(0);
  const onEndedRef = useRef<(() => void) | null>(null);
  const shouldAutoPlayRef = useRef(false);

  const tearDownPlayback = useCallback(() => {
    const pb = playbackRef.current;
    if (!pb) return;
    try {
      pb.source.onended = null;
      pb.source.stop();
    } catch {}
    try { pb.source.disconnect(); } catch {}
    try { pb.stNode.disconnect(); } catch {}
    playbackRef.current = null;
  }, []);

  const cleanup = useCallback(() => {
    tearDownPlayback();
    bufferRef.current = null;
    pausedOffsetRef.current = 0;
  }, [tearDownPlayback]);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const preload = useCallback(async (videoId: string): Promise<PreloadedAudio> => {
    const audioUrl = `/api/audio/stream?videoId=${videoId}`;
    const ctx = await getContext();

    console.log('[audio] fetching', audioUrl);
    const response = await fetch(audioUrl);
    if (!response.ok) throw new Error(`Failed to fetch audio: ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    console.log('[audio] decoding', arrayBuffer.byteLength, 'bytes');
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    console.log('[audio] preload complete, duration:', audioBuffer.duration);
    return { audioBuffer };
  }, []);

  const startFromOffset = useCallback(async (offset: number) => {
    const buffer = bufferRef.current;
    if (!buffer) return;
    const ctx = await getContext();

    tearDownPlayback();

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const stNode = new SoundTouchNode(ctx);
    stNode.pitchSemitones.value = currentPitchRef.current;

    source.connect(stNode);
    stNode.connect(ctx.destination);

    source.onended = () => {
      // 'ended' fires both on natural completion and on stop(). We only want
      // to forward natural completion — pause/stop clear playbackRef before
      // calling source.stop, so this guard distinguishes them.
      if (playbackRef.current?.source === source) {
        playbackRef.current = null;
        pausedOffsetRef.current = 0;
        onEndedRef.current?.();
      }
    };

    source.start(0, offset);
    playbackRef.current = {
      source,
      stNode,
      startedAtCtxTime: ctx.currentTime,
      startOffset: offset,
    };
  }, [tearDownPlayback]);

  const activatePreloaded = useCallback((preloaded: PreloadedAudio) => {
    cleanup();
    bufferRef.current = preloaded.audioBuffer;

    if (shouldAutoPlayRef.current) {
      shouldAutoPlayRef.current = false;
      console.log('[audio] activatePreloaded - auto-playing pending audio');
      startFromOffset(0).catch(err => console.error('[audio] auto-play failed:', err));
    }
  }, [cleanup, startFromOffset]);

  const load = useCallback(async (videoId: string) => {
    console.log('[audio] load() starting for', videoId);
    const preloaded = await preload(videoId);
    console.log('[audio] preload() done, activating');
    activatePreloaded(preloaded);
    console.log('[audio] activated');
  }, [preload, activatePreloaded]);

  const play = useCallback(async () => {
    if (!bufferRef.current) {
      console.log('[audio] play() called but no buffer - queuing auto-play');
      shouldAutoPlayRef.current = true;
      return;
    }
    if (playbackRef.current) return; // already playing
    await startFromOffset(pausedOffsetRef.current);
  }, [startFromOffset]);

  const pause = useCallback(() => {
    const pb = playbackRef.current;
    if (!pb || !sharedCtx) return;
    const elapsed = sharedCtx.currentTime - pb.startedAtCtxTime;
    pausedOffsetRef.current = pb.startOffset + elapsed;
    tearDownPlayback();
  }, [tearDownPlayback]);

  const stop = useCallback(() => {
    tearDownPlayback();
    pausedOffsetRef.current = 0;
  }, [tearDownPlayback]);

  const setPitch = useCallback((semitones: number) => {
    currentPitchRef.current = semitones;
    if (playbackRef.current) {
      playbackRef.current.stNode.pitchSemitones.value = semitones;
    }
  }, []);

  const onEnded = useCallback((cb: () => void) => {
    onEndedRef.current = cb;
  }, []);

  return useMemo(() => ({ load, preload, activatePreloaded, play, pause, stop, setPitch, onEnded }),
    [load, preload, activatePreloaded, play, pause, stop, setPitch, onEnded]);
}
