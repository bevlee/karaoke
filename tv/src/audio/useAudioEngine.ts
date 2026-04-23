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

    const ctx = Tone.getContext().rawContext as AudioContext;

    const pitchShift = new Tone.PitchShift({
      pitch: currentPitchRef.current,
      windowSize: 0.1,
      delayTime: 0,
      feedback: 0,
    }).toDestination();

    const gain = ctx.createGain();
    gain.connect(pitchShift.input as unknown as AudioNode);

    audio.src = audioUrl;

    const source = ctx.createMediaElementSource(audio);
    source.connect(gain);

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
    } catch {}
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
