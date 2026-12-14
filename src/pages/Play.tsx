import { submitWorldScore } from '../lib/world';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  Coins,
  Flame,
  Sparkles,
  UserRound,
  Home as HomeIcon,
  Maximize,
  Minimize,
  Music,
  Pause,
  Play as PlayIcon,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DailyPanel } from '../components/DailyPanel';
import { ShipPreview } from '../components/ShipPreview';
import { TouchControls } from '../components/TouchControls';
import { CHARACTERS } from '../game/characters';
import { getProgress, processRun, useProgress, type RunReport } from '../lib/progress';
import { audio } from '../game/audio';
import { DIFFICULTY, POWERS } from '../game/config';
import { Game, type HudState } from '../game/engine';
import { formatNumber, formatTime } from '../lib/format';
import { href, navigate } from '../lib/router';
import {
  getSettings,
  getWallet,
  recordRun,
  renameEntry,
  sanitizeName,
  updateSettings,
  useRecords,
  useSettings,
  useWallet,
  type Difficulty,
  type RecordOutcome,
  type RunResult,
} from '../lib/storage';

type Screen = 'ready' | 'playing' | 'paused' | 'over';

const INITIAL_HUD: HudState = {
  phase: 'countdown', score: 0, hp: 100, maxHp: 100, time: 0, wave: 1, waveProgress: 0,
  kills: 0, credits: 0, weapon: null, combo: 0, comboMul: 1, dashReady: 1, effects: [], bossHp: null, fps: 60,
};

function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

