import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { createServer } from 'http';
import searchRouter from './routes/search';
import { setupWebSocket } from './ws';

dotenv.config();

if (!process.env.YOUTUBE_API_KEY) {
  console.error('Error: YOUTUBE_API_KEY environment variable is required but not set.');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', apiKey: Boolean(process.env.YOUTUBE_API_KEY) });
});

app.use('/api/search', searchRouter);

const publicPath = path.join(__dirname, '../public');
app.use(express.static(publicPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(publicPath, 'index.html'));
});

const server = createServer(app);
setupWebSocket(server);

server.listen(PORT, () => {
  console.log(`State service running on http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
