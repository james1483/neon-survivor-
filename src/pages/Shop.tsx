import { useEffect, useState } from 'react';
import { Award, Check, Coins, Crosshair, Heart, Lock, Magnet, Palette, Play, Rocket, Shield, ShieldCheck, Target, Users, Wrench, Zap } from 'lucide-react';
import { ShipPreview } from '../components/ShipPreview';
import { audio } from '../game/audio';
import { CHARACTERS, CHARACTER_IDS, SKINS, SKIN_IDS, type CharacterId, type SkinId } from '../game/characters';
import { UPGRADES, UPGRADE_IDS, upgradeCost, type UpgradeId } from '../game/upgrades';
import { formatNumber } from '../lib/format';
import { href } from '../lib/router';
import { buyUpgrade, useWallet } from '../lib/storage';
import {
  ACHIEVEMENTS,
  achievementProgress,
  buyCharacter,
  buySkin,
  characterRequirements,
  evaluateAchievements,
  ownsSkin,
  selectCharacter,
  selectSkin,
  useProgress,
  type AchievementDef,
} from '../lib/progress';

const ICONS: Record<UpgradeId, typeof Heart> = {
  hull: Heart,
  rate: Target,
  engine: Rocket,
  dash: Zap,
  magnet: Magnet,
  armor: Shield,
  shield: ShieldCheck,
  greed: Coins,
  arsenal: Crosshair,
};

type Tab = 'upgrades' | 'pilots' | 'skins';
const TABS: { id: Tab; label: string; icon: typeof Heart }[] = [
  { id: 'upgrades', label: 'Upgrades', icon: Wrench },
  { id: 'pilots', label: 'Pilots', icon: Users },
  { id: 'skins', label: 'Skins', icon: Palette },
];

function tabFromHash(): Tab {
  const q = window.location.hash.split('?')[1] ?? '';
  const t = new URLSearchParams(q).get('tab');
  return t === 'pilots' || t === 'skins' ? t : 'upgrades';
}

