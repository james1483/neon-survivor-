/*
 * World leaderboard — talks to a small Supabase database over its public REST API.
 * The URL and publishable key below are SAFE to ship in a website: they can only
 * read scores and call the checked `submit_score` function (see README).
 */
import type { Difficulty, RunResult } from './storage';

const URL = 'https://cwmyghdmlwzuovezidph.supabase.co';
const KEY = 'sb_publishable_QVJroOQJsYauqJLpetv3RA_YSgUbw_y';
const CLIENT_KEY = 'neon-survivor.client.v1';

export interface WorldScore {
  id: string;
  name: string;
  score: number;
  wave: number;
  time: number;
  kills: number;
  difficulty: Difficulty;
  created_at: string;
}
export interface WorldSummary { runs: number; players: number }

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id || id.length < 8) {
      id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return `anon-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(`${URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) }, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Send a finished run to the world board. Never throws — the game must work offline. */
export async function submitWorldScore(name: string, run: RunResult): Promise<boolean> {
  if (run.score < 1 || run.time < 5) return false;
  try {
    return await call<boolean>('rpc/submit_score', {
      method: 'POST',
      body: JSON.stringify({
        p_client_id: clientId(),
        p_name: name,
        p_score: Math.round(run.score),
        p_wave: Math.max(1, Math.round(run.wave)),
        p_time: Math.round(run.time),
        p_kills: Math.round(run.kills),
        p_difficulty: run.difficulty,
      }),
    });
  } catch {
    return false;
  }
}

export async function fetchWorldTop(difficulty: Difficulty | 'all', limit = 50): Promise<WorldScore[]> {
  const diff = difficulty === 'all' ? '' : `&difficulty=eq.${difficulty}`;
  return call<WorldScore[]>(`world_scores?select=id,name,score,wave,time,kills,difficulty,created_at&order=score.desc,created_at.asc&limit=${limit}${diff}`);
}

export async function fetchWorldSummary(): Promise<WorldSummary> {
  return call<WorldSummary>('rpc/world_summary', { method: 'POST', body: '{}' });
}
