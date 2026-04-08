import { useState, useEffect, useCallback } from 'react';
import type { VideoResult } from '../types';

export interface CachedSong {
  videoId: string;
  title: string;
  channel: string;
  duration: string | null;
  fileSize: number | null;
  filePath: string;
  thumbnailUrl: string | null;
  downloadedAt: string;
}

export function useCache() {
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [downloading, setDownloading] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch('/api/cache')
      .then(r => r.json())
      .then((songs: CachedSong[]) => {
        setCachedIds(new Set(songs.map(s => s.videoId)));
      })
      .catch(console.error);
  }, []);

  const downloadSong = useCallback((video: VideoResult) => {
    const { videoId, title, channel, thumbnail } = video;

    setDownloading(prev => new Set(prev).add(videoId));
    setDownloadProgress(prev => ({ ...prev, [videoId]: 0 }));

    const body = JSON.stringify({ title, channel, thumbnailUrl: thumbnail });

    fetch(`/api/cache/${videoId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }).then(response => {
      if (!response.body) throw new Error('No response body');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const pump = (): Promise<void> =>
        reader.read().then(({ done, value }) => {
          if (done) return;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const event = JSON.parse(line.slice(6));
                if (event.stage === 'downloading') {
                  setDownloadProgress(prev => ({ ...prev, [videoId]: event.percent }));
                } else if (event.stage === 'done') {
                  setCachedIds(prev => new Set(prev).add(videoId));
                  setDownloading(prev => { const next = new Set(prev); next.delete(videoId); return next; });
                  setDownloadProgress(prev => { const next = { ...prev }; delete next[videoId]; return next; });
                } else if (event.stage === 'error') {
                  console.error('Download error:', event.message);
                  setDownloading(prev => { const next = new Set(prev); next.delete(videoId); return next; });
                  setDownloadProgress(prev => { const next = { ...prev }; delete next[videoId]; return next; });
                }
              } catch {}
            }
          }

          return pump();
        });

      return pump();
    }).catch(err => {
      console.error('Download failed:', err);
      setDownloading(prev => { const next = new Set(prev); next.delete(videoId); return next; });
    });
  }, []);

  const deleteSong = useCallback((videoId: string) => {
    fetch(`/api/cache/${videoId}`, { method: 'DELETE' })
      .then(r => {
        if (r.ok) {
          setCachedIds(prev => { const next = new Set(prev); next.delete(videoId); return next; });
        }
      })
      .catch(console.error);
  }, []);

  const isCached = useCallback((videoId: string) => cachedIds.has(videoId), [cachedIds]);
  const isDownloading = useCallback((videoId: string) => downloading.has(videoId), [downloading]);

  return { cachedIds, downloadProgress, downloadSong, deleteSong, isCached, isDownloading };
}
