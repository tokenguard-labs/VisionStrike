// POST /api/score  body: { name, score, wave } -> adds the score to the Vercel Blob top 10
import { hasToken, clean, addScore, maxScore } from './_lib.mjs';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!hasToken()) return res.status(200).json({ ok: false, online: false });  // offline: local only

  const entry = clean(req.body || {});
  if (entry.score <= 0) return res.status(200).json({ ok: true, online: true });  // nothing to record

  // Reject scores that can't be reached by the wave the game ended on.
  if (entry.wave < 1 || entry.score > maxScore(entry.wave)) {
    return res.status(422).json({ error: 'Score rejected' });
  }

  if (!(await addScore(entry))) return res.status(503).json({ error: 'Leaderboard storage unavailable' });
  return res.status(200).json({ ok: true, online: true });
}
