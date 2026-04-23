import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { createServer } from 'http';
import audioRouter from './routes/audio';
import cacheRouter from './routes/cache';
import { setPublisher } from './library';
import { start as startWsClient, sendLibraryUpdate } from './wsClient';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/audio', audioRouter);
app.use('/api/cache', cacheRouter);

const publicPath = path.join(__dirname, '../../public');
app.use(express.static(publicPath));
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicPath, 'index.html'));
});

const server = createServer(app);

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
