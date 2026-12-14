import { useState } from 'react';
import { Coins, Crosshair, Heart, Magnet, Play, Rocket, Shield, ShieldCheck, Target, Zap } from 'lucide-react';
import { audio } from '../game/audio';
import { UPGRADES, UPGRADE_IDS, upgradeCost, type UpgradeId } from '../game/upgrades';
import { formatNumber } from '../lib/format';
import { href } from '../lib/router';
import { buyUpgrade, useWallet } from '../lib/storage';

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

export default function Shop() {
  const wallet = useWallet();
  const [message, setMessage] = useState('');

  const buy = (id: UpgradeId) => {
    audio.unlock();
    if (buyUpgrade(id)) {
      window.setTimeout(() => audio.play('power'), 30);
      setMessage(`${UPGRADES[id].name} upgraded.`);
    }
  };

  return (
    <div className="container narrow-page">
      <div className="page-head">
        <p className="eyebrow">Hangar</p>
        <h1>Upgrades</h1>
        <p>Spend the credits you earn in runs on permanent upgrades. They apply from your next run.</p>
      </div>

      <div className="panel balance">
        <div>
          <span className="stat-label">Your credits</span>
          <span className="balance-value"><Coins size={30} /> {formatNumber(wallet.credits)}</span>
          <span className="stat-sub">{formatNumber(wallet.totalEarned)} earned in total</span>
        </div>
        <a href={href('play')} className="btn btn-primary"><Play size={18} fill="currentColor" /> Play</a>
      </div>

      <div className="notice panel">
        <Coins size={20} />
        <p>
          <strong>How to earn credits:</strong> destroy enemies (tougher ones pay more), collect data shards, clear waves
          and defeat bosses. Harder difficulties and the Credit Scanner upgrade increase your payout. Credits are saved
          on this device, even if you lose.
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
      <p className="notice-inline" role="status" aria-live="polite">{message}</p>
    </div>
  );
}
