import type { VideoResult } from '../types';
import type { useCache } from '../hooks/useCache';

interface Props {
  results: VideoResult[];
  onSelect: (video: VideoResult) => void;
  cache?: ReturnType<typeof useCache>;
}

export default function SearchResults({ results, onSelect, cache }: Props) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 w-full max-w-6xl">
      {results.map(video => (
        <button
          key={video.videoId}
          onClick={() => onSelect(video)}
          className="bg-gray-800 rounded-xl overflow-hidden hover:bg-gray-700 hover:scale-105 transition-all text-left group relative"
        >
          <img
            src={video.thumbnail}
            alt={video.title}
            className="w-full aspect-video object-cover"
          />
          <div className="p-4">
            <p className="text-white text-lg font-semibold line-clamp-2 group-hover:text-purple-300">
              {video.title}
            </p>
            <p className="text-gray-400 text-base mt-1">{video.channel}</p>
          </div>
          {cache && cache.isCached(video.videoId) && (
            <span className="absolute top-2 left-2 bg-green-600/80 text-white text-xs px-2 py-0.5 rounded">
              Cached
            </span>
          )}
          {cache && cache.isDownloading(video.videoId) && (
            <span className="absolute top-2 left-2 bg-yellow-600/80 text-white text-xs px-2 py-0.5 rounded">
              {Math.round(cache.downloadProgress[video.videoId] ?? 0)}%
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
