// Shared leaderboard helpers for the Vercel Blob-backed top 10.
import { head, put, BlobNotFoundError } from '@vercel/blob';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const FILE = 'leaderboard.json';

export function hasToken() {
  return !!process.env.BLOB_READ_WRITE_TOKEN;
}

/* ----------------------------- Names ----------------------------- */
// Basic filter so the public board stays clean. Matched against the name with
// spaces/underscores/dashes removed and common digit-for-letter swaps undone.
const BLOCKED = [
  'fuck', 'shit', 'cunt', 'bitch', 'dick', 'cock', 'pussy', 'penis', 'vagina', 'whore', 'slut',
  'asshole', 'bastard', 'porn', 'rape', 'nazi', 'hitler', 'nigg', 'fag', 'retard', 'twat', 'wank',
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

function isBlocked(name) {
  const flat = name.toLowerCase().replace(/[ _-]/g, '').replace(/[0-9]/g, d => LEET[d] || d);
  return BLOCKED.some(w => flat.includes(w));
}

export function clean(entry) {
  let name = String(entry?.name || 'PLAYER').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').trim().slice(0, 12) || 'PLAYER';
  if (isBlocked(name)) name = 'PLAYER';
  const score = Math.min(1_000_000, Math.max(0, Math.floor(+entry?.score || 0)));
  const wave = Math.min(999, Math.max(0, Math.floor(+entry?.wave || 0)));
  return { name, score, wave };
}

/* --------------------- Score plausibility checks --------------------- */
// Mirrors the game rules in game.js: wave w spawns 5 + 3w zombies; the best kill is worth
// 150 (wave 1, normal + headshot), 200 (runners from wave 2) or 350 (tanks from wave 4);
// clearing wave w adds a 50 * w bonus.
const bestKill = w => (w >= 4 ? 350 : w >= 2 ? 200 : 150);

/** Highest score possible when the game ends during `wave`. */
export function maxScore(wave) {
  let s = 0;
  for (let w = 1; w <= wave; w++) s += (5 + 3 * w) * bestKill(w) + (w < wave ? 50 * w : 0);
  return s;
}

/** Fastest possible time (seconds) to reach `wave`, with a 20% safety margin. */
export function minSeconds(wave) {
  let s = 0;
  for (let w = 1; w < wave; w++) {
    const spawnGap = Math.max(0.5, 1.9 - w * 0.12) * 0.7;   // shortest random spawn interval
    s += ((4 + 3 * w) * spawnGap + 3.2) * 0.8;              // spawns + 3.2 s wave-clear pause
  }
  return s;
}

/* -------------------------- Session tokens -------------------------- */
// /api/start hands out a signed, timestamped token when a game starts; /api/score
// requires it, so a submitted score must come with a real elapsed play time.
const MAX_SESSION_MS = 6 * 60 * 60 * 1000;
const secret = () => process.env.SCORE_SECRET || process.env.BLOB_READ_WRITE_TOKEN || '';
const sign = data => createHmac('sha256', secret()).update(data).digest('base64url');

export function issueToken() {
  const data = `${Date.now()}.${randomBytes(9).toString('base64url')}`;
  return `${data}.${sign(data)}`;
}

/** Seconds since the token was issued, or null if it is missing, forged or expired. */
export function tokenAge(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  const given = Buffer.from(parts[2]), expected = Buffer.from(sign(data));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const age = Date.now() - Number(parts[0]);
  return age >= 0 && age <= MAX_SESSION_MS ? age / 1000 : null;
}

/* ----------------------------- Storage ----------------------------- */
// One small leaderboard.json holds the top 10. Free-plan Blob quotas are tight (10k reads,
// 2k writes a month, then Blob is locked for 30 days), so reads are cached at the edge by
// /api/leaderboard and writes only happen for scores that make the top 10.

/** Current top-10 array ([] before the first score), or null on a storage error. */
export async function readBoard() {
  if (!hasToken()) return null;                    // caller falls back (e.g. local dev)
  try {
    const meta = await head(FILE);
    const res = await fetch(`${meta.url}?v=${Date.now()}`);   // bust the Blob CDN cache
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (e) {
    if (e instanceof BlobNotFoundError || e?.name === 'BlobNotFoundError') return [];  // first run: no blob yet
    console.error('blob read failed', e);
    return null;                                   // storage error -> caller decides
  }
}

export function top10(board) {
  return [...board].sort((a, b) => b.score - a.score).slice(0, 10);
}

const makesTop10 = (board, score) => board.length < 10 || score > Math.min(...board.map(e => e.score));

/** Add a score. Returns true when saved (or when it doesn't make the top 10), false on a storage error. */
export async function addScore(entry) {
  const board = await readBoard();
  if (board === null) return false;
  if (!makesTop10(board, entry.score)) return true;   // no write needed: saves the write quota
  try {
    await put(FILE, JSON.stringify(top10([...board, entry])), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });
    return true;
  } catch (e) {
    console.error('blob write failed', e);
    return false;
  }
}
