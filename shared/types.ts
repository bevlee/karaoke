export interface VideoResult {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

export interface LibrarySong {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  status: 'downloading' | 'cached';
}

export type WSMessage =
  | { type: 'hello'; role: 'mac' | 'remote' }
  | { type: 'addToQueue'; video: VideoResult }
  | { type: 'removeFromQueue'; index: number }
  | { type: 'removeFromHistory'; index: number }
  | { type: 'reorder'; fromIndex: number; toIndex: number }
  | { type: 'skip' }
  | { type: 'playbackCommand'; command: 'play' | 'pause' }
  | { type: 'setPitch'; semitones: number }
  | { type: 'getState' }
  | { type: 'libraryUpdate'; library: LibrarySong[] }
  | { type: 'requestDownload'; video: VideoResult }
  | { type: 'state'; queue: VideoResult[]; currentIndex: number; pitch: number; history: VideoResult[] }
  | { type: 'library'; library: LibrarySong[] }
  | { type: 'songEnded' }
  | { type: 'pitchChange'; semitones: number };
