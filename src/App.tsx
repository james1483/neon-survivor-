import { useEffect } from 'react';
import { Background } from './components/Background';
import { Footer, Nav } from './components/Nav';
import { useRoute } from './lib/router';
import Home from './pages/Home';
import Play from './pages/Play';
import Shop from './pages/Shop';
import Profile from './pages/Profile';
import Leaderboard from './pages/Leaderboard';
import SettingsPage from './pages/Settings';

const TITLES = {
  home: 'Neon Survivor — Free Neon Arcade Survival Game',
  play: 'Play — Neon Survivor',
  shop: 'Hangar — Neon Survivor',
  profile: 'Profile — Neon Survivor',
  leaderboard: 'Leaderboard — Neon Survivor',
  settings: 'Settings — Neon Survivor',
} as const;

export default function App() {
  const route = useRoute();

  useEffect(() => {
    document.title = TITLES[route];
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    document.body.classList.toggle('in-game', route === 'play');
  }, [route]);

  if (route === 'play') return <Play />;

  return (
    <>
      <Background />
      <Nav route={route} />
      <main className="page" key={route}>
        {route === 'home' && <Home />}
        {route === 'shop' && <Shop />}
        {route === 'profile' && <Profile />}
        {route === 'leaderboard' && <Leaderboard />}
        {route === 'settings' && <SettingsPage />}
      </main>
      <Footer />
    </>
  );
}
