
import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import Home from "./pages/Home";
import Upload from "./pages/Upload";
import Explore from "./pages/Explore";

import VoiceAssistant from "./audio/hooks/VoiceAssistant";

import "./styles/themes.css";

function App() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("chitra-theme") || "light";
  });

  useEffect(() => {
    localStorage.setItem("chitra-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((currentTheme) =>
      currentTheme === "light" ? "dark" : "light"
    );
  };

  return (
    <BrowserRouter>
      <div className="app-shell" data-theme={theme}>
        <Routes>
          <Route
            path="/"
            element={
              <Home
                theme={theme}
                toggleTheme={toggleTheme}
              />
            }
          />

          <Route
            path="/upload"
            element={
              <Upload
                theme={theme}
                toggleTheme={toggleTheme}
              />
            }
          />

          <Route
            path="/explore"
            element={
              <Explore
                theme={theme}
                toggleTheme={toggleTheme}
              />
            }
          />
        </Routes>

        <VoiceAssistant />
      </div>
    </BrowserRouter>
  );
}

export default App;
