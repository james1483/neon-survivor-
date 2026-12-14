import { useEffect, useState } from 'react';
import { Crown, Globe, Info, Laptop, Play, RefreshCw, Trash2, Trophy } from 'lucide-react';
import { DIFFICULTY } from '../game/config';
import { formatDate, formatDuration, formatNumber, formatTime } from '../lib/format';
import { href } from '../lib/router';
import { clearLeaderboard, useRecords, type Difficulty } from '../lib/storage';
import { fetchWorldSummary, fetchWorldTop, type WorldScore, type WorldSummary } from '../lib/world';

type Filter = 'all' | Difficulty;
const FILTERS: Filter[] = ['all', 'easy', 'normal', 'hard', 'nightmare'];

export default function Leaderboard() {
  const records = useRecords();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState(false);
  const [scope, setScope] = useState<'world' | 'device'>('world');
  const [world, setWorld] = useState<{ key: string; rows: WorldScore[] } | { key: string; error: true } | null>(null);
  const [summary, setSummary] = useState<WorldSummary | null>(null);
  const [reloads, setReloads] = useState(0);
  const worldKey = `${filter}:${reloads}`;

  useEffect(() => {
    if (scope !== 'world') return;
    let live = true;
    fetchWorldTop(filter).then(
      (rows) => live && setWorld({ key: worldKey, rows }),
      () => live && setWorld({ key: worldKey, error: true }),
    );
    fetchWorldSummary().then((v) => live && setSummary(v), () => undefined);
    return () => { live = false; };
  }, [scope, filter, worldKey]);

  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirming]);

  const deviceRows = records.scores.filter((s) => filter === 'all' || s.difficulty === filter).slice(0, 10);
  const { stats, best } = records;
  const worldReady = world && world.key === worldKey ? world : null;
  const worldRows = worldReady && 'rows' in worldReady ? worldReady.rows : [];
  const shown: { id: string; name: string; score: number; wave: number; time: number; kills: number; difficulty: Difficulty; date: number }[] =
    scope === 'world' ? worldRows.map((r) => ({ ...r, date: Date.parse(r.created_at) })) : deviceRows;
  const worldLoading = scope === 'world' && !worldReady;
  const worldError = worldReady && 'error' in worldReady;

  return (
    <div className="container narrow-page">
      <div className="page-head">
        <p className="eyebrow">Hall of survivors</p>
        <h1>Leaderboard</h1>
        <p>{scope === 'world' ? 'The best runs from every player, everywhere.' : 'The top ten runs recorded in this browser.'}</p>
      </div>

      <div className="scope-tabs" role="tablist" aria-label="Leaderboard scope">
        <button type="button" role="tab" aria-selected={scope === 'world'} className={scope === 'world' ? 'active' : ''} onClick={() => setScope('world')}>
          <Globe size={18} /> World
        </button>
        <button type="button" role="tab" aria-selected={scope === 'device'} className={scope === 'device' ? 'active' : ''} onClick={() => setScope('device')}>
          <Laptop size={18} /> This device
        </button>
      </div>

      {scope === 'world' ? (
        <div className="notice panel">
          <Globe size={20} />
          <p>
            <strong>This is the world leaderboard.</strong> Every finished run is sent online, so you can see how you rank
            against everyone who has played. Scores are shown with the name chosen when they were set — only name, score,
            wave, time, kills and difficulty are shared.
          </p>
        </div>
      ) : (
        <div className="notice panel">
          <Info size={20} />
          <p>
            <strong>This is your local leaderboard.</strong> These runs are saved only on this device, in your browser’s
            storage, and clearing your browser data will remove them. Switch to <strong>World</strong> to see everyone.
          </p>
        </div>
      )}

      {scope === 'world' ? (
        <div className="stat-row">
          <div className="panel mini-stat"><span>World record</span><b className="glow-cyan">{worldRows[0] ? formatNumber(worldRows[0].score) : '—'}</b></div>
          <div className="panel mini-stat"><span>Record holder</span><b>{worldRows[0]?.name ?? '—'}</b></div>
          <div className="panel mini-stat"><span>Players</span><b>{summary ? formatNumber(summary.players) : '—'}</b></div>
          <div className="panel mini-stat"><span>Runs played</span><b>{summary ? formatNumber(summary.runs) : '—'}</b></div>
          <div className="panel mini-stat"><span>Your best</span><b>{best ? formatNumber(best.score) : '—'}</b></div>
        </div>
      ) : (
        <div className="stat-row">
          <div className="panel mini-stat"><span>Personal best</span><b className="glow-cyan">{best ? formatNumber(best.score) : '—'}</b></div>
          <div className="panel mini-stat"><span>Runs played</span><b>{formatNumber(stats.gamesPlayed)}</b></div>
          <div className="panel mini-stat"><span>Best wave</span><b>{stats.bestWave || '—'}</b></div>
          <div className="panel mini-stat"><span>Total time</span><b>{formatDuration(stats.totalTime)}</b></div>
          <div className="panel mini-stat"><span>Enemies destroyed</span><b>{formatNumber(stats.totalKills)}</b></div>
        </div>
      )}

      <div className="board panel">
        <div className="board-toolbar">
          <div className="segmented" role="tablist" aria-label="Filter by difficulty">
            {FILTERS.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                {f === 'all' ? 'All' : DIFFICULTY[f].label}
              </button>
            ))}
          </div>
        </div>

        {scope === 'world' && worldLoading ? (
          <div className="empty"><RefreshCw size={36} className="spin" /><h3>Loading world scores…</h3></div>
        ) : scope === 'world' && worldError ? (
          <div className="empty">
            <Globe size={40} />
            <h3>Couldn’t reach the world board</h3>
            <p>Check your connection and try again. Your own scores are still saved on this device.</p>
            <button type="button" className="btn btn-primary" onClick={() => setReloads((n) => n + 1)}><RefreshCw size={18} /> Try again</button>
          </div>
        ) : shown.length === 0 ? (
          <div className="empty">
            <Trophy size={40} />
            <h3>{scope === 'world' ? 'No world scores yet' : 'No scores yet'}{filter !== 'all' ? ` on ${DIFFICULTY[filter].label}` : ''}</h3>
            <p>Finish a run and it will appear here automatically.</p>
            <a className="btn btn-primary" href={href('play')}><Play size={18} fill="currentColor" /> Play now</a>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="score-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Player</th>
                  <th scope="col" className="num">Score</th>
                  <th scope="col" className="num">Wave</th>
                  <th scope="col" className="num hide-sm">Time</th>
                  <th scope="col" className="num hide-sm">Kills</th>
                  <th scope="col" className="hide-xs">Difficulty</th>
                  <th scope="col" className="hide-sm">Date</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s, i) => (
                  <tr key={s.id} className={scope === 'device' && best?.id === s.id ? 'is-best' : ''}>
                    <td><span className={`rank rank-${i + 1}`}>{i + 1}</span></td>
                    <td className="player">{scope === 'world' && i === 0 && <Crown size={15} className="crown" />}{s.name}{scope === 'device' && best?.id === s.id && <span className="pb-tag">PB</span>}</td>
                    <td className="num score">{formatNumber(s.score)}</td>
                    <td className="num">{s.wave}</td>
                    <td className="num hide-sm">{formatTime(s.time)}</td>
                    <td className="num hide-sm">{formatNumber(s.kills)}</td>
                    <td className="hide-xs"><span className={`diff-tag ${s.difficulty}`}>{DIFFICULTY[s.difficulty].label}</span></td>
                    <td className="hide-sm muted">{formatDate(s.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {scope === 'device' && records.scores.length > 0 && (
        <div className="board-footer">
          <button
            type="button"
            className={`btn ${confirming ? 'btn-danger' : 'btn-ghost'}`}
            onClick={() => {
              if (confirming) {
                clearLeaderboard();
                setConfirming(false);
              } else setConfirming(true);
            }}
          >
            <Trash2 size={18} /> {confirming ? 'Click again to confirm' : 'Clear leaderboard'}
          </button>
          <p className="muted small">Clearing removes the score list. Your personal best and lifetime stats are kept.</p>
        </div>
      )}
    </div>
  );
}
