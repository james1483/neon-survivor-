import { useEffect, useRef, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { promptInstall, useInstallMode } from '../lib/install';

/** "Install" nav action: the browser's own dialog where supported, step-by-step help on iPhone and iPad. */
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
        <IosHelp
          onClose={() => {
            setHelp(false);
            onDone?.();
          }}
        />
      )}
    </>
  );
}

function IosHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="install-backdrop" onClick={onClose}>
      <div className="install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={(e) => e.stopPropagation()}>
        <button ref={closeRef} type="button" className="install-close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <img src="./icon-192.png" alt="" className="install-icon" width={64} height={64} />
        <h2 id="install-title">Install Neon Survivor</h2>
        <p className="install-lead">Add the game to your Home Screen to play full-screen, launch it like an app and keep playing offline.</p>
        <ol className="install-steps">
          <li>
            <span className="install-num">1</span>
            <span>Tap the <b>Share</b> button <Share size={16} aria-label="Share icon" /> in Safari's toolbar.</span>
          </li>
          <li>
            <span className="install-num">2</span>
            <span>Scroll down and choose <b>Add to Home Screen</b> <SquarePlus size={16} aria-label="Add icon" />.</span>
          </li>
          <li>
            <span className="install-num">3</span>
            <span>Tap <b>Add</b>. Neon Survivor appears with your other apps.</span>
          </li>
        </ol>
        <button type="button" className="btn btn-primary install-ok" onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}
