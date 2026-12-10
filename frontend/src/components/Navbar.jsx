
import { useState } from "react";
import { Link } from "react-router-dom";
import VoiceAssistant from "../audio/hooks/VoiceAssistant";

function Navbar({ theme, toggleTheme }) {
  const [voiceOpen, setVoiceOpen] = useState(false);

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

      <div className="navbar-actions">
        <button
          type="button"
          className={`voice-nav-button ${voiceOpen ? "active" : ""}`}
          onClick={() => setVoiceOpen((open) => !open)}
          aria-label={voiceOpen ? "Close voice assistant" : "Open voice assistant"}
          aria-expanded={voiceOpen}
          title="Voice Assistant"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect
              x="9"
              y="2"
              width="6"
              height="13"
              rx="3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <button
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
        >
          {theme === "light" ? "☾" : "☀"}
        </button>

        {voiceOpen && (
          <div className="voice-nav-popover">
            <VoiceAssistant onClose={() => setVoiceOpen(false)} />
          </div>
        )}
      </div>
    </header>
  );
}

export default Navbar;
