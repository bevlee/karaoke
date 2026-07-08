import { Router, Request, Response, NextFunction } from 'express';
import { spawn, spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { songQueries, CachedSong } from '../db';
import { publish, markDownloading, markDone } from '../library';
import { isValidVideoId } from '../validation';

const router = Router();

const cacheDir = path.join(__dirname, '..', '..', 'cache');

// Reject malformed video ids on every /:videoId route before they reach
// path.join / fs.rmSync / yt-dlp.
router.param('videoId', (_req: Request, res: Response, next: NextFunction, videoId: string) => {
  if (!isValidVideoId(videoId)) {
    res.status(400).json({ error: 'Invalid videoId' });
    return;
  }
  next();
});

function findYtDlp(): string {
  const candidates = [
    'yt-dlp',
    '/opt/homebrew/bin/yt-dlp',
    '/usr/local/bin/yt-dlp',
    `${process.env.HOME}/.local/bin/yt-dlp`,
  ];
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { timeout: 5000 });
    if (result.status === 0) return candidate;
  }
  throw new Error('yt-dlp not found. Install it: brew install yt-dlp');
}

let ytDlpBin: string | null = null;

// Parse a single-range `Range` header. Returns the byte range to serve,
// 'unsatisfiable' for a well-formed range outside the file (→ 416), or
// null for malformed/multi-range headers (→ ignore, serve the whole file).
function parseByteRange(
  header: string,
  fileSize: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;

  if (match[1] === '') {
    // Suffix range (bytes=-N): the last N bytes.
    const suffixLength = parseInt(match[2], 10);
    if (suffixLength === 0) return 'unsatisfiable';
    return { start: Math.max(fileSize - suffixLength, 0), end: fileSize - 1 };
  }

  const start = parseInt(match[1], 10);
  const end = match[2] === '' ? fileSize - 1 : Math.min(parseInt(match[2], 10), fileSize - 1);
  if (start >= fileSize || start > end) return 'unsatisfiable';
  return { start, end };
}

// GET /api/cache — return all songs
router.get('/', (_req: Request, res: Response) => {
  const songs = songQueries.getAll.all();
  res.json(songs);
});

// GET /api/cache/search?q=...
router.get('/search', (req: Request, res: Response) => {
  const { q } = req.query;
  if (!q || typeof q !== 'string') {
    res.status(400).json({ error: 'Missing query parameter q' });
    return;
  }
  const pattern = `%${q}%`;
  const songs = songQueries.search.all(pattern, pattern);
  res.json(songs);
});

// GET /api/cache/:videoId/status
router.get('/:videoId/status', (req: Request, res: Response) => {
  const { videoId } = req.params;
  const song = songQueries.getById.get(videoId);
  res.json({ cached: !!song });
});

// GET /api/cache/:videoId/audio — stream cached audio
router.get('/:videoId/audio', (req: Request, res: Response) => {
  const { videoId } = req.params;
  const song = songQueries.getById.get(videoId);
  if (!song) {
    res.status(404).json({ error: 'Not cached' });
    return;
  }

  if (!fs.existsSync(song.filePath)) {
    res.status(404).json({ error: 'File not found on disk' });
    return;
  }

  const stat = fs.statSync(song.filePath);
  const fileSize = stat.size;
  const rangeHeader = req.headers.range;

  const streamFile = (opts?: { start: number; end: number }) => {
    const stream = fs.createReadStream(song.filePath, opts);
    stream.on('error', (err) => {
      // Headers are already sent; destroying the response is all we can do.
      // Without this handler the error event crashes the process.
      console.error(`[cache] stream error for ${videoId}:`, err);
      res.destroy();
    });
    stream.pipe(res);
  };

  const range = rangeHeader ? parseByteRange(rangeHeader, fileSize) : null;

  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
  } else if (range) {
    res.writeHead(206, {
      'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': range.end - range.start + 1,
      'Content-Type': 'audio/webm',
    });
    streamFile(range);
  } else {
    // No Range header, or one we can't parse — RFC 9110 says to ignore
    // malformed ranges and serve the full representation.
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'audio/webm',
      'Accept-Ranges': 'bytes',
    });
    streamFile();
  }
});

