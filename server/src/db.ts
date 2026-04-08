import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const cacheDir = path.join(__dirname, '..', 'cache');
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}

const dbPath = path.join(cacheDir, 'library.db');
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS songs (
    videoId TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    channel TEXT NOT NULL,
    duration TEXT,
    fileSize INTEGER,
    filePath TEXT NOT NULL,
    thumbnailUrl TEXT,
    downloadedAt TEXT NOT NULL
  )
`);

export interface CachedSong {
  videoId: string;
  title: string;
  channel: string;
  duration: string | null;
  fileSize: number | null;
  filePath: string;
  thumbnailUrl: string | null;
  downloadedAt: string;
}

export const songQueries = {
  getAll: db.prepare<[], CachedSong>('SELECT * FROM songs ORDER BY downloadedAt DESC'),

  search: db.prepare<[string, string], CachedSong>(
    "SELECT * FROM songs WHERE title LIKE ? OR channel LIKE ? ORDER BY downloadedAt DESC"
  ),

  getById: db.prepare<[string], CachedSong>('SELECT * FROM songs WHERE videoId = ?'),

  insert: db.prepare<[CachedSong], void>(`
    INSERT OR REPLACE INTO songs (videoId, title, channel, duration, fileSize, filePath, thumbnailUrl, downloadedAt)
    VALUES (@videoId, @title, @channel, @duration, @fileSize, @filePath, @thumbnailUrl, @downloadedAt)
  `),

  delete: db.prepare<[string], void>('DELETE FROM songs WHERE videoId = ?'),
};

export default db;
