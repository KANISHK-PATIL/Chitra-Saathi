import { useRef, useState } from "react";

const MAX_CHUNK = 300;

const clean = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function splitIntoChunks(text) {
  const sentences = String(text || "").split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    if ((`${current} ${sentence}`).trim().length <= MAX_CHUNK) {
      current = `${current} ${sentence}`.trim();
    } else {
      if (current) chunks.push(current);
      if (sentence.length <= MAX_CHUNK) {
        current = sentence;
      } else {
        for (let i = 0; i < sentence.length; i += MAX_CHUNK) {
          chunks.push(sentence.slice(i, i + MAX_CHUNK));
        }
        current = "";
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [String(text || "")];
}

export default function VoiceLearningBar({ analysis, diagram, onQuizMe }) {
  const components = diagram?.components || [];
  const labels = analysis?.labels || [];

  const [status, setStatus] = useState("Voice guide is off.");
  const [listening, setListening] = useState(false);
  const [notesReady, setNotesReady] = useState(false);

  const indexRef = useRef(0);
  const wantMicRef = useRef(false);
  const recognitionRef = useRef(null);
  const chunkTimerRef = useRef(null);
  const notesRef = useRef("");
  const runCommandRef = useRef(() => {});

  const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

  const stopSpeech = () => {
    if (chunkTimerRef.current) {
      clearTimeout(chunkTimerRef.current);
      chunkTimerRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  };

  const speak = (text, onDone) => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      setStatus("This browser cannot speak text.");
      if (onDone) onDone();
      return;
    }
    const synth = window.speechSynthesis;
    stopSpeech();
    const chunks = splitIntoChunks(text);
    let position = 0;

    const speakNextChunk = () => {
      if (position >= chunks.length) {
        if (chunkTimerRef.current) {
          clearTimeout(chunkTimerRef.current);
          chunkTimerRef.current = null;
        }
        if (onDone) onDone();
        return;
      }
      const chunk = chunks[position];
      position += 1;
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = "en-IN";
      utterance.rate = 1;
      const guardMs = Math.ceil(chunk.length / 12) * 1000 + 3000;
      chunkTimerRef.current = setTimeout(speakNextChunk, guardMs);
      const clearGuard = () => {
        if (chunkTimerRef.current) {
          clearTimeout(chunkTimerRef.current);
          chunkTimerRef.current = null;
        }
      };
      utterance.onend = () => { clearGuard(); speakNextChunk(); };
      utterance.onerror = () => { clearGuard(); speakNextChunk(); };
      synth.speak(utterance);
    };
    speakNextChunk();
  };

  const stopMic = () => {
    wantMicRef.current = false;
    setListening(false);
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    try { recognition?.stop(); } catch { /* already stopped */ }
  };

  const startMic = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatus("Speech recognition needs Chrome or Edge. Use the buttons instead.");
      return;
    }
    wantMicRef.current = true;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      setStatus(`You said: ${transcript}`);
      runCommandRef.current(transcript);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed") {
        wantMicRef.current = false;
        setListening(false);
        setStatus("Microphone permission denied. Please use the buttons.");
      } else if (event.error === "no-speech") {
        setStatus("I did not hear anything. Try again, or use the buttons.");
      }
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const canRestart =
        wantMicRef.current &&
        !(window.speechSynthesis && window.speechSynthesis.speaking);
      if (canRestart) {
        try { startMic(); } catch { /* ignore */ }
      }
    };
    recognitionRef.current = recognition;
    try { recognition.start(); } catch { setListening(false); }
  };

  const findMatches = (spoken) => {
    const said = clean(spoken);
    if (!said) return [];
    const digits = said.match(/\b(\d+)\b/);
    if (digits) {
      const byNumber = components[Number(digits[1]) - 1];
      if (byNumber) return [byNumber];
    }
    for (const [word, value] of Object.entries(NUMBER_WORDS)) {
      if (new RegExp(`\\b${word}\\b`).test(said)) {
        const byWord = components[value - 1];
        if (byWord) return [byWord];
      }
    }
    const exact = components.filter((component) => clean(component.name) === said);
    if (exact.length) return exact;
    const partial = components.filter(
      (component) =>
        said.includes(clean(component.name)) ||
        clean(component.name).includes(said)
    );
    if (partial.length) return partial;
    const squeezed = said.replace(/ /g, "");
    return components.filter(
      (component) => clean(component.name).replace(/ /g, "") === squeezed
    );
  };

  const describe = (component) =>
    component.detailedDescription ||
    component.description ||
    "No description is available for this component.";

  const summaryText = () => {
    const title = analysis?.diagram?.title || "This diagram";
    if (components.length) {
      const names = components.slice(0, 8).map((c) => c.name).join(", ");
      return `${title} has ${components.length} components: ${names}.`;
    }
    if (labels.length) {
      const labelNames = labels.slice(0, 10).map((l) => l.text).join(", ");
      return `${title} has no components, but ${labels.length} text labels were recognised: ${labelNames}.`;
    }
    return `${title} has no components and no text labels.`;
  };

  const reviewWarning =
    "Descriptions come from OCR and AI and are not verified. Please check them.";

  const readAt = (index) => {
    if (index >= components.length) {
      speak("That was the last component.");
      return;
    }
    indexRef.current = index;
    const component = components[index];
    speak(`${component.name}. ${describe(component)}`, () => readAt(index + 1));
  };

  const readAll = () => {
    if (!components.length) {
      speak(`${summaryText()} ${reviewWarning}`);
      return;
    }
    indexRef.current = 0;
    speak(`${summaryText()} ${reviewWarning} Reading from the beginning.`, () => readAt(0));
  };

  const readCurrent = () => {
    const component = components[indexRef.current];
    if (!component) {
      speak("There are no components to read.");
      return;
    }
    speak(`${component.name}. ${describe(component)}`);
  };

  const goNext = () => {
    if (!components.length) { speak("There are no components."); return; }
    indexRef.current = Math.min(indexRef.current + 1, components.length - 1);
    readCurrent();
  };

  const goPrevious = () => {
    if (!components.length) { speak("There are no components."); return; }
    indexRef.current = Math.max(indexRef.current - 1, 0);
    readCurrent();
  };

  const handleRelation = (spoken) => {
    const said = clean(spoken);
    const after = said.split("between")[1] || "";
    const parts = after.split(/\band\b|\bto\b/).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) {
      speak("Say it like this: relation between the left atrium and the left ventricle.");
      return;
    }
    const first = findMatches(parts[0])[0];
    const secondName = parts.slice(1).join(" ");
    const second = findMatches(secondName)[0];
    if (!first || !second) {
      speak(`I could not find ${!first ? parts[0] : secondName} in this diagram.`);
      return;
    }
    speak(
      `I found ${first.name} and ${second.name}, but no stored connection is available in this analysis, so I cannot describe their relation.`
    );
  };

  const askQuestion = (question) => {
    setStatus(`Asking: ${question}`);
    speak("Checking your question.");
    fetch(`${apiBase}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysis, question }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Chat failed (${response.status})`);
        return response.json();
      })
      .then((result) => {
        const referenced = (result.references || [])
          .map((reference) => {
            if (reference.type === "component") {
              return components.find((item) => item.id === reference.id)?.name;
            }
            if (reference.type === "label") {
              return labels.find((item) => item.id === reference.id)?.text;
            }
            return null;
          })
          .filter(Boolean);
        const tail = referenced.length
          ? ` This answer refers to ${referenced.slice(0, 4).join(", ")}.`
          : "";
        setStatus(result.answer);
        speak(`${result.answer}${tail} This answer comes from an unverified analysis.`);
      })
      .catch(() => {
        speak(
          "The question service is unavailable. You can type your question in the diagram chat instead."
        );
      });
  };

  const listenForQuestion = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      speak("Speech recognition is not available. Please type your question in the chat.");
      return;
    }
    wantMicRef.current = false;
    const existing = recognitionRef.current;
    recognitionRef.current = null;
    try { existing?.stop(); } catch { /* ignore */ }
    setTimeout(() => {
      const questionRecognition = new SpeechRecognition();
      questionRecognition.lang = "en-IN";
      questionRecognition.continuous = false;
      questionRecognition.interimResults = false;
      questionRecognition.onresult = (event) => {
        const question = event.results?.[0]?.[0]?.transcript || "";
        if (question) askQuestion(question);
      };
      questionRecognition.onerror = () => {
        speak("I did not catch the question. Please try again or use the chat.");
      };
      questionRecognition.onend = () => {
        setListening(false);
        if (wantMicRef.current) {
          try { startMic(); } catch { /* ignore */ }
        }
      };
      setListening(true);
      try { questionRecognition.start(); } catch { setListening(false); }
    }, 1200);
  };

  const fetchNotes = () => {
    setStatus("Preparing notes.");
    speak("Preparing your notes.");
    fetch(`${apiBase}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(analysis),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Export failed (${response.status})`);
        return response.text();
      })
      .then((text) => {
        notesRef.current = text;
        setNotesReady(true);
        speak(`${text.slice(0, 800)} Say download to save your notes.`);
      })
      .catch(() => {
        speak("Notes are unavailable right now.");
        setStatus("Notes are unavailable right now.");
      });
  };

  const downloadNotes = () => {
    if (!notesRef.current) {
      speak("There are no notes yet. Say notes first.");
      return;
    }
    const blob = new Blob([notesRef.current], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "diagram-notes.txt";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatus("Notes downloaded.");
  };

  const handleCommand = (raw) => {
    const said = clean(raw);
    if (!said) return;
    if (said.includes("help") || said.includes("command")) {
      speak(
        "You can say: read from the beginning, next, previous, repeat, stop, quiz me, I have a doubt, notes, download, or a component name."
      );
      return;
    }
    if (said.includes("stop") || said.includes("quiet")) {
      stopSpeech();
      stopMic();
      setStatus("Stopped. Press Start voice guide to continue.");
      return;
    }
    if (said.includes("repeat") || said.includes("again")) { readCurrent(); return; }
    if (said.includes("next")) { goNext(); return; }
    if (said.includes("previous") || said.includes("go back")) { goPrevious(); return; }
    if (said.includes("relation") || said.includes("related") || said.includes("connection")) {
      handleRelation(raw); return;
    }
    if (said.includes("quiz")) {
      if (typeof onQuizMe === "function") {
        onQuizMe();
        speak("Starting quiz.");
      } else {
        speak("Quiz mode is not ready yet.");
      }
      return;
    }
    if (said.includes("doubt") || said.includes("question") || said.includes("ask")) {
      speak("Ready. What is your question?");
      setStatus("Listening for your question. Say stop to cancel.");
      listenForQuestion();
      return;
    }
    if (said.includes("note")) { fetchNotes(); return; }
    if (said.includes("download")) { downloadNotes(); return; }
    if (said.includes("read") || said.includes("start") || said.includes("beginning")) {
      readAll(); return;
    }
    const matches = findMatches(raw);
    if (matches.length === 1) {
      indexRef.current = Math.max(components.indexOf(matches[0]), 0);
      speak(`Selecting ${matches[0].name}. ${describe(matches[0])}`);
      return;
    }
    if (matches.length > 1) {
      const options = matches.slice(0, 3).map((component) => component.name).join(", ");
      speak(`I found ${matches.length} possible matches: ${options}. Please say one of them.`);
      return;
    }
    speak("I did not find that component. Say help for the list of commands.");
  };

  runCommandRef.current = handleCommand;

  const startGuide = () => {
    indexRef.current = 0;
    wantMicRef.current = true;
    setStatus("Voice guide is on.");
    speak(
      `How can I help you? You can say help, read from the beginning, next, previous, repeat, stop, quiz me, I have a doubt, notes, or a component name. ${summaryText()}`
    );
    setTimeout(() => {
      const notSpeaking = !(window.speechSynthesis && window.speechSynthesis.speaking);
      if (wantMicRef.current && !recognitionRef.current && notSpeaking) {
        try { startMic(); } catch { /* ignore */ }
      }
    }, 9000);
  };

  const handleStop = () => {
    stopSpeech();
    stopMic();
    setStatus("Stopped. Press Start voice guide to continue.");
  };

  return (
    <section className="voice-guide" aria-label="Voice learning guide">
      <h3>Voice guide</h3>
      <p role="status" aria-live="polite">{status}</p>
      <p>{listening ? "Microphone is listening." : "Microphone is off."}</p>
      <div>
        <button type="button" onClick={startGuide}>Start voice guide</button>
        <button type="button" onClick={readAll}>Read from start</button>
        <button type="button" onClick={goPrevious}>Previous</button>
        <button type="button" onClick={goNext}>Next</button>
        <button type="button" onClick={readCurrent}>Repeat</button>
        <button type="button" onClick={handleStop}>Stop</button>
      </div>
      <div>
        <button type="button" onClick={() => handleCommand("quiz me")}>Quiz me</button>
        <button type="button" onClick={fetchNotes}>Notes</button>
        <button type="button" onClick={downloadNotes} disabled={!notesReady}>
          Download notes (.txt)
        </button>
      </div>
      <p>
        <small>
          Speech recognition works in Chrome and Edge and needs microphone
          permission. Descriptions come from OCR and AI and are not verified.
        </small>
      </p>
    </section>
  );
}