// POST /api/cache/:videoId — download and cache audio
router.post('/:videoId', (req: Request, res: Response) => {
  const { videoId } = req.params;
  const { title, channel, thumbnailUrl } = req.body as {
    title: string;
    channel: string;
    thumbnailUrl?: string;
  };

  if (!title || !channel) {
    res.status(400).json({ error: 'Missing title or channel in body' });
    return;
  }

  // Check if already cached
  const existing = songQueries.getById.get(videoId);
  if (existing) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`data: ${JSON.stringify({ stage: 'done', song: existing })}\n\n`);
    res.end();
    return;
  }

  // Respond immediately — download happens in background
  res.status(202).json({ status: 'downloading', videoId });

  const sendEvent = (data: object) => {
    // No-op: response already sent, log instead
    const event = data as any;
    if (event.stage === 'error') console.error(`[cache] ${videoId}: ${event.message}`);
    else if (event.stage === 'done') console.log(`[cache] ${videoId}: download complete`);
  };

  try {
    if (!ytDlpBin) ytDlpBin = findYtDlp();
  } catch (err: any) {
    sendEvent({ stage: 'error', message: err.message });
    res.end();
    return;
  }

  markDownloading({
    videoId,
    title,
    channel,
    thumbnail: thumbnailUrl ?? '',
  });

  const videoDir = path.join(cacheDir, videoId);
  if (!fs.existsSync(videoDir)) {
    fs.mkdirSync(videoDir, { recursive: true });
  }
  const outputPath = path.join(videoDir, 'audio.webm');
  const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const ytdlp = spawn(ytDlpBin, [
    '-f', 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio',
    '-o', outputPath,
    ytUrl,
  ]);

  let downloadDone = false;

  const timeout = setTimeout(() => {
    if (!downloadDone) {
      ytdlp.kill();
      markDone(videoId);
      sendEvent({ stage: 'error', message: 'Download timed out' });
      res.end();
    }
  }, 300000);

  // No req.on('close') — response was already sent, let yt-dlp run to completion

  ytdlp.stderr.on('data', (data: Buffer) => {
    const text = data.toString();
    const match = text.match(/\[download\]\s+([\d.]+)%/);
    if (match) {
      sendEvent({ stage: 'downloading', percent: parseFloat(match[1]) });
    }
  });

  ytdlp.on('close', (code) => {
    downloadDone = true;
    clearTimeout(timeout);
    console.log(`[cache] yt-dlp exited with code ${code} for ${videoId}, file exists: ${fs.existsSync(outputPath)}`);

    if (code !== 0 || !fs.existsSync(outputPath)) {
      markDone(videoId);
      sendEvent({ stage: 'error', message: 'Download failed' });
      res.end();
      return;
    }

    const stat = fs.statSync(outputPath);
    const song: CachedSong = {
      videoId,
      title,
      channel,
      duration: null,
      fileSize: stat.size,
      filePath: outputPath,
      thumbnailUrl: thumbnailUrl || null,
      downloadedAt: new Date().toISOString(),
    };

    songQueries.insert.run(song);
    markDone(videoId);
    publish();
    sendEvent({ stage: 'done', song });
    res.end();
  });
});

// DELETE /api/cache/:videoId
router.delete('/:videoId', (req: Request, res: Response) => {
  const { videoId } = req.params;
  const song = songQueries.getById.get(videoId);
  if (!song) {
    res.status(404).json({ error: 'Not cached' });
    return;
  }

  const videoDir = path.join(cacheDir, videoId);
  if (fs.existsSync(videoDir)) {
    fs.rmSync(videoDir, { recursive: true, force: true });
  }

  songQueries.delete.run(videoId);
  publish();
  res.json({ success: true });
});

export default router;
