import { useState } from 'react';
import { Award, Check, Coins, Lock, Play, Trophy } from 'lucide-react';
import { DailyPanel } from '../components/DailyPanel';
import { EnemyIcon } from '../components/Icons';
import { ShipPreview } from '../components/ShipPreview';
import { CHARACTERS, CHARACTER_IDS, SKINS } from '../game/characters';
import { DIFFICULTY, ENEMIES } from '../game/config';
import { formatDuration, formatNumber, formatTime } from '../lib/format';
import { href } from '../lib/router';
import { useSettings, type Difficulty } from '../lib/storage';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_TOTAL_REWARD,
  ENEMY_KINDS,
  achievementProgress,
  useProgress,
  type AchievementCategory,
} from '../lib/progress';

type Filter = 'All' | AchievementCategory;
const FILTERS: Filter[] = ['All', 'Combat', 'Survival', 'Mastery', 'Collection', 'Dedication'];

export default function Profile() {
  const p = useProgress();
  const settings = useSettings();
  const [filter, setFilter] = useState<Filter>('All');
  const { life, bests } = p;

  const unlocked = ACHIEVEMENTS.filter((a) => p.achievements[a.id]);
  const earned = unlocked.reduce((s, a) => s + a.reward, 0);
  const shown = ACHIEVEMENTS.filter((a) => filter === 'All' || a.category === filter)
    .map((a) => ({ a, got: !!p.achievements[a.id], prog: achievementProgress(a, p) }))
    .sort((x, y) => Number(x.got) - Number(y.got) || y.prog[0] / y.prog[1] - x.prog[0] / x.prog[1]);

  const maxKind = Math.max(1, ...ENEMY_KINDS.map((k) => life.killsByKind[k] ?? 0));
  const char = CHARACTERS[p.character];

  const BESTS: [string, string][] = [
    ['Best score', bests.score ? formatNumber(bests.score) : '—'],
    ['Highest wave', bests.wave ? String(bests.wave) : '—'],
    ['Longest run', bests.time ? formatTime(bests.time) : '—'],
    ['Most kills', bests.kills ? formatNumber(bests.kills) : '—'],
    ['Best combo', bests.combo ? String(bests.combo) : '—'],
    ['Most coins in a run', bests.coins ? formatNumber(bests.coins) : '—'],
  ];

  const LIFE: [string, string][] = [
    ['Runs played', formatNumber(life.runs)],
    ['Time survived', life.timePlayed ? formatDuration(life.timePlayed) : '0s'],
    ['Enemies destroyed', formatNumber(life.kills)],
    ['Overseers defeated', formatNumber(life.bossKills)],
    ['Total score', formatNumber(life.score)],
    ['Coins earned', formatNumber(life.coinsEarned)],
    ['Data shards', formatNumber(life.shards)],
    ['Power-ups', formatNumber(life.powerups)],
    ['Weapon crates', formatNumber(life.weapons)],
    ['Dashes', formatNumber(life.dashes)],
    ['Damage taken', formatNumber(life.damageTaken)],
    ['Average score', life.runs ? formatNumber(life.score / life.runs) : '—'],
  ];

  return (
    <div className="container narrow-page wide">
      <div className="page-head profile-head">
        <div>
          <p className="eyebrow">Pilot profile</p>
          <h1>{settings.playerName}</h1>
          <p>Your records, lifetime statistics, achievements and today’s challenges. Saved on this device.</p>
        </div>
        <a className="panel profile-ship" href={`${href('shop')}?tab=pilots`}>
          <ShipPreview character={p.character} skin={p.skin} size={84} />
          <span>
            <b>{char.name}</b>
            <small>{SKINS[p.skin].name}</small>
          </span>
        </a>
      </div>

      <DailyPanel />

      <section className="profile-section">
        <div className="section-title">
          <h2><Trophy size={20} /> Personal bests</h2>
        </div>
        <div className="stat-row bests">
          {BESTS.map(([label, value]) => (
            <div key={label} className="panel mini-stat"><span>{label}</span><b>{value}</b></div>
          ))}
        </div>
        <div className="split">
          <div className="panel table-card">
            <h3>Best score by difficulty</h3>
            <ul className="kv">
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <li key={d}>
                  <span className={`diff-tag ${d}`}>{DIFFICULTY[d].label}</span>
                  <b>{bests.scoreByDifficulty[d] ? formatNumber(bests.scoreByDifficulty[d]!) : '—'}</b>
                  <small>{bests.timeByDifficulty[d] ? formatTime(bests.timeByDifficulty[d]!) : ''}</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel table-card">
            <h3>Best score by pilot</h3>
            <ul className="kv">
              {CHARACTER_IDS.map((id) => (
                <li key={id} className={p.characters.includes(id) ? '' : 'faded'}>
                  <span>{CHARACTERS[id].name}</span>
                  <b>{bests.scoreByCharacter[id] ? formatNumber(bests.scoreByCharacter[id]!) : '—'}</b>
                  <small>{life.runsByCharacter[id] ? `${life.runsByCharacter[id]} run${life.runsByCharacter[id] === 1 ? '' : 's'}` : p.characters.includes(id) ? '' : 'Locked'}</small>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="profile-section">
        <div className="section-title">
          <h2>Lifetime statistics</h2>
        </div>
        <div className="stat-row life">
          {LIFE.map(([label, value]) => (
            <div key={label} className="panel mini-stat"><span>{label}</span><b>{value}</b></div>
          ))}
        </div>
        <div className="panel table-card">
          <h3>Enemies destroyed by type</h3>
          <ul className="kill-bars">
            {ENEMY_KINDS.map((k) => {
              const n = life.killsByKind[k] ?? 0;
              return (
                <li key={k} style={{ ['--accent' as string]: ENEMIES[k].color }}>
                  <EnemyIcon kind={k} size={28} />
                  <span className="kb-name">{ENEMIES[k].name}</span>
                  <span className="kb-bar"><span style={{ width: `${(n / maxKind) * 100}%` }} /></span>
                  <b>{formatNumber(n)}</b>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="profile-section" id="achievements">
        <div className="section-title">
          <h2><Award size={20} /> Achievements</h2>
          <span className="ach-summary">
            {unlocked.length} / {ACHIEVEMENTS.length} unlocked · <Coins size={14} /> {formatNumber(earned)} / {formatNumber(ACHIEVEMENT_TOTAL_REWARD)}
          </span>
        </div>
        <div className="ach-overall" aria-hidden="true"><span style={{ width: `${(unlocked.length / ACHIEVEMENTS.length) * 100}%` }} /></div>
        <div className="board-toolbar flush">
          <div className="segmented" role="tablist" aria-label="Achievement category">
            {FILTERS.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
        </div>
        <div className="ach-grid">
          {shown.map(({ a, got, prog: [cur, target] }) => (
            <article key={a.id} className={`panel ach ${got ? 'got' : ''}`}>
              <span className="ach-icon">{got ? <Award size={22} /> : <Lock size={18} />}</span>
              <div className="ach-body">
                <h3>{a.name}</h3>
                <p>{a.description}</p>
                {a.unlocks && <p className="ach-unlocks">Unlocks: {a.unlocks}</p>}
                {!got && (
                  <div className="ach-prog">
                    <span className="mini-bar"><span style={{ width: `${(cur / target) * 100}%` }} /></span>
                    <small>{formatNumber(cur)} / {formatNumber(target)}</small>
                  </div>
                )}
              </div>
              <span className="ach-reward">{got ? <Check size={16} /> : <><Coins size={13} /> {a.reward}</>}</span>
            </article>
          ))}
        </div>
      </section>

      <div className="cta panel">
        <h2>Keep climbing</h2>
        <p>Every run counts towards your stats, achievements and today’s challenges — even when you lose.</p>
        <a href={href('play')} className="btn btn-primary btn-xl"><Play size={22} fill="currentColor" /> PLAY</a>
      </div>
    </div>
  );
}
