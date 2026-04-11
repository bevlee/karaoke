import { useEffect, useRef, useState, useCallback } from 'react';
import { useKaraokeSync } from '../hooks/useKaraokeSync';
import { useAudioEngine } from '../hooks/useAudioEngine';
import type { PreloadedAudio } from '../hooks/useAudioEngine';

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

export default function TVView() {
  const sync = useKaraokeSync();
  const audioEngine = useAudioEngine();
  const iframeRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YT.Player | null>(null);
  const preloadedRef = useRef<{ videoId: string; audio: PreloadedAudio } | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const currentVideoIdRef = useRef<string | null>(null);

  const { state, skip, onPlaybackCommand, onPitchChange, connected } = sync;
  const { queue, currentIndex, pitch } = state;
  const currentVideo = currentIndex >= 0 ? queue[currentIndex] : null;
  const nextVideo = currentIndex >= 0 && currentIndex < queue.length - 1
    ? queue[currentIndex + 1]
    : null;

  // Handle song ended — notify server to advance
  const handleSongEnded = useCallback(() => {
    skip();
  }, [skip]);

  // Listen for playback commands from remote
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

  // Listen for pitch changes from remote
  useEffect(() => {
    onPitchChange((semitones) => {
      audioEngine.setPitch(semitones);
    });
  }, [onPitchChange, audioEngine]);

  // Apply initial pitch
  useEffect(() => {
    audioEngine.setPitch(pitch);
  }, [pitch, audioEngine]);

  // Wire up song ended
  useEffect(() => {
    audioEngine.onEnded(handleSongEnded);
  }, [audioEngine, handleSongEnded]);

  // Preload next song
  useEffect(() => {
    if (!nextVideo || preloadedRef.current?.videoId === nextVideo.videoId) return;
    let cancelled = false;
    audioEngine.preload(nextVideo.videoId).then(preloaded => {
      if (!cancelled) {
        if (preloadedRef.current && preloadedRef.current.videoId !== nextVideo.videoId) {
          preloadedRef.current.audio.pitchShift.dispose();
        }
        preloadedRef.current = { videoId: nextVideo.videoId, audio: preloaded };
      } else {
        preloaded.pitchShift.dispose();
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [nextVideo?.videoId, audioEngine]);

  // Load and play current video
  useEffect(() => {
    if (!currentVideo || currentVideo.videoId === currentVideoIdRef.current) return;
    currentVideoIdRef.current = currentVideo.videoId;
    let cancelled = false;

    async function init() {
      setIsLoading(true);
      setAudioError(null);

      // Load audio and YouTube iframe in parallel — don't block video on audio
      const audioPromise = (async () => {
        try {
          if (preloadedRef.current?.videoId === currentVideo!.videoId) {
            audioEngine.activatePreloaded(preloadedRef.current.audio);
            preloadedRef.current = null;
          } else {
            await audioEngine.load(currentVideo!.videoId);
          }
          if (!cancelled) setIsLoading(false);
        } catch (err: any) {
          if (!cancelled) {
            setAudioError(err.message || 'Failed to load audio');
            setIsLoading(false);
          }
        }
      })();

      await loadYouTubeAPI();
      if (cancelled || !iframeRef.current) return;

      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }

      ytPlayerRef.current = new window.YT.Player(iframeRef.current, {
        videoId: currentVideo!.videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          mute: 1,
          rel: 0,
          modestbranding: 1,
          showinfo: 0,
        },
        events: {
          onReady: async (event: YT.PlayerEvent) => {
            // Wait for audio to finish loading before playing
            await audioPromise;
            if (!cancelled) event.target.playVideo();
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
      currentVideoIdRef.current = null;
    };
  }, [currentVideo?.videoId, audioEngine, handleSongEnded]);

  // Require a click to unlock Web Audio API (browser autoplay policy)
  if (!audioUnlocked) {
    return (
      <div
        className="h-screen w-screen bg-black flex flex-col items-center justify-center cursor-pointer"
        onClick={async () => {
          const Tone = await import('tone');
          await Tone.start();
          setAudioUnlocked(true);
        }}
      >
        <h1 className="text-6xl font-bold text-purple-400 tracking-widest uppercase mb-8">
          Karaoke
        </h1>
        <p className="text-white text-2xl">
          Click anywhere to start
        </p>
        {!connected && (
          <p className="text-red-400 text-lg mt-4">Connecting to server...</p>
        )}
      </div>
    );
  }

  // Idle screen when nothing is playing
  if (!currentVideo) {
    return (
      <div className="h-screen w-screen bg-black flex flex-col items-center justify-center">
        <h1 className="text-6xl font-bold text-purple-400 tracking-widest uppercase mb-8">
          Karaoke
        </h1>
        <p className="text-gray-500 text-2xl">
          Waiting for songs...
        </p>
        <p className="text-gray-600 text-lg mt-4">
          Use the remote to search and queue songs
        </p>
        {!connected && (
          <p className="text-red-400 text-lg mt-4">Connecting to server...</p>
        )}
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-black flex flex-col">
      {/* Song title overlay */}
      <div className="absolute top-0 left-0 right-0 z-10 bg-gradient-to-b from-black/80 to-transparent p-6">
        <h2 className="text-3xl font-bold text-white truncate">{currentVideo.title}</h2>
        <p className="text-gray-400 text-lg">{currentVideo.channel}</p>
      </div>

      {/* Fullscreen video */}
      <div className="flex-1 relative">
        <div ref={iframeRef} className="absolute inset-0 w-full h-full" />
      </div>

      {/* Up next bar */}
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
