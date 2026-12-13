// POST /api/start -> { token }: a signed, timestamped game session that /api/score requires.
import { issueToken } from './_lib.mjs';

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  return res.status(200).json({ token: issueToken() });
}
