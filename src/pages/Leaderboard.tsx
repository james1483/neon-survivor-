import { useEffect, useState } from 'react';
import { Info, Play, Trash2, Trophy } from 'lucide-react';
import { DIFFICULTY } from '../game/config';
import { formatDate, formatDuration, formatNumber, formatTime } from '../lib/format';
import { href } from '../lib/router';
import { clearLeaderboard, useRecords, type Difficulty } from '../lib/storage';

type Filter = 'all' | Difficulty;
const FILTERS: Filter[] = ['all', 'easy', 'normal', 'hard', 'nightmare'];

export default function Leaderboard() {
  const records = useRecords();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirming]);

  const rows = records.scores.filter((s) => filter === 'all' || s.difficulty === filter).slice(0, 10);
  const { stats, best } = records;

  return (
    <div className="container narrow-page">
      <div className="page-head">
        <p className="eyebrow">Hall of survivors</p>
        <h1>Leaderboard</h1>
        <p>The top ten runs recorded in this browser.</p>
      </div>

      <div className="notice panel">
        <Info size={20} />
        <p>
          <strong>This is a local leaderboard.</strong> Scores are saved only on this device, in your browser’s storage.
          They are not uploaded or shared online, and clearing your browser data will remove them. Each device or
          browser keeps its own leaderboard.
        </p>
      </div>

      <div className="stat-row">
        <div className="panel mini-stat"><span>Personal best</span><b className="glow-cyan">{best ? formatNumber(best.score) : '—'}</b></div>
        <div className="panel mini-stat"><span>Runs played</span><b>{formatNumber(stats.gamesPlayed)}</b></div>
        <div className="panel mini-stat"><span>Best wave</span><b>{stats.bestWave || '—'}</b></div>
        <div className="panel mini-stat"><span>Total time</span><b>{formatDuration(stats.totalTime)}</b></div>
        <div className="panel mini-stat"><span>Enemies destroyed</span><b>{formatNumber(stats.totalKills)}</b></div>
      </div>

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

        {rows.length === 0 ? (
          <div className="empty">
            <Trophy size={40} />
            <h3>No scores yet{filter !== 'all' ? ` on ${DIFFICULTY[filter].label}` : ''}</h3>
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
                {rows.map((s, i) => (
                  <tr key={s.id} className={best?.id === s.id ? 'is-best' : ''}>
                    <td><span className={`rank rank-${i + 1}`}>{i + 1}</span></td>
                    <td className="player">{s.name}{best?.id === s.id && <span className="pb-tag">PB</span>}</td>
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

      {records.scores.length > 0 && (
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
