import { useState, useCallback } from 'react';
import { useKaraokeSync } from '@shared/hooks/useKaraokeSync';
import type { VideoResult, LibrarySong } from '@shared/types';

function getStateServiceUrl(): string {
  const envUrl = import.meta.env.VITE_STATE_SERVICE_WS_URL;
  if (envUrl) return envUrl;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export default function RemoteView() {
  const wsUrl = getStateServiceUrl();
  const sync = useKaraokeSync(wsUrl);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<VideoResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [tab, setTab] = useState<'search' | 'queue' | 'library' | 'history'>('search');

  const { queue, currentIndex, pitch, history } = sync.state;
  const currentVideo = currentIndex >= 0 ? queue[currentIndex] : null;
  const library = sync.library;

  const cachedIds = new Set(library.map((s: LibrarySong) => s.videoId));

  const handleSearch = async () => {
    if (!query.trim()) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setResults(data.items);
    } catch (err: unknown) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleAdd = useCallback((video: VideoResult) => {
    sync.addToQueue(video);
    if (!cachedIds.has(video.videoId)) {
      sync.requestDownload(video);
    }
  }, [sync, cachedIds]);

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col">
      {/* Header */}
      <header className="p-4 border-b border-gray-800 flex-shrink-0">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-purple-400 tracking-widest uppercase">Remote</h1>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${sync.connected ? 'bg-green-400' : 'bg-red-400'}`} />
            <span className="text-gray-500 text-xs">
              {sync.connected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </div>

        <div className="flex gap-1 bg-gray-800 rounded-lg p-1 mt-3">
          {(['search', 'queue', 'library', 'history'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors capitalize ${
                tab === t ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {t === 'queue'
                ? `Queue (${queue.length})`
                : t === 'library'
                ? `Downloaded (${library.length})`
                : t === 'history'
                ? `History (${history.length})`
                : 'Search'}
            </button>
          ))}
        </div>
      </header>

      {/* Now Playing bar */}
      {currentVideo && (
        <div className="p-4 bg-gray-900 border-b border-gray-800">
          <p className="text-gray-500 text-xs uppercase tracking-widest mb-1">Now Playing</p>
          <p className="text-white font-semibold truncate">{currentVideo.title}</p>
          <p className="text-gray-400 text-sm truncate">{currentVideo.channel}</p>

          <div className="flex items-center gap-3 mt-3">
            <button
              onClick={() => sync.sendPlaybackCommand('play')}
              className="bg-purple-600 hover:bg-purple-500 text-white px-5 py-2 rounded-lg font-semibold transition-colors"
            >
              Play
            </button>
            <button
              onClick={() => sync.sendPlaybackCommand('pause')}
              className="bg-gray-700 hover:bg-gray-600 text-white px-5 py-2 rounded-lg font-semibold transition-colors"
            >
              Pause
            </button>
            <button
              onClick={() => sync.skip()}
              disabled={currentIndex < 0}
              className="bg-gray-700 hover:bg-gray-600 disabled:opacity-30 text-white px-5 py-2 rounded-lg font-semibold transition-colors"
            >
              Skip
            </button>
          </div>

          <div className="flex items-center gap-3 mt-3">
            <span className="text-gray-400 text-sm">Pitch</span>
            <button
              onClick={() => sync.setPitch(pitch - 1)}
              className="bg-gray-700 hover:bg-gray-600 text-white w-8 h-8 rounded-full font-bold transition-colors"
            >
              -
            </button>
            <span className="text-purple-400 font-bold w-10 text-center">
              {pitch > 0 ? `+${pitch}` : pitch}
            </span>
            <button
              onClick={() => sync.setPitch(pitch + 1)}
              className="bg-gray-700 hover:bg-gray-600 text-white w-8 h-8 rounded-full font-bold transition-colors"
            >
              +
            </button>
            {pitch !== 0 && (
              <button
                onClick={() => sync.setPitch(0)}
                className="text-gray-500 hover:text-white text-xs transition-colors"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {tab === 'search' && (
          <div className="p-4">
            <div className="flex gap-2 mb-4">
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="Search for a song..."
                className="flex-1 bg-gray-800 text-white text-lg px-4 py-3 rounded-xl border border-gray-600 focus:outline-none focus:border-purple-500 placeholder-gray-500"
              />
              <button
                onClick={handleSearch}
                disabled={isSearching}
                className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white px-5 py-3 rounded-xl font-semibold transition-colors"
              >
                {isSearching ? '...' : 'Go'}
              </button>
            </div>

            {searchError && <p className="text-red-400 text-sm mb-4">{searchError}</p>}

            <div className="space-y-2">
              {results.map(video => (
                <button
                  key={video.videoId}
                  onClick={() => handleAdd(video)}
                  className="w-full flex items-center gap-3 bg-gray-800 hover:bg-gray-700 rounded-xl p-3 transition-colors text-left"
                >
                  <img
                    src={video.thumbnail}
                    alt={video.title}
                    className="w-20 h-12 object-cover rounded flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium line-clamp-2">{video.title}</p>
                    <p className="text-gray-400 text-xs truncate">{video.channel}</p>
                  </div>
                  {cachedIds.has(video.videoId) && (
                    <span className="text-green-400 text-xs flex-shrink-0">Cached</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'queue' && (
          <div className="p-4 space-y-2">
            {queue.length === 0 ? (
              <p className="text-gray-500 text-center py-8">Queue is empty. Search and add songs!</p>
            ) : (
              queue.map((video, index) => (
                <div
                  key={video.queueId ?? `${video.videoId}-${index}`}
                  className={`flex items-center gap-3 rounded-xl p-3 ${
                    index === currentIndex
                      ? 'bg-purple-900/40 border border-purple-500/50'
                      : 'bg-gray-800'
                  }`}
                >
                  <img
                    src={video.thumbnail}
                    alt={video.title}
                    className="w-16 h-10 object-cover rounded flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium truncate">{video.title}</p>
                    <p className="text-gray-400 text-xs truncate">{video.channel}</p>
                  </div>

                  {index === currentIndex && (
                    <span className="text-purple-400 text-xs font-semibold flex-shrink-0">NOW</span>
                  )}

                  {index > currentIndex && (
                    <div className="flex gap-1 flex-shrink-0">
                      {index > currentIndex + 1 && (
                        <button
                          onClick={() => sync.reorder(index, index - 1)}
                          className="text-gray-400 hover:text-white text-sm px-2 py-1"
                        >
                          ▲
                        </button>
                      )}
                      {index < queue.length - 1 && (
                        <button
                          onClick={() => sync.reorder(index, index + 1)}
                          className="text-gray-400 hover:text-white text-sm px-2 py-1"
                        >
                          ▼
                        </button>
                      )}
                      <button
                        onClick={() => sync.removeFromQueue(index)}
                        className="text-gray-500 hover:text-red-400 text-lg px-2"
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'library' && (
          <div className="p-4 space-y-2">
            {library.length === 0 ? (
              <p className="text-gray-500 text-center py-8">No downloaded songs yet.</p>
            ) : (
              library.map(song => (
                <button
                  key={song.videoId}
                  onClick={() => sync.addToQueue({ videoId: song.videoId, title: song.title, channel: song.channel, thumbnail: song.thumbnail })}
                  className="w-full flex items-center gap-3 bg-gray-800 hover:bg-gray-700 rounded-xl p-3 transition-colors text-left"
                >
                  <img
                    src={song.thumbnail}
                    alt={song.title}
                    className="w-20 h-12 object-cover rounded flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium line-clamp-2">{song.title}</p>
                    <p className="text-gray-400 text-xs truncate">{song.channel}</p>
                  </div>
                  <span className={`text-xs flex-shrink-0 ${song.status === 'cached' ? 'text-green-400' : 'text-yellow-400'}`}>
                    {song.status === 'cached' ? 'Cached' : 'Downloading...'}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="p-4 space-y-2">
            {history.length === 0 ? (
              <p className="text-gray-500 text-center py-8">No played songs yet.</p>
            ) : (
              history.map((video, index) => (
                <div
                  key={`${video.videoId}-${index}`}
                  className="flex items-center gap-3 bg-gray-800 rounded-xl p-3"
                >
                  <button
                    onClick={() => handleAdd(video)}
                    className="flex-1 flex items-center gap-3 hover:opacity-80 transition-opacity text-left min-w-0"
                  >
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      className="w-20 h-12 object-cover rounded flex-shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm font-medium line-clamp-2">{video.title}</p>
                      <p className="text-gray-400 text-xs truncate">{video.channel}</p>
                    </div>
                    <span className="text-gray-500 text-xs flex-shrink-0">+ Queue</span>
                  </button>
                  <button
                    onClick={() => sync.removeFromHistory(index)}
                    className="text-gray-500 hover:text-red-400 text-lg px-2 flex-shrink-0"
                    aria-label="Remove from history"
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
