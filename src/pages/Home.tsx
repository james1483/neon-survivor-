import { Award, Coins, Crosshair, Gamepad2, Layers, Music, Play, Smartphone, Sparkles, Trophy, Users, Zap } from 'lucide-react';
import { DailyPanel } from '../components/DailyPanel';
import { ShipPreview } from '../components/ShipPreview';
import { CHARACTERS } from '../game/characters';
import { ACHIEVEMENTS, useProgress } from '../lib/progress';
import { EnemyIcon, PowerIcon } from '../components/Icons';
import { DIFFICULTY, ENEMIES, POWERS, type EnemyKind, type PowerKind } from '../game/config';
import { formatNumber, formatTime } from '../lib/format';
import { href } from '../lib/router';
import { useRecords, useSettings, useWallet } from '../lib/storage';

const FEATURES = [
  { icon: Layers, title: 'Endless escalating waves', text: 'Every 30 seconds a new wave hits harder. Every fifth wave, a boss arrives.' },
  { icon: Crosshair, title: 'Auto-targeting blaster', text: 'Your weapon locks onto the nearest threat, so you can focus on movement and positioning.' },
  { icon: Zap, title: 'Dash through danger', text: 'A short burst of speed with brief invulnerability. Time it right to slip through a swarm.' },
  { icon: Sparkles, title: 'Weapons & power-ups', text: 'Five special weapons, including a piercing railgun that one-shots almost anything, plus shields, time warp, orbit blades and more.' },
  { icon: Coins, title: 'Earn coins, buy upgrades', text: 'Every run pays out coins — even when you lose. Spend them on permanent upgrades: more health, faster fire, longer reach and more.' },
  { icon: Users, title: 'Pilots & ship skins', text: 'Unlock six pilots with their own ships and playstyles, from the glass-cannon Striker to the tri-barrel Tempest, plus eight neon skins.' },
  { icon: Award, title: 'Achievements & daily challenges', text: 'Thirty-two achievements and three fresh challenges every day, each paying bonus coins. Keep a streak going for extra rewards.' },
  { icon: Music, title: 'Live synthwave soundtrack', text: 'Music and sound effects are synthesised in real time and intensify as the waves climb.' },
  { icon: Smartphone, title: 'Plays on any device', text: 'Keyboard on desktop, a virtual joystick and dash button on phones and tablets.' },
  { icon: Trophy, title: 'Leaderboard & records', text: 'Compete on a world leaderboard, see who is number one, and keep your personal best — across four difficulty levels.' },
];