export default function Play() {
  const settings = useSettings();
  const records = useRecords();
  const wallet = useWallet();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const screenRef = useRef<Screen>('ready');

  const [screen, setScreenState] = useState<Screen>('ready');
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [outcome, setOutcome] = useState<{ result: RunResult; record: RecordOutcome; report: RunReport } | null>(null);
  const progress = useProgress();
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaved, setNameSaved] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setScreen = useCallback((s: Screen) => {
    screenRef.current = s;
    setScreenState(s);
  }, []);

  const showTouch = settings.touchControls === 'on' || (settings.touchControls === 'auto' && isTouchDevice());

  /* -------------------------- game lifecycle -------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let game: Game;
    try {
      const s = getSettings();
      game = new Game(
        canvas,
        { difficulty: s.difficulty, quality: s.quality, screenShake: s.screenShake, upgrades: getWallet().levels, character: getProgress().character, skin: getProgress().skin },
        {
          onHud: setHud,
          onGameOver: (result) => {
            const record = recordRun(result);
            const report = processRun(result);
            void submitWorldScore(record.entry.name, result);
            if (report.achievements.length || report.dailies.some((d) => d.justCompleted)) window.setTimeout(() => audio.play('wave'), 450);
            setOutcome({ result, record, report });
            setNameDraft(record.entry.name);
            setNameSaved(false);
            setScreen('over');
          },
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The game could not start in this browser.');
      return;
    }
    gameRef.current = game;
    if (import.meta.env.DEV) (window as unknown as { __game?: Game }).__game = game;

    const ro = new ResizeObserver(() => game.resize());
    if (stageRef.current) ro.observe(stageRef.current);

    const onHide = () => {
      if (document.hidden && screenRef.current === 'playing') {
        game.pause();
        setScreen('paused');
      }
    };
    document.addEventListener('visibilitychange', onHide);

    return () => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', onHide);
      game.destroy();
      gameRef.current = null;
    };
  }, [setScreen]);

  // live-apply visual settings
  useEffect(() => {
    gameRef.current?.setOptions({ quality: settings.quality, screenShake: settings.screenShake });
  }, [settings.quality, settings.screenShake]);

  const startRun = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    audio.unlock();
    audio.play('click');
    const s = getSettings();
    setOutcome(null);
    const prog = getProgress();
    game.restart({ difficulty: s.difficulty, quality: s.quality, screenShake: s.screenShake, upgrades: getWallet().levels, character: prog.character, skin: prog.skin });
    setScreen('playing');
  }, [setScreen]);

  const pause = useCallback(() => {
    if (screenRef.current !== 'playing') return;
    gameRef.current?.pause();
    setScreen('paused');
  }, [setScreen]);

  const resume = useCallback(() => {
    if (screenRef.current !== 'paused') return;
    gameRef.current?.resume();
    setScreen('playing');
  }, [setScreen]);

  /* ----------------------------- keyboard ----------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const s = screenRef.current;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (s === 'playing') pause();
        else if (s === 'paused') resume();
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (s === 'ready' || s === 'over') {
          e.preventDefault();
          startRun();
        } else if (s === 'paused') {
          e.preventDefault();
          resume();
        }
      } else if (e.code === 'KeyR' && (s === 'paused' || s === 'over')) {
        e.preventDefault();
        startRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pause, resume, startRun]);

  /* ---------------------------- fullscreen ---------------------------- */

  const canFullscreen = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen().catch(() => undefined);
  };

  const leave = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
  };

  /* ------------------------------ render ------------------------------ */

  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const hpClass = hpPct < 30 ? 'low' : hpPct < 60 ? 'mid' : '';
  const best = records.best?.score ?? 0;
  const playing = screen === 'playing';

  const setDifficulty = (d: Difficulty) => {
    audio.play('click');
    updateSettings({ difficulty: d });
  };

  const saveName = () => {
    if (!outcome) return;
    const clean = sanitizeName(nameDraft);
    if (!clean) return;
    renameEntry(outcome.record.entry.id, clean);
    updateSettings({ playerName: clean });
    setNameDraft(clean);
    setNameSaved(true);
  };

  return (
    <div className="play-page" ref={rootRef}>
      <header className="hud">
        <div className="hud-left">
          <a href={href('home')} className="icon-btn" aria-label="Back to home" onClick={leave}>
            <HomeIcon size={20} />
          </a>
          <div className="hud-wave">
            <span className="hud-label">Wave</span>
            <span className="hud-value">{hud.wave}</span>
            <span className="wave-bar"><span style={{ width: `${hud.waveProgress * 100}%` }} /></span>
          </div>
        </div>

        <div className="hud-center">
          <div className="hud-score">
            <span className="hud-label">Score</span>
            <span className="hud-value score">{formatNumber(hud.score)}</span>
          </div>
          <div className="hud-time">
            <span className="hud-label">Time</span>
            <span className="hud-value">{formatTime(hud.time)}</span>
          </div>
        </div>

        <div className="hud-health" aria-label={`Health ${Math.ceil(hud.hp)} of ${hud.maxHp}`}>
          <div className="health-top">
            <span className="hud-label">Health</span>
            <span className="health-num">{Math.ceil(hud.hp)}</span>
          </div>
          <div className={`health-bar ${hpClass}`}>
            <span style={{ width: `${hpPct}%` }} />
          </div>
        </div>

        <div className="hud-right">
          <button
            type="button"
            className="icon-btn hide-xs"
            aria-label={settings.sound ? 'Mute sound effects' : 'Unmute sound effects'}
            aria-pressed={!settings.sound}
            onClick={() => updateSettings({ sound: !settings.sound })}
          >
            {settings.sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>
          <button
            type="button"
            className="icon-btn hide-xs"
            aria-label={settings.music ? 'Turn music off' : 'Turn music on'}
            aria-pressed={settings.music}
            onClick={() => updateSettings({ music: !settings.music })}
          >
            <Music size={20} className={settings.music ? '' : 'dim'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Restart run"
            onClick={startRun}
            disabled={screen === 'ready'}
          >
            <RotateCcw size={20} />
          </button>
          <button
            type="button"
            className="icon-btn accent"
            aria-label={screen === 'paused' ? 'Resume' : 'Pause'}
            onClick={() => (screen === 'paused' ? resume() : pause())}
            disabled={screen !== 'playing' && screen !== 'paused'}
          >
            {screen === 'paused' ? <PlayIcon size={20} /> : <Pause size={20} />}
          </button>
          {canFullscreen && (
            <button type="button" className="icon-btn hide-xs" aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            </button>
          )}
        </div>
      </header>

      <div className={`play-body ${showTouch ? 'touch' : ''} ${settings.joystickSide}`}>
      <div className="stage" ref={stageRef}>
        <canvas ref={canvasRef} className="game-canvas" aria-label="Neon Survivor game arena" />

        {playing && (
          <div className="stage-hud">
            <div className="effects">
              {hud.weapon && (
                <div className="effect-chip weapon-chip" style={{ ['--accent' as string]: POWERS[hud.weapon.kind].color }}>
                  <span className="effect-glyph">{POWERS[hud.weapon.kind].glyph}</span>
                  <span className="effect-name">{POWERS[hud.weapon.kind].label}</span>
                  <span className="effect-bar"><span style={{ width: `${(hud.weapon.remaining / hud.weapon.duration) * 100}%` }} /></span>
                </div>
              )}
              {hud.effects.map((e) => (
                <div key={e.kind} className="effect-chip" style={{ ['--accent' as string]: POWERS[e.kind].color }}>
                  <span className="effect-glyph">{POWERS[e.kind].glyph}</span>
                  <span className="effect-name">{POWERS[e.kind].label}</span>
                  <span className="effect-bar"><span style={{ width: `${(e.remaining / e.duration) * 100}%` }} /></span>
                </div>
              ))}
            </div>
            <div className="stage-right">
              <div className="credit-chip" aria-label={`Coins this run: ${hud.credits}`}>
                <Coins size={14} /> +{hud.credits}
              </div>
              {hud.combo >= 2 && (
                <div className="combo" key={hud.combo}>
                  <span className="combo-count">{hud.combo} COMBO</span>
                  <span className="combo-mul">×{hud.comboMul.toFixed(2)}</span>
                </div>
              )}
              {!showTouch && (
                <div className={`dash-chip ${hud.dashReady >= 1 ? 'ready' : ''}`}>
                  <span>DASH</span>
                  <kbd>Space</kbd>
                  <span className="effect-bar"><span style={{ width: `${hud.dashReady * 100}%` }} /></span>
                </div>
              )}
              {settings.showFps && <div className="fps">{hud.fps} FPS</div>}
            </div>
          </div>
        )}

        {error && (
          <div className="overlay">
            <div className="overlay-card">
              <h2>Unable to start</h2>
              <p>{error}</p>
              <a className="btn btn-primary" href={href('home')}>Back to home</a>
            </div>
          </div>
        )}

        {screen === 'ready' && !error && (
          <div className="overlay">
            <div className="overlay-card">
              <p className="eyebrow">Neon Survivor</p>
              <h2 className="overlay-title">Ready, {settings.playerName}?</h2>
              <p className="overlay-text">
                {showTouch
                  ? 'Use the joystick to move and tap DASH to dodge. Your blaster fires automatically. Grab hexagon crates for special weapons.'
                  : 'Move with WASD or the arrow keys. Space to dash. Esc or P to pause. Your blaster fires automatically. Grab hexagon crates for special weapons.'}
              </p>
              <div className="difficulty-pick" role="radiogroup" aria-label="Difficulty">
                {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={settings.difficulty === d}
                    className={`diff-chip ${d} ${settings.difficulty === d ? 'active' : ''}`}
                    onClick={() => setDifficulty(d)}
                  >
                    {DIFFICULTY[d].label}
                  </button>
                ))}
              </div>
              <p className="overlay-sub">{DIFFICULTY[settings.difficulty].description}</p>
              <a className="loadout-chip" href={`${href('shop')}?tab=pilots`} onClick={leave}>
                <ShipPreview character={progress.character} skin={progress.skin} size={52} />
                <span>
                  <small>Pilot</small>
                  <b>{CHARACTERS[progress.character].name}</b>
                  <em>{CHARACTERS[progress.character].perks.map(([t]) => t).join(' · ')}</em>
                </span>
                <span className="loadout-change">Change</span>
              </a>
              <button type="button" className="btn btn-primary btn-xl" onClick={startRun} autoFocus={!showTouch}>
                <PlayIcon size={22} fill="currentColor" /> START
              </button>
              <p className="overlay-best">Personal best: <strong>{best ? formatNumber(best) : '—'}</strong></p>
              <a className="overlay-link" href={href('shop')} onClick={leave}>
                <Coins size={15} /> {formatNumber(wallet.credits)} coins · Spend them in the Hangar
              </a>
              <DailyPanel compact />
            </div>
          </div>
        )}

        {screen === 'paused' && (
          <div className="overlay">
            <div className="overlay-card">
              <h2 className="overlay-title">Paused</h2>
              <div className="pause-stats">
                <span>Score <b>{formatNumber(hud.score)}</b></span>
                <span>Wave <b>{hud.wave}</b></span>
                <span>Time <b>{formatTime(hud.time)}</b></span>
                <span>Coins <b>{hud.credits}</b></span>
              </div>
              <div className="pause-toggles">
                <button type="button" className={`chip-toggle ${settings.sound ? 'on' : ''}`} onClick={() => updateSettings({ sound: !settings.sound })} aria-pressed={settings.sound}>
                  {settings.sound ? <Volume2 size={16} /> : <VolumeX size={16} />} Sound {settings.sound ? 'on' : 'off'}
                </button>
                <button type="button" className={`chip-toggle ${settings.music ? 'on' : ''}`} onClick={() => updateSettings({ music: !settings.music })} aria-pressed={settings.music}>
                  <Music size={16} /> Music {settings.music ? 'on' : 'off'}
                </button>
                <button type="button" className={`chip-toggle ${settings.screenShake ? 'on' : ''}`} onClick={() => updateSettings({ screenShake: !settings.screenShake })} aria-pressed={settings.screenShake}>
                  Screen shake {settings.screenShake ? 'on' : 'off'}
                </button>
              </div>
              <div className="overlay-actions">
                <button type="button" className="btn btn-primary" onClick={resume} autoFocus={!showTouch}>
                  <PlayIcon size={18} fill="currentColor" /> Resume
                </button>
                <button type="button" className="btn btn-ghost" onClick={startRun}>
                  <RotateCcw size={18} /> Restart
                </button>
                <a className="btn btn-ghost" href={href('home')} onClick={leave}>
                  <HomeIcon size={18} /> Quit to menu
                </a>
              </div>
              <p className="overlay-hint">Press Esc or P to resume</p>
            </div>
          </div>
        )}

        {screen === 'over' && outcome && (
          <div className="overlay">
            <div className="overlay-card gameover">
              <p className="eyebrow danger">System failure</p>
              <h2 className="overlay-title">Game Over</h2>
              {outcome.record.isNewBest && (
                <div className="new-best">
                  <Trophy size={18} /> New personal best!
                </div>
              )}
              <div className="go-grid">
                <div className="go-main">
                  <div className="final-score">
                    <span className="hud-label">Final score</span>
                    <span className="final-value">{formatNumber(outcome.result.score)}</span>
                  </div>
                  <div className="result-grid">
                    <div><span>Survived</span><b>{formatTime(outcome.result.time)}</b></div>
                    <div><span>Wave</span><b>{outcome.result.wave}</b></div>
                    <div><span>Kills</span><b>{formatNumber(outcome.result.kills)}</b></div>
                    <div><span>Best combo</span><b>{outcome.result.maxCombo}</b></div>
                  </div>
                  <p className="overlay-sub">
                    {DIFFICULTY[outcome.result.difficulty].label} difficulty ·{' '}
                    {outcome.record.isNewBest
                      ? outcome.record.previousBest > 0
                        ? `Beat your old best of ${formatNumber(outcome.record.previousBest)}`
                        : 'Your first recorded run'
                      : `Personal best: ${formatNumber(best)}`}
                  </p>
                  <div className="coin-report">
                    <div className="coin-total">
                      <Coins size={20} /> +{formatNumber(outcome.report.totalCoins)} <span>coins</span>
                    </div>
                    <ul className="coin-lines">
                      <li><span>Run earnings</span><b>+{formatNumber(outcome.report.runCoins)}</b></li>
                      {outcome.report.dailyCoins > 0 && <li><span>Daily challenges</span><b>+{formatNumber(outcome.report.dailyCoins)}</b></li>}
                      {outcome.report.bonusCoins > 0 && <li><span><Flame size={13} /> All dailies · {outcome.report.streak} day streak</span><b>+{formatNumber(outcome.report.bonusCoins)}</b></li>}
                      {outcome.report.achievementCoins > 0 && <li><span>Achievements</span><b>+{formatNumber(outcome.report.achievementCoins)}</b></li>}
                    </ul>
                    <span className="coin-balance">Balance: {formatNumber(wallet.credits)}</span>
                  </div>
                </div>
                <div className="go-side">
                  {(outcome.report.achievements.length > 0 || outcome.report.records.length > 0) && (
                    <div className="unlock-feed">
                      {outcome.report.achievements.map((a, i) => (
                        <div key={a.id} className="feed-item ach" style={{ animationDelay: `${0.25 + i * 0.12}s` }}>
                          <Award size={16} />
                          <span><small>Achievement</small>{a.name}{a.unlocks ? ` · ${a.unlocks}` : ''}</span>
                          <b>+{a.reward}</b>
                        </div>
                      ))}
                      {outcome.report.records.map((r, i) => (
                        <div key={r.label} className="feed-item rec" style={{ animationDelay: `${0.25 + (outcome.report.achievements.length + i) * 0.12}s` }}>
                          <Sparkles size={16} />
                          <span><small>New record</small>{r.label}</span>
                          <b>{r.value}</b>
                        </div>
                      ))}
                    </div>
                  )}
                  <span className="go-side-title">Daily challenges</span>
                  <ul className="run-dailies" aria-label="Daily challenge progress">
                    {outcome.report.dailies.map(({ challenge: c, progress: v, done, justCompleted }) => (
                      <li key={c.id} className={`${done ? 'done' : ''} ${justCompleted ? 'just' : ''}`}>
                        <span className="mini-bar"><span style={{ width: `${Math.min(100, (v / c.target) * 100)}%` }} /></span>
                        <span className="rd-label">{c.label}</span>
                        <span className="rd-state">{justCompleted ? `+${c.reward}` : done ? <Check size={14} /> : `${Math.floor((v / c.target) * 100)}%`}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {outcome.record.rank !== null && (
                <form
                  className="name-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveName();
                  }}
                >
                  <label htmlFor="run-name">
                    Ranked <b>#{outcome.record.rank}</b> on this device’s leaderboard. Name for this score:
                  </label>
                  <div className="name-row">
                    <input
                      id="run-name"
                      value={nameDraft}
                      maxLength={16}
                      autoComplete="nickname"
                      onChange={(e) => {
                        setNameDraft(e.target.value);
                        setNameSaved(false);
                      }}
                    />
                    <button type="submit" className="btn btn-ghost" disabled={!sanitizeName(nameDraft) || nameSaved}>
                      {nameSaved ? (<><Check size={16} /> Saved</>) : 'Save name'}
                    </button>
                  </div>
                </form>
              )}

              <div className="overlay-actions">
                <button type="button" className="btn btn-primary" onClick={startRun} autoFocus={!showTouch}>
                  <RotateCcw size={18} /> Play again
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => { leave(); navigate('leaderboard'); }}>
                  <Trophy size={18} /> Leaderboard
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => { leave(); navigate('shop'); }}>
                  <Coins size={18} /> Hangar
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => { leave(); navigate('profile'); }}>
                  <UserRound size={18} /> Profile
                </button>
                <a className="btn btn-ghost" href={href('home')} onClick={leave}>
                  <HomeIcon size={18} /> Main menu
                </a>
              </div>
              <p className="overlay-hint">Press Enter or R to play again</p>
            </div>
          </div>
        )}
      </div>
      {showTouch && (
        <TouchControls
          side={settings.joystickSide}
          dashReady={hud.dashReady}
          enabled={playing}
          onMove={(x, y) => gameRef.current?.setJoystick(x, y)}
          onDash={() => gameRef.current?.dash()}
        />
      )}
      </div>
    </div>
  );
}

