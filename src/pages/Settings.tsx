import { useEffect, useState } from 'react';
import { Check, Gauge, Monitor, RotateCcw, Trash2, User, Volume2 } from 'lucide-react';
import { Segmented, Toggle } from '../components/Toggle';
import { audio } from '../game/audio';
import { DIFFICULTY } from '../game/config';
import { resetProgressStats } from '../lib/progress';
import {
  resetAllRecords,
  resetSettings,
  sanitizeName,
  updateSettings,
  useSettings,
  type Difficulty,
} from '../lib/storage';

function useConfirm(): [boolean, () => boolean] {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return [
    armed,
    () => {
      if (armed) {
        setArmed(false);
        return true;
      }
      setArmed(true);
      return false;
    },
  ];
}

export default function SettingsPage() {
  const s = useSettings();
  const [name, setName] = useState(s.playerName);
  const [nameState, setNameState] = useState<'idle' | 'saved' | 'invalid'>('idle');
  const [resetArmed, confirmReset] = useConfirm();
  const [wipeArmed, confirmWipe] = useConfirm();
  const [notice, setNotice] = useState('');

  useEffect(() => setName(s.playerName), [s.playerName]);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const saveName = () => {
    const clean = sanitizeName(name);
    if (!clean) {
      setNameState('invalid');
      return;
    }
    updateSettings({ playerName: clean });
    setName(clean);
    setNameState('saved');
  };

  return (
    <div className="container narrow-page">
      <div className="page-head">
        <p className="eyebrow">Configuration</p>
        <h1>Settings</h1>
        <p>Changes are saved automatically on this device.</p>
      </div>

      <section className="panel settings-card">
        <h2><User size={20} /> Player</h2>
        <form
          className="setting-row column"
          onSubmit={(e) => {
            e.preventDefault();
            saveName();
          }}
        >
          <label htmlFor="player-name" className="setting-label">Player name</label>
          <p className="setting-desc">Shown on the leaderboard. Up to 16 letters, numbers, spaces, dots, dashes or underscores.</p>
          <div className="name-row">
            <input
              id="player-name"
              value={name}
              maxLength={16}
              autoComplete="nickname"
              aria-invalid={nameState === 'invalid'}
              onChange={(e) => {
                setName(e.target.value);
                setNameState('idle');
              }}
            />
            <button type="submit" className="btn btn-ghost" disabled={name === s.playerName}>
              {nameState === 'saved' && name === s.playerName ? (<><Check size={16} /> Saved</>) : 'Save'}
            </button>
          </div>
          {nameState === 'invalid' && <p className="field-error">Please enter at least one letter or number.</p>}
        </form>
      </section>

      <section className="panel settings-card">
        <h2><Volume2 size={20} /> Audio</h2>
        <Toggle id="sound" label="Sound effects" description="Shots, explosions, pickups and alerts." checked={s.sound} onChange={(v) => updateSettings({ sound: v })} />
        <div className={`setting-row ${s.sound ? '' : 'disabled'}`}>
          <div className="setting-text">
            <label htmlFor="sfx-volume" className="setting-label">Effects volume</label>
          </div>
          <div className="range-wrap">
            <input
              id="sfx-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(s.sfxVolume * 100)}
              disabled={!s.sound}
              onChange={(e) => updateSettings({ sfxVolume: Number(e.target.value) / 100 })}
              onPointerUp={() => audio.play('power')}
              onKeyUp={() => audio.play('click')}
            />
            <span className="range-value">{Math.round(s.sfxVolume * 100)}%</span>
          </div>
        </div>
        <Toggle id="music" label="Music" description="A synthwave soundtrack that intensifies as the waves climb. Plays during runs." checked={s.music} onChange={(v) => updateSettings({ music: v })} />
        <div className={`setting-row ${s.music ? '' : 'disabled'}`}>
          <div className="setting-text">
            <label htmlFor="music-volume" className="setting-label">Music volume</label>
          </div>
          <div className="range-wrap">
            <input
              id="music-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(s.musicVolume * 100)}
              disabled={!s.music}
              onChange={(e) => updateSettings({ musicVolume: Number(e.target.value) / 100 })}
            />
            <span className="range-value">{Math.round(s.musicVolume * 100)}%</span>
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Test sound</span>
            <p className="setting-desc">Plays a short sample at the current effects volume.</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!s.sound}
            onClick={() => {
              audio.unlock();
              window.setTimeout(() => audio.play('power'), 30);
            }}
          >
            <Volume2 size={16} /> Play sample
          </button>
        </div>
      </section>

      <section className="panel settings-card">
        <h2><Gauge size={20} /> Gameplay</h2>
        <div className="setting-row column">
          <span className="setting-label" id="difficulty-label">Difficulty</span>
          <p className="setting-desc">Applies from the start of your next run. Harder modes give a bigger score multiplier.</p>
          <div className="difficulty-cards" role="radiogroup" aria-labelledby="difficulty-label">
            {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={s.difficulty === d}
                className={`diff-card ${d} ${s.difficulty === d ? 'active' : ''}`}
                onClick={() => updateSettings({ difficulty: d })}
              >
                <span className="diff-name">{DIFFICULTY[d].label}</span>
                <span className="diff-desc">{DIFFICULTY[d].description}</span>
                <span className="diff-mult">Score ×{DIFFICULTY[d].scoreMultiplier}</span>
              </button>
            ))}
          </div>
        </div>
        <Toggle id="shake" label="Screen shake" description="Camera shake on hits and explosions. Turn off if it causes discomfort." checked={s.screenShake} onChange={(v) => updateSettings({ screenShake: v })} />
      </section>

      <section className="panel settings-card">
        <h2><Monitor size={20} /> Display &amp; controls</h2>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Graphics quality</span>
            <p className="setting-desc">Low turns off glow effects and halves particles for older phones.</p>
          </div>
          <Segmented label="Graphics quality" value={s.quality} onChange={(v) => updateSettings({ quality: v })} options={[{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} />
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Touch controls</span>
            <p className="setting-desc">Auto shows the joystick and dash button on touchscreens only.</p>
          </div>
          <Segmented label="Touch controls" value={s.touchControls} onChange={(v) => updateSettings({ touchControls: v })} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'Always' }, { value: 'off', label: 'Off' }]} />
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Joystick side</span>
            <p className="setting-desc">The dash button moves to the opposite side.</p>
          </div>
          <Segmented label="Joystick side" value={s.joystickSide} onChange={(v) => updateSettings({ joystickSide: v })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
        </div>
        <Toggle id="fps" label="Show FPS counter" description="Displays frames per second during a run." checked={s.showFps} onChange={(v) => updateSettings({ showFps: v })} />
      </section>

      <section className="panel settings-card">
        <h2><Trash2 size={20} /> Data</h2>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Restore default settings</span>
            <p className="setting-desc">Resets audio, gameplay and display options. Keeps your name and scores.</p>
          </div>
          <button
            type="button"
            className={`btn ${resetArmed ? 'btn-danger' : 'btn-ghost'}`}
            onClick={() => {
              if (confirmReset()) {
                resetSettings();
                setNotice('Settings restored to defaults.');
              }
            }}
          >
            <RotateCcw size={16} /> {resetArmed ? 'Confirm reset' : 'Reset settings'}
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">Erase all scores &amp; stats</span>
            <p className="setting-desc">Deletes the leaderboard, personal bests and lifetime stats on this device. Your coins, upgrades, pilots, skins and achievements are kept. This can’t be undone.</p>
          </div>
          <button
            type="button"
            className={`btn ${wipeArmed ? 'btn-danger' : 'btn-ghost'}`}
            onClick={() => {
              if (confirmWipe()) {
                resetAllRecords();
                resetProgressStats();
                setNotice('All scores and stats erased.');
              }
            }}
          >
            <Trash2 size={16} /> {wipeArmed ? 'Confirm erase' : 'Erase data'}
          </button>
        </div>
        <p className="notice-inline" role="status" aria-live="polite">{notice}</p>
      </section>
    </div>
  );
}
