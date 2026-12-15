import { useEffect, useRef, useState } from 'react';
import { Gamepad2, Home, Menu, Rocket, Settings as SettingsIcon, Trophy, UserRound, X } from 'lucide-react';
import { href, type Route } from '../lib/router';
import { Logo } from './Icons';
import { InstallButton } from './InstallButton';

const LINKS: { route: Route; label: string; icon: typeof Home }[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'play', label: 'Play', icon: Gamepad2 },
  { route: 'shop', label: 'Hangar', icon: Rocket },
  { route: 'profile', label: 'Profile', icon: UserRound },
  { route: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { route: 'settings', label: 'Settings', icon: SettingsIcon },
];

export function Nav({ route }: { route: Route }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close the menu whenever the page changes, however it changed (links, Back button, game buttons).
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);

  // While open: Escape or a tap outside the header closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header ref={headerRef} className={`nav ${scrolled ? 'scrolled' : ''} ${open ? 'menu-open' : ''}`}>
      <div className="nav-inner container">
        <a href={href('home')} className="brand" aria-label="Neon Survivor home">
          <Logo />
          <span>NEON<b>SURVIVOR</b></span>
        </a>
        <button
          ref={toggleRef}
          type="button"
          className="nav-toggle"
          aria-controls="main-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        <nav id="main-menu" className={`nav-links ${open ? 'open' : ''}`} aria-label="Main">
          {LINKS.map(({ route: r, label, icon: Icon }) => (
            <a key={r} href={href(r)} className={`nav-link ${route === r ? 'active' : ''} ${r === 'play' ? 'nav-play' : ''}`} aria-current={route === r ? 'page' : undefined} onClick={() => setOpen(false)}>
              <Icon size={17} />
              {label}
            </a>
          ))}
          <InstallButton onDone={() => setOpen(false)} />
        </nav>
      </div>
    </header>
  );
}

const YEAR = new Date().getFullYear();

export function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <Logo size={22} />
          <span>NEON SURVIVOR</span>
        </div>
        <p>A free arcade survival game that runs in your browser. Built with React, TypeScript and HTML5 Canvas.</p>
        <nav className="footer-links" aria-label="Footer">
          <a href={href('play')}>Play</a>
          <a href={href('shop')}>Hangar</a>
          <a href={href('profile')}>Profile</a>
          <a href={href('leaderboard')}>Leaderboard</a>
          <a href={href('settings')}>Settings</a>
        </nav>
        <p className="footer-copy">© {YEAR} Neon Survivor. All game data stays on your device.</p>
      </div>
    </footer>
  );
}
