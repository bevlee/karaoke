import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { createServer } from 'http';
import { spawnSync } from 'child_process';
import searchRouter from './routes/search';
import audioRouter from './routes/audio';
import cacheRouter from './routes/cache';
import { setupWebSocket } from './ws';

dotenv.config();

if (!process.env.YOUTUBE_API_KEY) {
  console.error('Error: YOUTUBE_API_KEY environment variable is required but not set.');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors({ origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173' }));
app.use(express.json());

app.get('/health', (_req, res) => {
  let ytdlpOk = false;
  const ytdlpPaths = ['yt-dlp', '/usr/local/bin/yt-dlp', '/opt/homebrew/bin/yt-dlp'];
  for (const bin of ytdlpPaths) {
    const result = spawnSync(bin, ['--version'], { timeout: 3000 });
    if (result.status === 0) { ytdlpOk = true; break; }
  }

  const apiKeyOk = Boolean(process.env.YOUTUBE_API_KEY);
  res.json({
    status: ytdlpOk && apiKeyOk ? 'ok' : 'degraded',
    checks: { ytdlp: ytdlpOk, apiKey: apiKeyOk },
  });
});

app.use('/api/search', searchRouter);
app.use('/api/audio', audioRouter);
app.use('/api/cache', cacheRouter);

// Static file serving for production (Docker)
const publicPath = path.join(__dirname, '../../public');
app.use(express.static(publicPath));
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicPath, 'index.html'));
});

const server = createServer(app);
setupWebSocket(server);

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
