import { songQueries } from './db';

export interface LibrarySong {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  status: 'cached';
}

let publishFn: ((library: LibrarySong[]) => void) | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

export function setPublisher(fn: (library: LibrarySong[]) => void) {
  publishFn = fn;
}

export function getSnapshot(): LibrarySong[] {
  const songs = songQueries.getAll.all();
  return songs.map(s => ({
    videoId: s.videoId,
    title: s.title,
    channel: s.channel,
    thumbnail: s.thumbnailUrl ?? '',
    status: 'cached' as const,
  }));
}

export function publish() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (publishFn) {
      publishFn(getSnapshot());
    }
  }, 500);
}
