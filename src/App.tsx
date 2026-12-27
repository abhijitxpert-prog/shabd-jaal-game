import { useCallback, useEffect, useState } from 'react';
import { HomePage } from './pages/HomePage';
import { TvPage } from './pages/TvPage';
import { PlayPage } from './pages/PlayPage';

function getPathname(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

export function App() {
  const [pathname, setPathname] = useState<string>(() => getPathname());

  useEffect(() => {
    const onPopState = () => setPathname(getPathname());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    window.history.pushState({}, '', to);
    setPathname(getPathname());
  }, []);

  if (pathname === '/tv') {
    return <TvPage navigate={navigate} />;
  }
  if (pathname === '/play') {
    return <PlayPage navigate={navigate} />;
  }
  return <HomePage navigate={navigate} />;
}

export default App;
