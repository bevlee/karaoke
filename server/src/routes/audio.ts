import { Router, Request, Response } from 'express';
import { spawn, spawnSync } from 'child_process';

const router = Router();

// Find yt-dlp binary — check common install locations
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

// Stream audio through the server to avoid CORS issues
router.get('/stream', async (req: Request, res: Response) => {
  const { videoId } = req.query;
  if (!videoId || typeof videoId !== 'string') {
    res.status(400).json({ error: 'Missing videoId' });
    return;
  }

  try {
    if (!ytDlpBin) ytDlpBin = findYtDlp();
  } catch (err: any) {
    res.status(500).json({ error: err.message });
    return;
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;

  // Use yt-dlp to pipe audio directly to stdout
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

  ytdlp.stderr.on('data', () => {
    // yt-dlp prints progress to stderr, ignore it
  });

  ytdlp.on('close', (code) => {
    if (!headersSent && code !== 0) {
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
