import { useState } from 'react';
import SearchBar from './components/SearchBar';
import SearchResults from './components/SearchResults';
import Player from './components/Player';

export interface VideoResult {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

function App() {
  const [results, setResults] = useState<VideoResult[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<VideoResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col">
      <header className="p-6 border-b border-gray-800">
        <h1 className="text-4xl font-bold text-center text-purple-400 tracking-widest uppercase">
          Karaoke
        </h1>
      </header>

      {!selectedVideo ? (
        <main className="flex-1 flex flex-col items-center p-6 gap-8">
          <SearchBar onSearch={handleSearch} isLoading={isSearching} />
          {searchError && (
            <p className="text-red-400 text-lg">{searchError}</p>
          )}
          {results.length > 0 && (
            <SearchResults results={results} onSelect={setSelectedVideo} />
          )}
        </main>
      ) : (
        <Player
          video={selectedVideo}
          onBack={() => setSelectedVideo(null)}
        />
      )}
    </div>
  );
}

export default App;
