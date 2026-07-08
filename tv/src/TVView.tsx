import { useEffect, useRef, useState, useCallback } from 'react';
import { useKaraokeSync } from '@shared/hooks/useKaraokeSync';
import { useAudioEngine, unlockAudio } from './audio/useAudioEngine';
import type { PreloadedAudio } from './audio/useAudioEngine';

declare global {
  interface Window {
    onYouTubeIframeAPIReady: () => void;
    YT: typeof YT;
  }
}

let ytApiLoaded = false;

function loadYouTubeAPI(): Promise<void> {
  if (ytApiLoaded && window.YT?.Player) return Promise.resolve();
  return new Promise(resolve => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = () => { ytApiLoaded = true; resolve(); };
    if (window.YT?.Player) { ytApiLoaded = true; resolve(); }
  });
}

function getStateServiceUrl(): string {
  const envUrl = import.meta.env.VITE_STATE_SERVICE_WS_URL;
  if (envUrl) return envUrl;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export default function TVView() {
  const wsUrl = getStateServiceUrl();
  const sync = useKaraokeSync(wsUrl);
  const audioEngine = useAudioEngine();
  const iframeRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YT.Player | null>(null);
  const preloadedRef = useRef<{ videoId: string; audio: PreloadedAudio } | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const currentKeyRef = useRef<string | number | null>(null);
  const lastEndedKeyRef = useRef<string | number | null>(null);

  const { state, skip, onPlaybackCommand, onPitchChange, connected } = sync;
  const { queue, currentIndex, pitch } = state;
  const currentVideo = currentIndex >= 0 ? queue[currentIndex] : null;
  // Key playback on the queue entry, not the videoId: the same video queued
  // twice in a row must restart playback. queueId is assigned by the state
  // service; fall back to videoId for entries from an older server.
  const currentKey = currentVideo ? currentVideo.queueId ?? currentVideo.videoId : null;
  const nextVideo = currentIndex >= 0 && currentIndex < queue.length - 1
    ? queue[currentIndex + 1]
    : null;

  const handleSongEnded = useCallback(() => {
    // The audio buffer's `ended` and the YouTube player's ENDED state both
    // land here, and their durations differ slightly — only send one skip
    // per queue entry or the second skip drops the next song.
    const key = currentKeyRef.current;
    if (key === null || lastEndedKeyRef.current === key) return;
    lastEndedKeyRef.current = key;
    skip();
  }, [skip]);

  useEffect(() => {
    onPlaybackCommand((command) => {
      if (command === 'play') {
        ytPlayerRef.current?.playVideo();
        audioEngine.play();
      } else {
        ytPlayerRef.current?.pauseVideo();
        audioEngine.pause();
      }
    });
  }, [onPlaybackCommand, audioEngine]);

  useEffect(() => {
    onPitchChange((semitones) => {
      audioEngine.setPitch(semitones);
    });
  }, [onPitchChange, audioEngine]);

  useEffect(() => {
    audioEngine.setPitch(pitch);
  }, [pitch, audioEngine]);

  useEffect(() => {
    audioEngine.onEnded(handleSongEnded);
  }, [audioEngine, handleSongEnded]);

  useEffect(() => {
    if (!nextVideo || preloadedRef.current?.videoId === nextVideo.videoId) return;
    let cancelled = false;
    audioEngine.preload(nextVideo.videoId).then(preloaded => {
      if (!cancelled) {
        // AudioBuffer has no dispose; replacing the ref is enough — GC handles it.
        preloadedRef.current = { videoId: nextVideo.videoId, audio: preloaded };
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [nextVideo?.videoId, audioEngine]);

  useEffect(() => {
    if (!audioUnlocked) return;
    if (!currentVideo || currentKey === null || currentKey === currentKeyRef.current) return;
    currentKeyRef.current = currentKey;
    let cancelled = false;

    async function init() {
      setIsLoading(true);
      setAudioError(null);

      // Load audio and YouTube API in parallel, but don't start playback until both ready
      const [audioResult] = await Promise.allSettled([
        (async () => {
          if (preloadedRef.current?.videoId === currentVideo!.videoId) {
            audioEngine.activatePreloaded(preloadedRef.current.audio);
            preloadedRef.current = null;
          } else {
            await audioEngine.load(currentVideo!.videoId);
          }
        })(),
        loadYouTubeAPI(),
      ]);

      if (cancelled || !iframeRef.current) return;

      if (audioResult.status === 'rejected') {
        setAudioError(audioResult.reason instanceof Error ? audioResult.reason.message : 'Failed to load audio');
        setIsLoading(false);
        return;
      }

      setIsLoading(false);

      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }

      ytPlayerRef.current = new window.YT.Player(iframeRef.current, {
        videoId: currentVideo!.videoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          mute: 1,
          rel: 0,
          modestbranding: 1,
          showinfo: 0,
        },
        events: {
          onReady: async (event: YT.PlayerEvent) => {
            if (!cancelled) {
              // Start audio first to warm up the audio context, then immediately start video
              await audioEngine.play();
              event.target.playVideo();
            }
          },
          onStateChange: (event: YT.OnStateChangeEvent) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              audioEngine.play();
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              audioEngine.pause();
            } else if (event.data === window.YT.PlayerState.ENDED) {
              audioEngine.pause();
              handleSongEnded();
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
      currentKeyRef.current = null;
    };
  }, [currentKey, audioEngine, handleSongEnded, audioUnlocked]);

  if (!audioUnlocked) {
    return (
      <div
        className="h-screen w-screen bg-black flex flex-col items-center justify-center cursor-pointer"
        onClick={async () => {
          await unlockAudio();
          setAudioUnlocked(true);
        }}
      >
        <h1 className="text-6xl font-bold text-purple-400 tracking-widest uppercase mb-8">
          Karaoke
        </h1>
        <p className="text-white text-2xl">Click anywhere to start</p>
        {!connected && (
          <p className="text-red-400 text-lg mt-4">Connecting to server...</p>
        )}
      </div>
    );
  }

  if (!currentVideo) {
    return (
      <div className="h-screen w-screen bg-black flex flex-col items-center justify-center">
        <h1 className="text-6xl font-bold text-purple-400 tracking-widest uppercase mb-8">
          Karaoke
        </h1>
        <p className="text-gray-500 text-2xl">Waiting for songs...</p>
        <p className="text-gray-600 text-lg mt-4">Use the remote to search and queue songs</p>
        {!connected && (
          <p className="text-red-400 text-lg mt-4">Connecting to server...</p>
        )}
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-black flex flex-col">
      <div className="absolute top-0 left-0 right-0 z-10 bg-gradient-to-b from-black/80 to-transparent p-6">
        <h2 className="text-3xl font-bold text-white truncate">{currentVideo.title}</h2>
        <p className="text-gray-400 text-lg">{currentVideo.channel}</p>
      </div>

      <div className="flex-1 relative">
        <div ref={iframeRef} className="absolute inset-0 w-full h-full" />
      </div>

      {nextVideo && (
        <div className="absolute bottom-0 left-0 right-0 z-10 bg-gradient-to-t from-black/80 to-transparent p-6">
          <p className="text-gray-400 text-sm uppercase tracking-widest">Up Next</p>
          <p className="text-white text-xl font-semibold truncate">{nextVideo.title}</p>
        </div>
      )}

      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <p className="text-yellow-400 text-2xl bg-black/70 px-6 py-3 rounded-xl">Loading audio...</p>
        </div>
      )}
      {audioError && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <p className="text-red-400 text-2xl bg-black/70 px-6 py-3 rounded-xl">Audio error: {audioError}</p>
        </div>
      )}
    </div>
  );
}
