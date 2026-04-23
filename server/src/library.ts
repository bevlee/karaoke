import { songQueries } from './db';

export interface LibrarySong {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  status: 'downloading' | 'cached';
}

interface PendingDownload {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

let publishFn: ((library: LibrarySong[]) => void) | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const pending = new Map<string, PendingDownload>();

export function setPublisher(fn: (library: LibrarySong[]) => void) {
  publishFn = fn;
}

export function markDownloading(video: PendingDownload) {
  pending.set(video.videoId, video);
  publish();
}

export function markDone(videoId: string) {
  pending.delete(videoId);
  publish();
}

export function getSnapshot(): LibrarySong[] {
  const cached: LibrarySong[] = songQueries.getAll.all().map(s => ({
    videoId: s.videoId,
    title: s.title,
    channel: s.channel,
    thumbnail: s.thumbnailUrl ?? '',
    status: 'cached' as const,
  }));
  const cachedIds = new Set(cached.map(s => s.videoId));
  const downloading: LibrarySong[] = [];
  for (const video of pending.values()) {
    if (!cachedIds.has(video.videoId)) {
      downloading.push({ ...video, status: 'downloading' });
    }
  }
  return [...downloading, ...cached];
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
