import { useRef, useCallback, useEffect } from 'react';
import * as Tone from 'tone';

export interface AudioEngine {
  load: (videoId: string) => Promise<void>;
  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  setPitch: (semitones: number) => void;
}

export function useAudioEngine(): AudioEngine {
  const playerRef = useRef<Tone.Player | null>(null);
  const pitchShiftRef = useRef<Tone.PitchShift | null>(null);
  const currentPitchRef = useRef(0);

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

  const load = useCallback(async (videoId: string) => {
    cleanup();

    const res = await fetch(`/api/audio?videoId=${videoId}`);
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to fetch audio URL');
    }
    const { url } = await res.json();

    await Tone.start();

    const pitchShift = new Tone.PitchShift(currentPitchRef.current).toDestination();
    const player = new Tone.Player(url).connect(pitchShift);

    await Tone.loaded();

    pitchShiftRef.current = pitchShift;
    playerRef.current = player;
  }, [cleanup]);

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

  return { load, play, pause, stop, setPitch };
}
