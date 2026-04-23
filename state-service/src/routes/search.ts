import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

interface YouTubeSearchItem {
  id: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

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

    const items = (response.data.items as YouTubeSearchItem[])
      .map((item) => {
        const videoId = item.id?.videoId;
        if (!videoId) return null;
        const snippet = item.snippet ?? {};
        return {
          videoId,
          title: snippet.title ?? 'Unknown title',
          channel: snippet.channelTitle ?? 'Unknown channel',
          thumbnail: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? '',
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    res.json({ items });
  } catch (err: unknown) {
    if (axios.isAxiosError(err)) {
      const status = err.response?.status ?? 500;
      const message = (err.response?.data as { error?: { message?: string } })?.error?.message ?? 'Search failed';
      res.status(status).json({ error: message });
    } else {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  }
});

export default router;
