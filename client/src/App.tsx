import { useState, useCallback } from 'react';
import SearchBar from './components/SearchBar';
import SearchResults from './components/SearchResults';
import Player from './components/Player';
import QueueSidebar from './components/QueueSidebar';
import LibraryTab from './components/LibraryTab';
import { useAudioEngine } from './hooks/useAudioEngine';
import { useCache } from './hooks/useCache';
import type { VideoResult } from './types';

type Tab = 'search' | 'library';

function App() {
  const [results, setResults] = useState<VideoResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [queue, setQueue] = useState<VideoResult[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [tab, setTab] = useState<Tab>('search');
  const audioEngine = useAudioEngine();
  const cache = useCache();

  const currentVideo = currentIndex >= 0 ? queue[currentIndex] : null;
  const nextVideo = currentIndex >= 0 && currentIndex < queue.length - 1
    ? queue[currentIndex + 1]
    : null;

  const handleSearch = async (query: string) => {
    if (!query.trim()) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setResults(data.items);
    } catch (err: any) {
      setSearchError(err.message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddToQueue = useCallback((video: VideoResult) => {
    setQueue(prev => {
      const newQueue = [...prev, video];
      if (currentIndex === -1) {
        setCurrentIndex(0);
      }
      return newQueue;
    });
    setCurrentIndex(prev => prev === -1 ? 0 : prev);

    // Auto-download for cache if not already cached
    if (!cache.isCached(video.videoId) && !cache.isDownloading(video.videoId)) {
      cache.downloadSong(video);
    }
  }, [currentIndex, cache]);

  const handleSongEnded = useCallback(() => {
    setCurrentIndex(prev => {
      if (prev < queue.length - 1) {
        return prev + 1;
      }
      return prev;
    });
  }, [queue.length]);

  const handleRemove = useCallback((index: number) => {
    setQueue(prev => prev.filter((_, i) => i !== index));
    setCurrentIndex(prev => {
      if (index < prev) return prev - 1;
      return prev;
    });
  }, []);

  const handleReorder = useCallback((fromIndex: number, toIndex: number) => {
    setQueue(prev => {
      const newQueue = [...prev];
      const [moved] = newQueue.splice(fromIndex, 1);
      newQueue.splice(toIndex, 0, moved);
      return newQueue;
    });
  }, []);

  return (
    <div className="h-screen bg-gray-950 flex flex-col">
      <header className="p-4 border-b border-gray-800 flex-shrink-0">
        <div className="flex items-center justify-center gap-8">
          <h1 className="text-3xl font-bold text-purple-400 tracking-widest uppercase">
            Karaoke
          </h1>
          {!currentVideo && (
            <div className="flex gap-1 bg-gray-800 rounded-lg p-1">
              <button
                onClick={() => setTab('search')}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  tab === 'search' ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Search
              </button>
              <button
                onClick={() => setTab('library')}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  tab === 'library' ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Library
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex flex-col min-h-0">
          {currentVideo ? (
            <Player
              video={currentVideo}
              nextVideo={nextVideo}
              audioEngine={audioEngine}
              onSongEnded={handleSongEnded}
              onSkip={handleSongEnded}
              hasNext={currentIndex < queue.length - 1}
            />
          ) : (
            <main className="flex-1 flex flex-col items-center p-6 gap-8 overflow-y-auto">
              {tab === 'search' ? (
                <>
                  <SearchBar onSearch={handleSearch} isLoading={isSearching} />
                  {searchError && (
                    <p className="text-red-400 text-lg">{searchError}</p>
                  )}
                  {results.length > 0 && (
                    <SearchResults
                      results={results}
                      onSelect={handleAddToQueue}
                      cache={cache}
                    />
                  )}
                </>
              ) : (
                <LibraryTab
                  onSelect={handleAddToQueue}
                  onDelete={cache.deleteSong}
                />
              )}
            </main>
          )}

          {/* Search bar when playing */}
          {currentVideo && (
            <div className="border-t border-gray-800 p-4 flex-shrink-0">
              <div className="max-w-3xl mx-auto">
                <SearchBar onSearch={handleSearch} isLoading={isSearching} />
                {searchError && (
                  <p className="text-red-400 text-sm mt-2">{searchError}</p>
                )}
                {results.length > 0 && (
                  <div className="mt-4 max-h-48 overflow-y-auto">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {results.map(video => (
                        <button
                          key={video.videoId}
                          onClick={() => handleAddToQueue(video)}
                          className="bg-gray-800 rounded-lg overflow-hidden hover:bg-gray-700 transition-colors text-left text-sm"
                        >
                          <img
                            src={video.thumbnail}
                            alt={video.title}
                            className="w-full aspect-video object-cover"
                          />
                          <div className="p-2">
                            <p className="text-white text-xs font-medium line-clamp-2">{video.title}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <QueueSidebar
          queue={queue}
          currentIndex={currentIndex}
          onRemove={handleRemove}
          onReorder={handleReorder}
        />
      </div>
    </div>
  );
}

export default App;