export default function Home() {
  const records = useRecords();
  const settings = useSettings();
  const wallet = useWallet();
  const best = records.best;
  const progress = useProgress();
  const achCount = ACHIEVEMENTS.filter((a) => progress.achievements[a.id]).length;

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <>
      <section className="hero container">
        <p className="eyebrow">
          <span className="pulse-dot" /> Free browser arcade game · No download · No sign-up
        </p>
        <h1 className="hero-title" aria-label="Neon Survivor">
          <span className="hero-neon" data-text="NEON">NEON</span>
          <span className="hero-survivor" data-text="SURVIVOR">SURVIVOR</span>
        </h1>
        <p className="hero-lead">
          You are the last light in a collapsing grid. Weave through endless waves of hostile machines, grab power-ups,
          chain combos and see how long you can stay alive.
        </p>
        <div className="hero-actions">
          <a href={href('play')} className="btn btn-primary btn-xl">
            <Play size={22} fill="currentColor" /> PLAY NOW
          </a>
          <button type="button" className="btn btn-ghost btn-xl" onClick={() => scrollTo('how-to-play')}>
            How to play
          </button>
        </div>

        <div className="hero-stats panel">
          <div className="stat">
            <span className="stat-label">Personal best</span>
            <span className="stat-value glow-cyan">{best ? formatNumber(best.score) : '—'}</span>
            <span className="stat-sub">{best ? `Wave ${best.wave} · ${formatTime(best.time)} · ${DIFFICULTY[best.difficulty].label}` : 'Play a run to set your record'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Best wave</span>
            <span className="stat-value">{records.stats.bestWave || '—'}</span>
            <span className="stat-sub">Highest wave reached</span>
          </div>
          <div className="stat">
            <span className="stat-label">Runs played</span>
            <span className="stat-value">{formatNumber(records.stats.gamesPlayed)}</span>
            <span className="stat-sub">Playing as {settings.playerName}</span>
          </div>
          <a className="stat stat-link" href={href('shop')}>
            <span className="stat-label">Coins</span>
            <span className="stat-value glow-gold">{formatNumber(wallet.credits)}</span>
            <span className="stat-sub">Spend them in the Hangar →</span>
          </a>
        </div>
      </section>

      <section className="section container home-progress">
        <DailyPanel />
        <div className="home-side">
          <a className="panel side-card" href={`${href('shop')}?tab=pilots`}>
            <ShipPreview character={progress.character} skin={progress.skin} size={76} />
            <span>
              <small>Your pilot</small>
              <b>{CHARACTERS[progress.character].name}</b>
              <em>{progress.characters.length} of {Object.keys(CHARACTERS).length} unlocked · Visit the Hangar →</em>
            </span>
          </a>
          <a className="panel side-card" href={href('profile')}>
            <span className="side-icon"><Award size={26} /></span>
            <span>
              <small>Achievements</small>
              <b>{achCount} / {ACHIEVEMENTS.length}</b>
              <em>Records, stats and rewards in your Profile →</em>
            </span>
          </a>
        </div>
      </section>

      <section id="how-to-play" className="section container">
        <div className="section-head">
          <p className="eyebrow">Briefing</p>
          <h2>How to play</h2>
          <p>Runs last as long as you do. It takes seconds to learn — and a lot longer to master.</p>
        </div>
        <ol className="steps">
          <li className="panel step">
            <span className="step-num">01</span>
            <h3>Move</h3>
            <p>Keep moving. Enemies spawn from every edge of the arena and close in on you.</p>
          </li>
          <li className="panel step">
            <span className="step-num">02</span>
            <h3>Shoot automatically</h3>
            <p>Your blaster fires at the nearest enemy on its own. Your job is staying in a good position.</p>
          </li>
          <li className="panel step">
            <span className="step-num">03</span>
            <h3>Dash</h3>
            <p>Dash to burst through gaps. You can’t be hit while dashing. It recharges in about two seconds.</p>
          </li>
          <li className="panel step">
            <span className="step-num">04</span>
            <h3>Collect & combo</h3>
            <p>Grab cyan data shards and glowing power-up orbs. Chain kills to raise your multiplier, and bank coins for upgrades, pilots and skins.</p>
          </li>
        </ol>

        <div className="controls-grid">
          <div className="panel controls-card">
            <h3>
              <Gamepad2 size={20} /> Keyboard
            </h3>
            <ul className="key-list">
              <li><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or <kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd></span> Move</li>
              <li><span><kbd>Space</kbd> or <kbd>Shift</kbd></span> Dash</li>
              <li><span><kbd>Esc</kbd> or <kbd>P</kbd></span> Pause / resume</li>
              <li><span><kbd>R</kbd></span> Restart (when paused or after game over)</li>
              <li><span><kbd>Enter</kbd></span> Start / play again</li>
            </ul>
          </div>
          <div className="panel controls-card">
            <h3>
              <Smartphone size={20} /> Touchscreen
            </h3>
            <ul className="key-list">
              <li><span className="touch-chip">Joystick</span> Touch and drag in the control area below (or beside) the arena</li>
              <li><span className="touch-chip">Dash</span> Tap the large DASH button next to the joystick</li>
              <li><span className="touch-chip">Pause</span> Tap the pause button at the top of the screen</li>
              <li><span className="touch-chip">Tip</span> Left-handed? Swap the joystick side in Settings</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <p className="eyebrow">Features</p>
          <h2>Built to be replayed</h2>
        </div>
        <div className="feature-grid">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <article key={title} className="panel feature">
              <span className="feature-icon"><Icon size={22} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <p className="eyebrow">Threat database</p>
          <h2>Know your enemy</h2>
          <p>New enemy types join the fight as the waves climb. Each one moves differently.</p>
        </div>
        <div className="entity-grid">
          {(Object.keys(ENEMIES) as EnemyKind[]).map((k) => (
            <article key={k} className="panel entity" style={{ ['--accent' as string]: ENEMIES[k].color }}>
              <EnemyIcon kind={k} />
              <div>
                <h3>{ENEMIES[k].name}</h3>
                <p>{ENEMIES[k].description}</p>
                <span className="tag">{k === 'boss' ? 'Every 5th wave' : `From wave ${ENEMIES[k].fromWave}`}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <p className="eyebrow">Arsenal</p>
          <h2>Special weapons</h2>
          <p>Hexagon crates swap your blaster for a powerful weapon for about ten seconds. Pick the moment to grab one: a railgun in a crowd is a thing of beauty.</p>
        </div>
        <div className="power-grid">
          {(Object.keys(POWERS) as PowerKind[]).filter((k) => POWERS[k].weapon).map((k) => (
            <article key={k} className="panel power" style={{ ['--accent' as string]: POWERS[k].color }}>
              <PowerIcon kind={k} />
              <h3>{POWERS[k].label}</h3>
              <p>{POWERS[k].description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <p className="eyebrow">Boosts</p>
          <h2>Power-ups</h2>
          <p>Power-ups appear around the arena every few seconds and are sometimes dropped by destroyed enemies. Grab them before they fade.</p>
        </div>
        <div className="power-grid">
          {(Object.keys(POWERS) as PowerKind[]).filter((k) => !POWERS[k].weapon).map((k) => (
            <article key={k} className="panel power" style={{ ['--accent' as string]: POWERS[k].color }}>
              <PowerIcon kind={k} />
              <h3>{POWERS[k].label}</h3>
              <p>{POWERS[k].description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="cta panel">
          <h2>Ready to survive?</h2>
          <p>Current difficulty: <strong>{DIFFICULTY[settings.difficulty].label}</strong>. You can change it before every run.</p>
          <a href={href('play')} className="btn btn-primary btn-xl">
            <Play size={22} fill="currentColor" /> START A RUN
          </a>
        </div>
      </section>
    </>
  );
}
