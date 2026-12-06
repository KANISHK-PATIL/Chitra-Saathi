
import { Link } from 'react-router-dom';

function Navbar({ theme, toggleTheme }) {
  return (
    <header className="navbar">
      <Link to="/" className="brand">
        chitra<span>saathi.</span>
      </Link>

      <nav className="nav-links">
        <a href="/#foundation">Our Foundation</a>
        <a href="/#features">Features</a>
        <a href="/#how-it-works">How It Works</a>
        

      </nav>

      

        <button
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
        >
          {theme === 'light' ? '☾' : '☀'}
        </button>
      
    </header>
  );
}

export default Navbar;
