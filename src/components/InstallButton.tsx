import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Download, EllipsisVertical, Menu, MonitorDown, Share, SquarePlus, X } from 'lucide-react';
import { installPlatform, promptInstall, useInstallMode, type InstallPlatform } from '../lib/install';

/** "Install" nav action: the browser's own dialog where offered, otherwise steps for this browser. */
export function InstallButton({ onDone }: { onDone?: () => void }) {
  const mode = useInstallMode();
  const [help, setHelp] = useState(false);
  if (mode === 'none') return null;

  const onClick = async () => {
    if (mode === 'prompt') {
      await promptInstall();
      onDone?.();
    } else {
      setHelp(true);
    }
  };

  return (
    <>
      <button type="button" className="nav-link nav-install" onClick={onClick} title="Install the game">
        <Download size={17} />
        Install
      </button>
      {help && (
        <InstallHelp
          onClose={() => {
            setHelp(false);
            onDone?.();
          }}
        />
      )}
    </>
  );
}

interface Guide {
  lead: string;
  steps: ReactNode[];
  note?: string;
}

const I = { size: 16 } as const;

function guideFor(platform: InstallPlatform): Guide {
  const home = 'Add the game to your Home Screen to play full-screen, launch it like an app and keep playing offline.';
  const desk = 'Install the game as an app on this computer: it opens in its own window, gets a desktop icon and works offline.';
  switch (platform) {
    case 'ios-safari':
      return {
        lead: home,
        steps: [
          <>Tap the <b>Share</b> button <Share {...I} aria-label="Share icon" /> in Safari's toolbar (at the bottom, or the top on iPad).</>,
          <>Scroll down and choose <b>Add to Home Screen</b> <SquarePlus {...I} aria-label="Add icon" />.</>,
          <>Tap <b>Add</b>. Neon Survivor appears with your other apps.</>,
        ],
        note: "Don't see Add to Home Screen? Tap Edit Actions at the bottom of the share list and turn it on.",
      };
    case 'ios-other':
      return {
        lead: home,
        steps: [
          <>Tap the <b>Share</b> button <Share {...I} aria-label="Share icon" /> next to the address bar (in Chrome it's at the top right).</>,
          <>Choose <b>Add to Home Screen</b> <SquarePlus {...I} aria-label="Add icon" />. You may need to tap <b>More</b> first.</>,
          <>Tap <b>Add</b>. Neon Survivor appears with your other apps.</>,
        ],
        note: 'Needs iOS 16.4 or later. On older versions, open this page in Safari instead.',
      };
    case 'android-chrome':
      return {
        lead: home,
        steps: [
          <>Tap the <b>menu</b> <EllipsisVertical {...I} aria-label="Menu icon" /> at the top right of the browser.</>,
          <>Choose <b>Install app</b> or <b>Add to Home screen</b>.</>,
          <>Tap <b>Install</b>. Neon Survivor appears with your other apps.</>,
        ],
      };
    case 'android-samsung':
      return {
        lead: home,
        steps: [
          <>Tap the <b>menu</b> <Menu {...I} aria-label="Menu icon" /> at the bottom right.</>,
          <>Choose <b>Add page to</b>, then <b>Home screen</b>.</>,
          <>Tap <b>Add</b>. Neon Survivor appears with your other apps.</>,
        ],
      };
    case 'android-firefox':
      return {
        lead: home,
        steps: [
          <>Tap the <b>menu</b> <EllipsisVertical {...I} aria-label="Menu icon" /> next to the address bar.</>,
          <>Choose <b>Add to Home screen</b> (or <b>Install</b>).</>,
          <>Confirm with <b>Add</b>.</>,
        ],
      };
    case 'desktop-chrome':
      return {
        lead: desk,
        steps: [
          <>Click the <b>Install</b> icon <MonitorDown {...I} aria-label="Install icon" /> at the right end of the address bar.</>,
          <>No icon? Open the <b>menu</b> <EllipsisVertical {...I} aria-label="Menu icon" />, then <b>Cast, save and share</b> → <b>Install page as app</b>.</>,
          <>Click <b>Install</b>. The game opens in its own window.</>,
        ],
      };
    case 'desktop-edge':
      return {
        lead: desk,
        steps: [
          <>Click the <b>App available</b> icon <MonitorDown {...I} aria-label="Install icon" /> in the address bar.</>,
          <>No icon? Open the <b>…</b> menu, then <b>Apps</b> → <b>Install this site as an app</b>.</>,
          <>Click <b>Install</b>. The game opens in its own window.</>,
        ],
      };
    case 'mac-safari':
      return {
        lead: desk,
        steps: [
          <>In the menu bar, open <b>File</b>.</>,
          <>Choose <b>Add to Dock</b>.</>,
          <>Click <b>Add</b>. Neon Survivor appears in your Dock and Launchpad.</>,
        ],
        note: 'Needs macOS Sonoma (14) or later. On older versions, use Chrome or Edge.',
      };
    case 'desktop-firefox':
      return {
        lead: "Firefox on computers can't install this game as an app, but Chrome and Edge can.",
        steps: [
          <>Open <b>playneonsurvivor.vercel.app</b> in <b>Chrome</b> or <b>Edge</b>.</>,
          <>Click <b>Install</b> in the game's menu, or the install icon <MonitorDown {...I} aria-label="Install icon" /> in the address bar.</>,
          <>Click <b>Install</b> to confirm. The game opens in its own window.</>,
        ],
        note: 'Coins and unlocks are saved in each browser separately, so the installed app starts fresh.',
      };
    case 'in-app':
      return {
        lead: "You're viewing the game inside another app, which can't install it.",
        steps: [
          <>Tap the <b>menu</b> <EllipsisVertical {...I} aria-label="Menu icon" /> or <b>Share</b> <Share {...I} aria-label="Share icon" /> button in this app.</>,
          <>Choose <b>Open in browser</b> (Safari or Chrome).</>,
          <>Tap <b>Install</b> in the game's menu there.</>,
        ],
      };
    default:
      return {
        lead: 'Install the game to launch it like an app and keep playing offline.',
        steps: [
          <>Open your browser's <b>menu</b>.</>,
          <>Look for <b>Install</b>, <b>Install app</b> or <b>Add to Home screen</b>.</>,
          <>If there's no such option, open the game in <b>Chrome</b>, <b>Edge</b> or <b>Safari</b>.</>,
        ],
      };
  }
}

function InstallHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [guide] = useState(() => guideFor(installPlatform()));
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div className="install-backdrop" onClick={onClose}>
      <div className="install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={(e) => e.stopPropagation()}>
        <button ref={closeRef} type="button" className="install-close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <img src="./icon-192.png" alt="" className="install-icon" width={64} height={64} />
        <h2 id="install-title">Install Neon Survivor</h2>
        <p className="install-lead">{guide.lead}</p>
        <ol className="install-steps">
          {guide.steps.map((step, i) => (
            <li key={i}>
              <span className="install-num">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {guide.note && <p className="install-note">{guide.note}</p>}
        <button type="button" className="btn btn-primary install-ok" onClick={onClose}>Got it</button>
      </div>
    </div>,
    document.body,
  );
}
