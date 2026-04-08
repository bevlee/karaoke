import { useEffect, useRef, useState, useCallback } from 'react';
import type { VideoResult } from '../types';
import PitchControl from './PitchControl';
import type { AudioEngine, PreloadedAudio } from '../hooks/useAudioEngine';

interface Props {
  video: VideoResult;
  nextVideo: VideoResult | null;
  audioEngine: AudioEngine;
  onSongEnded: () => void;
  onSkip: () => void;
  hasNext: boolean;
}

declare global {
  interface Window {
    onYouTubeIframeAPIReady: () => void;
    YT: typeof YT;
  }
}

let ytApiLoaded = false;

function loadYouTubeAPI(): Promise<void> {
  if (ytApiLoaded && window.YT?.Player) {
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = () => {
      ytApiLoaded = true;
      resolve();
    };
    if (window.YT?.Player) {
      ytApiLoaded = true;
      resolve();
    }
  });
}

export default function Player({ video, nextVideo, audioEngine, onSongEnded, onSkip, hasNext }: Props) {
  const iframeContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YT.Player | null>(null);
  const [pitch, setPitch] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(true);
  const preloadedRef = useRef<{ videoId: string; audio: PreloadedAudio } | null>(null);

  const handlePitchChange = useCallback((semitones: number) => {
    setPitch(semitones);
    audioEngine.setPitch(semitones);
  }, [audioEngine]);

  // Preload next song in queue
  useEffect(() => {
    if (!nextVideo || preloadedRef.current?.videoId === nextVideo.videoId) return;

    let cancelled = false;
    audioEngine.preload(nextVideo.videoId).then(preloaded => {
      if (!cancelled) {
        // Dispose old preloaded if different
        if (preloadedRef.current && preloadedRef.current.videoId !== nextVideo.videoId) {
          preloadedRef.current.audio.player.dispose();
          preloadedRef.current.audio.pitchShift.dispose();
        }
        preloadedRef.current = { videoId: nextVideo.videoId, audio: preloaded };
      } else {
        preloaded.player.dispose();
        preloaded.pitchShift.dispose();
      }
    }).catch(() => {
      // Preload failure is non-critical, will load normally when it plays
    });

    return () => { cancelled = true; };
  }, [nextVideo?.videoId, audioEngine]);

  // Wire up song ended callback
  useEffect(() => {
    audioEngine.onEnded(onSongEnded);
  }, [audioEngine, onSongEnded]);

  // Load current song
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setIsLoadingAudio(true);
      setAudioError(null);

      try {
        // Use preloaded audio if available for this video
        if (preloadedRef.current?.videoId === video.videoId) {
          audioEngine.activatePreloaded(preloadedRef.current.audio);
          preloadedRef.current = null;
        } else {
          await audioEngine.load(video.videoId);
        }
        if (!cancelled) setIsLoadingAudio(false);
      } catch (err: any) {
        if (!cancelled) {
          setAudioError(err.message || 'Failed to load audio');
          setIsLoadingAudio(false);
        }
        return;
      }

      await loadYouTubeAPI();
      if (cancelled || !iframeContainerRef.current) return;

      // Destroy previous YT player if it exists
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }

      ytPlayerRef.current = new window.YT.Player(iframeContainerRef.current, {
        videoId: video.videoId,
        playerVars: {
          autoplay: 1,
          controls: 1,
          mute: 1,
          rel: 0,
          modestbranding: 1,
        },
        events: {
          onReady: (event: YT.PlayerEvent) => {
            event.target.playVideo();
          },
          onStateChange: (event: YT.OnStateChangeEvent) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              audioEngine.play();
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              audioEngine.pause();
            } else if (event.data === window.YT.PlayerState.ENDED) {
              audioEngine.pause();
              onSongEnded();
            }
          },
        },
      });
    }

    init();

    return () => {
      cancelled = true;
      audioEngine.stop();
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }
    };
  }, [video.videoId]);

  return (
    <div className="flex-1 flex flex-col items-center gap-6 p-6 overflow-y-auto">
      <h2 className="text-3xl font-bold text-white text-center max-w-4xl">
        {video.title}
      </h2>
      <p className="text-gray-400 text-xl -mt-4">{video.channel}</p>

      <div className="w-full max-w-4xl aspect-video bg-gray-900 rounded-2xl overflow-hidden">
        <div ref={iframeContainerRef} className="w-full h-full" />
      </div>

      {isLoadingAudio && (
        <p className="text-yellow-400 text-lg">Loading audio...</p>
      )}
      {audioError && (
        <p className="text-red-400 text-lg">Audio error: {audioError}</p>
      )}

      <div className="flex items-center gap-4">
        <PitchControl pitch={pitch} onChange={handlePitchChange} />
        {hasNext && (
          <button
            onClick={onSkip}
            className="bg-gray-700 hover:bg-gray-600 text-white text-lg px-6 py-3 rounded-xl font-semibold transition-colors"
          >
            Skip →
          </button>
        )}
      </div>
    </div>
  );
}
