import { useRef, useCallback, useEffect } from 'react';
import * as Tone from 'tone';

export interface PreloadedAudio {
  player: Tone.Player;
  pitchShift: Tone.PitchShift;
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
  const playerRef = useRef<Tone.Player | null>(null);
  const pitchShiftRef = useRef<Tone.PitchShift | null>(null);
  const currentPitchRef = useRef(0);
  const onEndedRef = useRef<(() => void) | null>(null);

  const cleanup = useCallback(() => {
    if (playerRef.current) {
      try { playerRef.current.stop(); } catch {}
      playerRef.current.dispose();
      playerRef.current = null;
    }
    if (pitchShiftRef.current) {
      pitchShiftRef.current.dispose();
      pitchShiftRef.current = null;
    }
  }, []);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const preload = useCallback(async (videoId: string): Promise<PreloadedAudio> => {
    const audioUrl = `/api/audio/stream?videoId=${videoId}`;
    await Tone.start();

    const pitchShift = new Tone.PitchShift({
      pitch: currentPitchRef.current,
      windowSize: 0.1,
      delayTime: 0,
      feedback: 0,
    }).toDestination();
    const player = new Tone.Player(audioUrl).connect(pitchShift);
    await Tone.loaded();

    return { player, pitchShift };
  }, []);

  const activatePreloaded = useCallback((preloaded: PreloadedAudio) => {
    cleanup();
    playerRef.current = preloaded.player;
    pitchShiftRef.current = preloaded.pitchShift;

    // Wire up onended
    preloaded.player.onstop = () => {
      // Only fire onEnded if the player has finished (buffer fully played)
      if (preloaded.player.state === 'stopped' && onEndedRef.current) {
        onEndedRef.current();
      }
    };
  }, [cleanup]);

  const load = useCallback(async (videoId: string) => {
    const preloaded = await preload(videoId);
    activatePreloaded(preloaded);
  }, [preload, activatePreloaded]);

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
      try { playerRef.current.stop(); } catch {}
    }
  }, []);

  const setPitch = useCallback((semitones: number) => {
    currentPitchRef.current = semitones;
    if (pitchShiftRef.current) {
      pitchShiftRef.current.pitch = semitones;
    }
  }, []);

  const onEnded = useCallback((cb: () => void) => {
    onEndedRef.current = cb;
  }, []);

  return { load, preload, activatePreloaded, play, pause, stop, setPitch, onEnded };
}
