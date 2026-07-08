// YouTube video ids are 11 chars of [A-Za-z0-9_-]. Anything else is rejected
// before it reaches the filesystem (videoId is used in cache paths — Express
// decodes %2F in route params, so an unvalidated id can traverse directories)
// or a yt-dlp invocation.
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function isValidVideoId(id: unknown): id is string {
  return typeof id === 'string' && VIDEO_ID_RE.test(id);
}
