// GET /api/leaderboard -> { hand: [...top10], mouse: [...top10], online: bool }
import { hasToken, readBoard, top10 } from './_lib.mjs';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  // Cache at Vercel's edge: a traffic spike costs at most one Blob read per 30 s per region.
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
  if (!hasToken()) {
    return res.status(200).json({ hand: [], mouse: [], online: false });   // frontend uses localStorage
  }
  const board = await readBoard();
  if (board === null) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'Leaderboard storage unavailable' });
  }
  return res.status(200).json({ hand: top10(board, 'hand'), mouse: top10(board, 'mouse'), online: true });
}
