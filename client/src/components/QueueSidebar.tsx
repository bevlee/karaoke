import type { VideoResult } from '../types';

interface Props {
  queue: VideoResult[];
  currentIndex: number;
  onRemove: (index: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

export default function QueueSidebar({ queue, currentIndex, onRemove, onReorder }: Props) {
  return (
    <div className="w-80 bg-gray-900 border-l border-gray-800 flex flex-col h-full">
      <div className="p-4 border-b border-gray-800">
        <h2 className="text-lg font-semibold text-purple-400 uppercase tracking-widest">
          Queue ({queue.length})
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto">
        {queue.length === 0 ? (
          <p className="text-gray-500 text-sm p-4">Search and add songs to get started</p>
        ) : (
          queue.map((video, index) => (
            <div
              key={`${video.videoId}-${index}`}
              className={`flex items-center gap-3 p-3 border-b border-gray-800 group ${
                index === currentIndex
                  ? 'bg-purple-900/30 border-l-2 border-l-purple-500'
                  : index < currentIndex
                  ? 'opacity-40'
                  : 'hover:bg-gray-800/50'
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

              <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                {index > currentIndex + 1 && (
                  <button
                    onClick={() => onReorder(index, index - 1)}
                    className="text-gray-400 hover:text-white text-xs px-1"
                    title="Move up"
                  >
                    ▲
                  </button>
                )}
                {index > currentIndex && index < queue.length - 1 && (
                  <button
                    onClick={() => onReorder(index, index + 1)}
                    className="text-gray-400 hover:text-white text-xs px-1"
                    title="Move down"
                  >
                    ▼
                  </button>
                )}
              </div>

              {index > currentIndex && (
                <button
                  onClick={() => onRemove(index)}
                  className="text-gray-500 hover:text-red-400 text-lg flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Remove"
                >
                  ×
                </button>
              )}

              {index === currentIndex && (
                <span className="text-purple-400 text-xs font-semibold flex-shrink-0">NOW</span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
