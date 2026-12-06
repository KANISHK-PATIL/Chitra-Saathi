
import { useEffect, useState } from 'react';
import Home from './pages/Home';
import './styles/themes.css';

function App() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('chitra-theme') || 'light';
  });

  useEffect(() => {
    localStorage.setItem('chitra-theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((currentTheme) =>
      currentTheme === 'light' ? 'dark' : 'light'
    );
  };

  return (
    <div className="app-shell" data-theme={theme}>
      <Home theme={theme} toggleTheme={toggleTheme} />
    </div>
  );
}

export default App;
