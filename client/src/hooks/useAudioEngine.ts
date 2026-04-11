import { useRef, useCallback, useEffect, useMemo } from 'react';
import * as Tone from 'tone';

export interface PreloadedAudio {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  pitchShift: Tone.PitchShift;
  gain: GainNode;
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const pitchShiftRef = useRef<Tone.PitchShift | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const currentPitchRef = useRef(0);
  const onEndedRef = useRef<(() => void) | null>(null);

  const cleanup = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
      audioRef.current = null;
    }
    sourceRef.current = null;
    if (gainRef.current) {
      try { gainRef.current.disconnect(); } catch {}
      gainRef.current = null;
    }
    if (pitchShiftRef.current) {
      try { pitchShiftRef.current.dispose(); } catch {}
      pitchShiftRef.current = null;
    }
  }, []);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const preload = useCallback(async (videoId: string): Promise<PreloadedAudio> => {
    const audioUrl = `/api/audio/stream?videoId=${videoId}`;
    await Tone.start();

    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';

    // Get the raw AudioContext from Tone
    const ctx = Tone.getContext().rawContext as AudioContext;

    // Create pitch shifter
    const pitchShift = new Tone.PitchShift({
      pitch: currentPitchRef.current,
      windowSize: 0.1,
      delayTime: 0,
      feedback: 0,
    }).toDestination();

    // Use a GainNode as a bridge between raw Web Audio and Tone
    const gain = ctx.createGain();
    gain.connect(pitchShift.input as unknown as AudioNode);

    // Set src after creating nodes to avoid race conditions
    audio.src = audioUrl;

    // Create MediaElementSource — must only be called once per element
    const source = ctx.createMediaElementSource(audio);
    source.connect(gain);

    // Wait for enough data to start playing
    await new Promise<void>((resolve, reject) => {
      const onCanPlay = () => {
        audio.removeEventListener('canplaythrough', onCanPlay);
        audio.removeEventListener('error', onError);
        resolve();
      };
      const onError = () => {
        audio.removeEventListener('canplaythrough', onCanPlay);
        audio.removeEventListener('error', onError);
        reject(new Error('Failed to load audio'));
      };
      // Use canplaythrough instead of canplay for more reliable buffering
      if (audio.readyState >= 3) {
        resolve();
      } else {
        audio.addEventListener('canplaythrough', onCanPlay);
        audio.addEventListener('error', onError);
      }
    });

    return { audio, source, pitchShift, gain };
  }, []);

  const activatePreloaded = useCallback((preloaded: PreloadedAudio) => {
    cleanup();
    audioRef.current = preloaded.audio;
    sourceRef.current = preloaded.source;
    pitchShiftRef.current = preloaded.pitchShift;
    gainRef.current = preloaded.gain;

    preloaded.audio.onended = () => {
      onEndedRef.current?.();
    };
  }, [cleanup]);

  const load = useCallback(async (videoId: string) => {
    const preloaded = await preload(videoId);
    activatePreloaded(preloaded);
  }, [preload, activatePreloaded]);

  const play = useCallback(async () => {
    if (!audioRef.current) return;
    await Tone.start();
    try {
      await audioRef.current.play();
    } catch {
      // Autoplay may be blocked
    }
  }, []);

  const pause = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, []);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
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

  return useMemo(() => ({ load, preload, activatePreloaded, play, pause, stop, setPitch, onEnded }),
    [load, preload, activatePreloaded, play, pause, stop, setPitch, onEnded]);
}
