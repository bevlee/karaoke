import { Router, Request, Response } from 'express';
import { spawn, spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { songQueries, CachedSong } from '../db';
import { publish, markDownloading, markDone } from '../library';

const router = Router();

const cacheDir = path.join(__dirname, '..', '..', 'cache');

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

  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'audio/webm',
    });

    fs.createReadStream(song.filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'audio/webm',
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(song.filePath).pipe(res);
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
