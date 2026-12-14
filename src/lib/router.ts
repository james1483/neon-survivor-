import { useEffect, useState } from 'react';

export type Route = 'home' | 'play' | 'shop' | 'profile' | 'leaderboard' | 'settings';

// Plain hash names (e.g. #play) so links work on any static host.
const HASH: Record<Route, string> = {
  home: '',
  play: 'play',
  shop: 'upgrades',
  profile: 'profile',
  leaderboard: 'leaderboard',
  settings: 'game-settings',
};

const ALIASES: Record<string, Route> = {
  '': 'home',
  home: 'home',
  play: 'play',
  upgrades: 'shop',
  shop: 'shop',
  hangar: 'shop',
  profile: 'profile',
  achievements: 'profile',
  stats: 'profile',
  leaderboard: 'leaderboard',
  'game-settings': 'settings',
  settings: 'settings',
};

export function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0].replace(/\/$/, '');
  return ALIASES[raw] ?? 'home';
}

export function href(route: Route): string {
  return route === 'home' ? '#' : `#${HASH[route]}`;
}

export function navigate(route: Route): void {
  window.location.hash = HASH[route];
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseHash);
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
