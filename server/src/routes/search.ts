import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const { q } = req.query;
  if (!q || typeof q !== 'string') {
    res.status(400).json({ error: 'Missing query parameter q' });
    return;
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'YouTube API key not configured' });
    return;
  }

  try {
    const response = await axios.get(
      'https://www.googleapis.com/youtube/v3/search',
      {
        params: {
          part: 'snippet',
          q,
          type: 'video',
          maxResults: 12,
          key: apiKey,
        },
      }
    );

    const items = response.data.items.map((item: any) => ({
      videoId: item.id.videoId,
      title: item.snippet.title,
      channel: item.snippet.channelTitle,
      thumbnail: item.snippet.thumbnails.medium.url,
    }));

    res.json({ items });
  } catch (err: any) {
    const status = err.response?.status || 500;
    const message = err.response?.data?.error?.message || 'Search failed';
    res.status(status).json({ error: message });
  }
});

export default router;
