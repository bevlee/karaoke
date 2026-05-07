import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { createServer } from 'http';
import { spawnSync } from 'child_process';
import audioRouter from './routes/audio';
import cacheRouter from './routes/cache';
import { setPublisher } from './library';
import { start as startWsClient, sendLibraryUpdate } from './wsClient';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3002;

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  const ytdlpPaths = ['yt-dlp', '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', `${process.env.HOME}/.local/bin/yt-dlp`];
  let ytdlpOk = false;
  for (const bin of ytdlpPaths) {
    const result = spawnSync(bin, ['--version'], { timeout: 3000 });
    if (result.status === 0) { ytdlpOk = true; break; }
  }
  res.json({ status: ytdlpOk ? 'ok' : 'degraded', checks: { ytdlp: ytdlpOk } });
});

app.use('/api/audio', audioRouter);
app.use('/api/cache', cacheRouter);

const publicPath = path.join(__dirname, '../public');
app.use(express.static(publicPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(publicPath, 'index.html'));
});

const server = createServer(app);

app.use((err: any, _req: any, res: any, _next: any) => {
  console.error('[error] Unhandled error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mac server running on http://127.0.0.1:${PORT}`);
  setPublisher(sendLibraryUpdate);
  startWsClient();
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
