import type { KaraokeSync } from './useKaraokeSync';

export function useLibrary(sync: KaraokeSync) {
  return {
    library: sync.library,
    requestDownload: sync.requestDownload,
  };
}
