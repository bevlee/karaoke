import { Router, Request, Response } from 'express';
import { spawn } from 'child_process';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const { videoId } = req.query;
  if (!videoId || typeof videoId !== 'string') {
    res.status(400).json({ error: 'Missing videoId' });
    return;
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;

  const ytdlp = spawn('yt-dlp', [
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
      res.status(500).json({ error: 'Failed to extract audio URL' });
      return;
    }

    res.json({ url: streamUrl });
  });
});

export default router;
