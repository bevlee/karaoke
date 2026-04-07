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

router.get('/', async (req: Request, res: Response) => {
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

  const ytdlp = spawn(ytDlpBin, [
    '-f', 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio',
    '--get-url',
    url,
  ]);

  let streamUrl = '';
  let errorOutput = '';

  ytdlp.stdout.on('data', (data: Buffer) => {
    streamUrl += data.toString().trim();
  });

  ytdlp.stderr.on('data', (data: Buffer) => {
    errorOutput += data.toString();
  });

  ytdlp.on('close', (code) => {
    if (code !== 0 || !streamUrl) {
      console.error('yt-dlp error:', errorOutput);
      res.status(500).json({ error: 'Failed to extract audio URL. Make sure yt-dlp is installed and up to date.' });
      return;
    }

    res.json({ url: streamUrl });
  });
});

export default router;