export default function Shop() {
  const wallet = useWallet();
  const progress = useProgress();
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [message, setMessage] = useState('');
  const [toasts, setToasts] = useState<AchievementDef[]>([]);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const t = window.setTimeout(() => setToasts([]), 4200);
    return () => window.clearTimeout(t);
  }, [toasts]);

  const afterPurchase = (text: string) => {
    window.setTimeout(() => audio.play('power'), 30);
    setMessage(text);
    const unlocked = evaluateAchievements();
    if (unlocked.length) setToasts(unlocked);
  };

  const buy = (id: UpgradeId) => {
    audio.unlock();
    if (buyUpgrade(id)) afterPurchase(`${UPGRADES[id].name} upgraded.`);
  };

  const pilot = (id: CharacterId) => {
    audio.unlock();
    if (progress.characters.includes(id)) {
      audio.play('click');
      selectCharacter(id);
      setMessage(`${CHARACTERS[id].name} selected.`);
    } else if (buyCharacter(id)) {
      afterPurchase(`${CHARACTERS[id].name} unlocked and selected.`);
    }
  };

  const skin = (id: SkinId) => {
    audio.unlock();
    if (ownsSkin(id)) {
      audio.play('click');
      selectSkin(id);
      setMessage(`${SKINS[id].name} equipped.`);
    } else if (buySkin(id)) {
      afterPurchase(`${SKINS[id].name} unlocked and equipped.`);
    }
  };

  const switchTab = (t: Tab) => {
    setTab(t);
    setMessage('');
    history.replaceState(null, '', t === 'upgrades' ? '#upgrades' : `#upgrades?tab=${t}`);
  };

  const current = CHARACTERS[progress.character];

  return (
    <div className="container narrow-page wide">
      <div className="page-head">
        <p className="eyebrow">Hangar</p>
        <h1>Hangar</h1>
        <p>Spend the coins you earn on permanent upgrades, new pilots and ship skins. Everything is saved on this device.</p>
      </div>

      <div className="panel balance loadout">
        <div className="loadout-ship">
          <ShipPreview character={progress.character} skin={progress.skin} size={92} />
          <div>
            <span className="stat-label">Current loadout</span>
            <span className="loadout-name">{current.name}</span>
            <span className="stat-sub">{current.role} · {SKINS[progress.skin].name}</span>
          </div>
        </div>
        <div>
          <span className="stat-label">Your coins</span>
          <span className="balance-value"><Coins size={30} /> {formatNumber(wallet.credits)}</span>
          <span className="stat-sub">{formatNumber(wallet.totalEarned)} earned in total</span>
        </div>
        <a href={href('play')} className="btn btn-primary"><Play size={18} fill="currentColor" /> Play</a>
      </div>

      <div className="segmented hangar-tabs" role="tablist" aria-label="Hangar sections">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => switchTab(id)}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {tab === 'upgrades' && (
        <>
          <div className="notice panel">
            <Coins size={20} />
            <p>
              <strong>How to earn coins:</strong> destroy enemies (tougher ones pay more), collect data shards, clear waves
              and defeat bosses. Daily challenges and achievements pay big bonuses. Harder difficulties and the Coin Scanner
              upgrade increase your payout. Coins are kept even when you lose.
            </p>
          </div>
          <div className="shop-grid">
            {UPGRADE_IDS.map((id) => {
              const u = UPGRADES[id];
              const level = wallet.levels[id];
              const maxed = level >= u.max;
              const cost = upgradeCost(id, level);
              const afford = wallet.credits >= cost;
              const Icon = ICONS[id];
              return (
                <article key={id} className="panel upgrade" style={{ ['--accent' as string]: u.color }}>
                  <div className="upgrade-head">
                    <span className="upgrade-icon"><Icon size={22} /></span>
                    <div>
                      <h2>{u.name}</h2>
                      <p>{u.description}</p>
                    </div>
                  </div>
                  <div className="pips" aria-label={`Level ${level} of ${u.max}`}>
                    {Array.from({ length: u.max }, (_, i) => (
                      <span key={i} className={i < level ? 'on' : ''} />
                    ))}
                  </div>
                  <p className="upgrade-effect">
                    Now: <b>{u.effect(level)}</b>
                    {!maxed && <> · Next: <b>{u.effect(level + 1)}</b></>}
                  </p>
                  <button type="button" className={`btn ${maxed ? 'btn-ghost' : 'btn-primary'}`} disabled={maxed || !afford} onClick={() => buy(id)}>
                    {maxed ? 'Max level' : (<><Coins size={16} /> {formatNumber(cost)}</>)}
                  </button>
                  {!maxed && !afford && <p className="need">Need {formatNumber(cost - wallet.credits)} more</p>}
                </article>
              );
            })}
          </div>
        </>
      )}

      {tab === 'pilots' && (
        <div className="unlock-grid">
          {CHARACTER_IDS.map((id) => {
            const c = CHARACTERS[id];
            const owned = progress.characters.includes(id);
            const selected = progress.character === id;
            const reqs = characterRequirements(id, progress);
            const gated = reqs.some((r) => !r.met);
            const afford = wallet.credits >= c.unlock.coins;
            return (
              <article key={id} className={`panel unlock-card ${selected ? 'selected' : ''} ${owned ? '' : 'locked'}`}>
                <div className="unlock-stage">
                  <ShipPreview character={id} skin={owned ? progress.skin : 'neon'} size={120} dim={!owned} animate={owned} />
                  {!owned && <span className="lock-badge"><Lock size={14} /></span>}
                </div>
                <div className="unlock-body">
                  <div className="unlock-title">
                    <h2>{c.name}</h2>
                    <span className="tag">{c.role}</span>
                  </div>
                  <p className="unlock-desc">{c.description}</p>
                  <ul className="perks">
                    {c.perks.map(([perk, good]) => (
                      <li key={perk} className={good === true ? 'plus' : good === false ? 'minus' : ''}>{perk}</li>
                    ))}
                  </ul>
                  {!owned && reqs.length > 0 && (
                    <ul className="reqs" aria-label="Requirements">
                      {reqs.map((r) => (
                        <li key={r.label} className={r.met ? 'met' : ''}>
                          {r.met ? <Check size={14} /> : <Lock size={13} />} {r.label}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  className={`btn ${owned ? 'btn-ghost' : 'btn-primary'}`}
                  disabled={selected || (!owned && (gated || !afford))}
                  onClick={() => pilot(id)}
                >
                  {selected ? (<><Check size={16} /> Selected</>) : owned ? 'Select pilot' : (<><Coins size={16} /> Unlock · {formatNumber(c.unlock.coins)}</>)}
                </button>
                {!owned && !gated && !afford && <p className="need">Need {formatNumber(c.unlock.coins - wallet.credits)} more</p>}
              </article>
            );
          })}
        </div>
      )}

      {tab === 'skins' && (
        <div className="unlock-grid skins">
          {SKIN_IDS.map((id) => {
            const s = SKINS[id];
            const owned = ownsSkin(id);
            const selected = progress.skin === id;
            const ach = s.achievement ? ACHIEVEMENTS.find((a) => a.id === s.achievement) : undefined;
            const [cur, target] = ach ? achievementProgress(ach, progress) : [0, 1];
            const afford = wallet.credits >= s.coins;
            return (
              <article key={id} className={`panel unlock-card skin-card ${selected ? 'selected' : ''} ${owned ? '' : 'locked'}`} style={{ ['--accent' as string]: s.primary }}>
                <div className="unlock-stage">
                  <ShipPreview character={progress.character} skin={id} size={104} animate={selected || !!s.prism} />
                  <span className="swatches" aria-hidden="true">
                    <i style={{ background: s.primary }} />
                    <i style={{ background: s.accent }} />
                    <i style={{ background: s.trail }} />
                  </span>
                </div>
                <div className="unlock-body">
                  <div className="unlock-title"><h2>{s.name}</h2></div>
                  <p className="unlock-desc">{s.description}</p>
                  {ach && !owned && (
                    <div className="ach-mini">
                      <Award size={14} /> {ach.name}
                      <span className="mini-bar"><span style={{ width: `${(cur / target) * 100}%` }} /></span>
                    </div>
                  )}
                </div>
                {ach && !owned ? (
                  <button type="button" className="btn btn-ghost" disabled><Lock size={15} /> Achievement reward</button>
                ) : (
                  <button
                    type="button"
                    className={`btn ${owned ? 'btn-ghost' : 'btn-primary'}`}
                    disabled={selected || (!owned && !afford)}
                    onClick={() => skin(id)}
                  >
                    {selected ? (<><Check size={16} /> Equipped</>) : owned ? 'Equip' : (<><Coins size={16} /> {formatNumber(s.coins)}</>)}
                  </button>
                )}
                {!owned && !ach && !afford && <p className="need">Need {formatNumber(s.coins - wallet.credits)} more</p>}
              </article>
            );
          })}
        </div>
      )}

      <p className="notice-inline" role="status" aria-live="polite">{message}</p>

      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((a) => (
            <div key={a.id} className="toast">
              <Award size={20} />
              <div>
                <span className="toast-kicker">Achievement unlocked</span>
                <strong>{a.name}</strong>
              </div>
              <span className="toast-reward"><Coins size={14} /> +{a.reward}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
