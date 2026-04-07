import { useEffect, useRef, useState, useCallback } from 'react';
import { VideoResult } from '../App';
import PitchControl from './PitchControl';
import { useAudioEngine } from '../hooks/useAudioEngine';

interface Props {
  video: VideoResult;
  onBack: () => void;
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
    // If already loaded (e.g. hot reload), resolve immediately
    if (window.YT?.Player) {
      ytApiLoaded = true;
      resolve();
    }
  });
}

export default function Player({ video, onBack }: Props) {
  const iframeContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YT.Player | null>(null);
  const [pitch, setPitch] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(true);
  const audioEngine = useAudioEngine();

  const handlePitchChange = useCallback((semitones: number) => {
    setPitch(semitones);
    audioEngine.setPitch(semitones);
  }, [audioEngine]);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      setIsLoadingAudio(true);
      setAudioError(null);

      try {
        await audioEngine.load(video.videoId);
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

      ytPlayerRef.current = new window.YT.Player(iframeContainerRef.current, {
        videoId: video.videoId,
        playerVars: {
          autoplay: 0,
          controls: 1,
          mute: 1,
          rel: 0,
          modestbranding: 1,
        },
        events: {
          onStateChange: (event: YT.OnStateChangeEvent) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              audioEngine.play();
            } else if (
              event.data === window.YT.PlayerState.PAUSED ||
              event.data === window.YT.PlayerState.ENDED
            ) {
              audioEngine.pause();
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
    <div className="flex-1 flex flex-col items-center gap-8 p-6">
      <div className="w-full max-w-5xl">
        <button
          onClick={onBack}
          className="text-gray-400 hover:text-white text-xl flex items-center gap-2 transition-colors"
        >
          ← Back to search
        </button>
      </div>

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

      <PitchControl pitch={pitch} onChange={handlePitchChange} />
    </div>
  );
}
