import { useEffect, useState } from 'react';
import { CalendarClock, Check, Coins, Flame } from 'lucide-react';
import { formatNumber } from '../lib/format';
import { DAILY_BONUS, STREAK_CAP, STREAK_STEP, dailyStatus, msUntilReset, streakAlive, useProgress } from '../lib/progress';

function useResetCountdown(): string {
  const [ms, setMs] = useState(msUntilReset);
  useEffect(() => {
    const t = window.setInterval(() => setMs(msUntilReset()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Today's three daily challenges with progress, rewards and streak. */
export function DailyPanel({ compact = false }: { compact?: boolean }) {
  const progress = useProgress();
  const reset = useResetCountdown();
  const list = dailyStatus(progress);
  const streak = streakAlive(progress);
  const doneCount = list.filter((d) => d.done).length;
  const nextBonus = DAILY_BONUS + STREAK_STEP * Math.min(streak, STREAK_CAP);

  return (
    <section className={`panel daily ${compact ? 'compact' : ''}`} aria-label="Daily challenges">
      <header className="daily-head">
        <div>
          <p className="eyebrow"><CalendarClock size={14} /> Daily challenges</p>
          {!compact && <h2>{doneCount === 3 ? 'All done for today' : `${doneCount} of 3 complete`}</h2>}
        </div>
        <div className="daily-meta">
          <span className={`streak ${streak > 0 ? 'on' : ''}`} title="Days in a row with all three challenges complete">
            <Flame size={15} /> {streak} day streak
          </span>
          <span className="reset">New in {reset}</span>
        </div>
      </header>
      <ul className="daily-list">
        {list.map(({ challenge: c, progress: v, done }) => (
          <li key={c.id} className={done ? 'done' : ''}>
            <span className={`tier tier-${c.slot}`}>{c.tier}</span>
            <div className="daily-main">
              <span className="daily-label">{c.label}</span>
              <span className="mini-bar"><span style={{ width: `${Math.min(100, (v / c.target) * 100)}%` }} /></span>
              <span className="daily-count">
                {c.scope === 'run' ? 'Best today: ' : ''}
                {c.id.startsWith('time') || c.id.startsWith('hard') ? `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}` : formatNumber(v)}
                {' / '}
                {c.id.startsWith('time') || c.id.startsWith('hard') ? `${Math.floor(c.target / 60)}:${String(c.target % 60).padStart(2, '0')}` : formatNumber(c.target)}
              </span>
            </div>
            <span className="daily-reward">{done ? <Check size={16} /> : <><Coins size={14} /> {c.reward}</>}</span>
          </li>
        ))}
      </ul>
      <p className="daily-foot">
        {progress.daily.bonus
          ? 'Completion bonus collected. Come back tomorrow to keep your streak going.'
          : <>Complete all three for a <b>+{nextBonus}</b> coin bonus{streak > 0 ? ' (streak boosted)' : ''}.</>}
      </p>
    </section>
  );
}
