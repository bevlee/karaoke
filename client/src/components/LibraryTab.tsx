import { useState, useEffect } from 'react';
import type { CachedSong } from '../hooks/useCache';
import type { VideoResult } from '../types';

interface Props {
  onSelect: (video: VideoResult) => void;
  onDelete: (videoId: string) => void;
}

export default function LibraryTab({ onSelect, onDelete }: Props) {
  const [songs, setSongs] = useState<CachedSong[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const url = query.trim()
      ? `/api/cache/search?q=${encodeURIComponent(query)}`
      : '/api/cache';

    fetch(url)
      .then(r => r.json())
      .then((data: CachedSong[]) => setSongs(data))
      .catch(console.error);
  }, [query]);

  const handleDelete = (videoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete(videoId);
    setSongs(prev => prev.filter(s => s.videoId !== videoId));
  };

  const toVideoResult = (song: CachedSong): VideoResult => ({
    videoId: song.videoId,
    title: song.title,
    channel: song.channel,
    thumbnail: song.thumbnailUrl ?? `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`,
  });

  return (
    <div className="flex flex-col items-center gap-6 w-full max-w-6xl">
      <input
        type="text"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search downloaded songs..."
        className="w-full max-w-xl bg-gray-800 text-white rounded-xl px-5 py-3 text-lg outline-none focus:ring-2 focus:ring-purple-500 placeholder-gray-500"
      />

      {songs.length === 0 ? (
        <div className="text-gray-500 text-xl mt-12">
          {query ? 'No songs match your search.' : 'No downloaded songs yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 w-full">
          {songs.map(song => (
            <div
              key={song.videoId}
              className="relative bg-gray-800 rounded-xl overflow-hidden hover:bg-gray-700 hover:scale-105 transition-all text-left group cursor-pointer"
              onClick={() => onSelect(toVideoResult(song))}
            >
              <img
                src={song.thumbnailUrl ?? `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`}
                alt={song.title}
                className="w-full aspect-video object-cover"
              />
              <div className="p-4">
                <p className="text-white text-lg font-semibold line-clamp-2 group-hover:text-purple-300">
                  {song.title}
                </p>
                <p className="text-gray-400 text-base mt-1">{song.channel}</p>
              </div>
              <button
                onClick={e => handleDelete(song.videoId, e)}
                title="Delete from library"
                className="absolute top-2 right-2 bg-red-700 hover:bg-red-600 text-white rounded-full w-8 h-8 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                X
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
