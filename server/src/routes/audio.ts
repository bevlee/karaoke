import { Router, Request, Response } from 'express';
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import { songQueries } from '../db';
import { isValidVideoId } from '../validation';

const router = Router();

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

// Stream audio — serve from cache if available, otherwise stream via yt-dlp
router.get('/stream', async (req: Request, res: Response) => {
  const { videoId } = req.query;
  if (!isValidVideoId(videoId)) {
    res.status(400).json({ error: 'Missing or invalid videoId' });
    return;
  }

  console.log(`[audio] Streaming ${videoId}`);

  // Check cache first
  let cached;
  try {
    cached = songQueries.getById.get(videoId);
  } catch (err) {
    cached = null;
  }
  if (cached && fs.existsSync(cached.filePath)) {
    console.log(`[audio] Serving from cache: ${cached.filePath}`);
    const stat = fs.statSync(cached.filePath);
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': 'audio/webm',
    });
    const stream = fs.createReadStream(cached.filePath);
    stream.on('error', (err) => {
      // Headers already sent; without this handler the error crashes the process.
      console.error(`[audio] stream error for ${videoId}:`, err);
      res.destroy();
    });
    stream.pipe(res);
    return;
  }

  console.log(`[audio] Not in cache, streaming via yt-dlp`);

  try {
    if (!ytDlpBin) ytDlpBin = findYtDlp();
  } catch (err: any) {
    console.error(`[audio] yt-dlp error: ${err.message}`);
    res.status(500).json({ error: err.message });
    return;
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;

  const ytdlp = spawn(ytDlpBin, [
    '-f', 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio',
    '-o', '-',
    url,
  ]);

  let headersSent = false;

  ytdlp.stdout.on('data', (data: Buffer) => {
    if (!headersSent) {
      res.setHeader('Content-Type', 'audio/webm');
      res.setHeader('Accept-Ranges', 'none');
      headersSent = true;
    }
    res.write(data);
  });

  ytdlp.stderr.on('data', (data: Buffer) => {
    // yt-dlp prints progress to stderr, ignore it
    console.log(`[yt-dlp stderr] ${data.toString().trim()}`);
  });

  ytdlp.on('close', (code) => {
    if (!headersSent && code !== 0) {
      console.error(`[audio] yt-dlp failed with code ${code}`);
      res.status(500).json({ error: 'Failed to stream audio' });
      return;
    }
    res.end();
  });

  req.on('close', () => {
    ytdlp.kill();
  });
});

export default router;
