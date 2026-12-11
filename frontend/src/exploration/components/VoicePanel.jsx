import { useEffect, useRef, useState } from "react";
import useHybridSpeech from "../../audio/hooks/useHybridSpeech";

const MAX_CHUNK = 300;
const EMPTY_COMPONENTS = [];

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

export default function VoicePanel({
  analysis,
  diagram,
  currentComponent,
  relatedComponents = [],
  text,
  language,
  selectedLanguage,
  onQuizMe,
}) {
  const components = diagram?.components ?? EMPTY_COMPONENTS;
  const labels = analysis?.labels || [];
  const hybrid = useHybridSpeech();
  const stopHybrid = hybrid.stop;

  const [status, setStatus] = useState("Voice guide is off.");
  const [microphoneStatus, setMicrophoneStatus] = useState("Microphone is off");
  const [notesReady, setNotesReady] = useState(false);
  const [rate, setRate] = useState(1);

  const indexRef = useRef(0);
  const wantMicRef = useRef(false);
  const recognitionRef = useRef(null);
  const recognitionActiveRef = useRef(false);
  const restartTimerRef = useRef(null);
  const chunkTimerRef = useRef(null);
  const speechRunRef = useRef(0);
  const busyRef = useRef(false);
  const audioActiveRef = useRef(false);
  const guideSpeakingRef = useRef(false);
  const externalAudioRef = useRef(false);
  const externalMicRef = useRef(false);
  const questionModeRef = useRef(false);
  const rateRef = useRef(rate);
  const mountedRef = useRef(false);
  const suppressSpeechRef = useRef(false);
  const notesRef = useRef("");
  const runCommandRef = useRef(() => {});
  const startMicRef = useRef(() => {});
  const askQuestionRef = useRef(() => {});
  const announceTextRef = useRef(() => {});

  const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

  const clearRestartTimer = () => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const scheduleMicRestart = (delay = 300) => {
    clearRestartTimer();
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (
        wantMicRef.current &&
        !guideSpeakingRef.current &&
        !externalAudioRef.current &&
        !externalMicRef.current
      ) {
        startMicRef.current();
      }
    }, delay);
  };

  const pauseRecognition = () => {
    clearRestartTimer();
    const recognition = recognitionRef.current;
    if (recognition) {
      try {
        recognition.abort();
      } catch {
        // Recognition may already have stopped.
      }
    }
    if (wantMicRef.current) {
      setMicrophoneStatus("Microphone is on - paused while speaking");
    } else {
      setMicrophoneStatus("Microphone is off");
    }
  };

  const stopSpeech = () => {
    speechRunRef.current += 1;
    if (chunkTimerRef.current) {
      clearTimeout(chunkTimerRef.current);
      chunkTimerRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    guideSpeakingRef.current = false;
  };

  const stopAllAudio = () => {
    window.speechSynthesis?.cancel();
    stopHybrid();
  };

  const speak = (text, onDone) => {
    if (suppressSpeechRef.current) return;
    stopHybrid();
    stopSpeech();
    guideSpeakingRef.current = true;
    pauseRecognition();
    if (typeof window === "undefined" || !window.speechSynthesis) {
      setStatus("This browser cannot speak text.");
      guideSpeakingRef.current = false;
      scheduleMicRestart();
      if (onDone) onDone();
      return;
    }
    const synth = window.speechSynthesis;
    const chunks = splitIntoChunks(text);
    let position = 0;
    const speechRun = speechRunRef.current;
    let completed = false;

    const finish = () => {
      if (completed || speechRun !== speechRunRef.current) return;
      completed = true;
      guideSpeakingRef.current = false;
      if (wantMicRef.current) {
        setMicrophoneStatus("Microphone is off");
        scheduleMicRestart(300);
      } else {
        setMicrophoneStatus("Microphone is off");
      }
      if (onDone) onDone();
    };

    const speakNextChunk = () => {
      if (speechRun !== speechRunRef.current) return;
      if (position >= chunks.length) {
        if (chunkTimerRef.current) {
          clearTimeout(chunkTimerRef.current);
          chunkTimerRef.current = null;
        }
        finish();
        return;
      }
      const chunk = chunks[position];
      position += 1;
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = "en-IN";
      utterance.rate = rateRef.current;
      const guardMs = Math.ceil(chunk.length / 12) * 1000 + 3000;
      chunkTimerRef.current = setTimeout(speakNextChunk, guardMs);
      const clearGuard = () => {
        if (chunkTimerRef.current) {
          clearTimeout(chunkTimerRef.current);
          chunkTimerRef.current = null;
        }
      };
      utterance.onend = () => {
        clearGuard();
        if (speechRun === speechRunRef.current) speakNextChunk();
      };
      utterance.onerror = () => {
        clearGuard();
        if (speechRun === speechRunRef.current) speakNextChunk();
      };
      synth.speak(utterance);
    };
    speakNextChunk();
  };

  useEffect(() => {
    announceTextRef.current = (announcedText) => {
      stopAllAudio();
      speak(announcedText);
    };
  });

  const stopMic = () => {
    wantMicRef.current = false;
    questionModeRef.current = false;
    busyRef.current = false;
    clearRestartTimer();
    setMicrophoneStatus("Microphone is off");
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognitionActiveRef.current = false;
    if (recognition) {
      window.dispatchEvent(new CustomEvent("chitra-microphone-stop", {
        detail: { owner: "voice-guide" },
      }));
    }
    try {
      recognition?.abort();
    } catch {
      // Recognition may already have stopped.
    }
  };

  const startMic = () => {
    if (
      !wantMicRef.current ||
      guideSpeakingRef.current ||
      externalAudioRef.current ||
      externalMicRef.current ||
      recognitionActiveRef.current ||
      recognitionRef.current
    ) {
      return;
    }
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatus("Speech recognition needs Chrome or Edge. Use the buttons instead.");
      setMicrophoneStatus("Microphone is off");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => {
      recognitionActiveRef.current = true;
      if (mountedRef.current) {
        setMicrophoneStatus("Microphone is on - listening");
      }
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (questionModeRef.current) {
        questionModeRef.current = false;
        if (transcript) {
          askQuestionRef.current(transcript);
        } else {
          busyRef.current = false;
          setStatus("I did not hear a question. Try again.");
        }
        return;
      }
      setStatus(`You said: ${transcript}`);
      runCommandRef.current(transcript);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed") {
        wantMicRef.current = false;
        clearRestartTimer();
        questionModeRef.current = false;
        busyRef.current = false;
        setMicrophoneStatus("Microphone is off");
        setStatus("Microphone permission denied. Use the buttons instead.");
      } else if (event.error === "no-speech") {
        scheduleMicRestart(400);
      }
    };
    recognition.onend = () => {
      recognitionActiveRef.current = false;
      const wasCurrentRecognition = recognitionRef.current === recognition;
      if (wasCurrentRecognition) {
        recognitionRef.current = null;
        window.dispatchEvent(new CustomEvent("chitra-microphone-stop", {
          detail: { owner: "voice-guide" },
        }));
      }
      if (!mountedRef.current) return;
      if (externalMicRef.current) {
        setMicrophoneStatus("Microphone is on - listening");
      } else if (guideSpeakingRef.current || externalAudioRef.current) {
        if (wantMicRef.current) {
          setMicrophoneStatus("Microphone is on - paused while speaking");
        }
      } else if (wantMicRef.current) {
        setMicrophoneStatus("Microphone is off");
      }
      if (wantMicRef.current) scheduleMicRestart(eventErrorNoSpeech ? 400 : 300);
    };
    let eventErrorNoSpeech = false;
    const originalOnError = recognition.onerror;
    recognition.onerror = (event) => {
      eventErrorNoSpeech = event.error === "no-speech";
      originalOnError(event);
    };
    recognitionRef.current = recognition;
    try {
      window.dispatchEvent(new CustomEvent("chitra-microphone-start", {
        detail: { owner: "voice-guide" },
      }));
      recognition.start();
    } catch {
      recognitionRef.current = null;
      recognitionActiveRef.current = false;
      window.dispatchEvent(new CustomEvent("chitra-microphone-stop", {
        detail: { owner: "voice-guide" },
      }));
      setMicrophoneStatus("Microphone is off");
      if (questionModeRef.current) {
        questionModeRef.current = false;
        busyRef.current = false;
      }
      if (wantMicRef.current) scheduleMicRestart(300);
    }
  };
  useEffect(() => {
    startMicRef.current = startMic;
  });

  const searchableComponents = [
    ...new Map(
      [...components, ...relatedComponents].map((component) => [
        component.id,
        component,
      ])
    ).values(),
  ];

  const findMatches = (spoken) => {
    const said = clean(spoken);
    if (!said) return [];
    const digits = said.match(/\b(\d+)\b/);
    if (digits) {
      const byNumber = searchableComponents[Number(digits[1]) - 1];
      if (byNumber) return [byNumber];
    }
    for (const [word, value] of Object.entries(NUMBER_WORDS)) {
      if (new RegExp(`\\b${word}\\b`).test(said)) {
        const byWord = searchableComponents[value - 1];
        if (byWord) return [byWord];
      }
    }
    const exact = searchableComponents.filter((component) => clean(component.name) === said);
    if (exact.length) return exact;
    const partial = searchableComponents.filter(
      (component) =>
        said.includes(clean(component.name)) ||
        clean(component.name).includes(said)
    );
    if (partial.length) return partial;
    const squeezed = said.replace(/ /g, "");
    return searchableComponents.filter(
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
      return `${title} has ${components.length} components.`;
    }
    if (labels.length) {
      return `${title} has no components, but ${labels.length} text labels were recognised.`;
    }
    return `${title} has no components and no text labels.`;
  };

  const readingDisclaimer =
    "This description was generated automatically and may not be fully accurate.";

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
      speak(summaryText());
      return;
    }
    indexRef.current = 0;
    speak(readingDisclaimer, () => readAt(0));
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

  const pauseGuide = () => {
    stopSpeech();
    setStatus("Speech stopped. Resume will repeat the current component.");
    if (wantMicRef.current) scheduleMicRestart(300);
  };

  const resumeGuide = () => {
    readCurrent();
  };

  const adjustRate = (direction) => {
    const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2];
    const currentSpeedIndex = speeds.indexOf(rateRef.current);
    const nextSpeedIndex = Math.max(
      0,
      Math.min(speeds.length - 1, currentSpeedIndex + direction)
    );
    const nextRate = speeds[nextSpeedIndex];
    rateRef.current = nextRate;
    setRate(nextRate);
    setStatus(`Speech speed set to ${nextRate}x.`);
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

  const finishQuestion = () => {
    busyRef.current = false;
  };

  const askQuestion = (question) => {
    if (!question || !busyRef.current) return;
    setStatus(`You asked: ${question}`);
    stopHybrid();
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
        speak(
          `${result.answer}${tail} This answer comes from an unverified analysis.`,
          finishQuestion
        );
      })
      .catch(() => {
        setStatus("The question service is unavailable.");
        speak(
          "The question service is unavailable. You can type your question in the diagram chat instead.",
          finishQuestion
        );
      });
  };

  const handleDoubt = () => {
    if (busyRef.current) return;
    stopAllAudio();
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatus("Spoken questions need Chrome or Edge.");
      speak(
        "Spoken questions need Chrome or Edge. You can type your doubt in the chat box."
      );
      return;
    }
    busyRef.current = true;
    wantMicRef.current = true;
    questionModeRef.current = true;
    setStatus("Listening for your question.");
    speak("Listening for your question.");
  };

  const listenForQuestion = handleDoubt;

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
        speak("Your notes are ready. Say download to save them.");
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

  useEffect(() => {
    askQuestionRef.current = askQuestion;
  });

  const handleCommand = (raw) => {
    const said = clean(raw);
    if (!said) return;
    if (said.includes("help") || said.includes("command")) {
      speak(
        "You can say: read from the beginning, next, previous, repeat, pause, resume, play, speed up, slow down, stop, quiz me, notes, download, I have a doubt, or a component name."
      );
      return;
    }
    if (said.includes("stop") || said.includes("quiet")) {
      stopSpeech();
      stopMic();
      setStatus("Stopped. Press Start voice guide to continue.");
      return;
    }
    if (said === "pause" || said.startsWith("pause ")) { pauseGuide(); return; }
    if (said === "resume" || said.startsWith("resume ")) { resumeGuide(); return; }
    if (said === "play" || said.startsWith("play ")) { readCurrent(); return; }
    if (said.includes("speed up") || said.includes("faster")) {
      adjustRate(1);
      return;
    }
    if (said.includes("slow down") || said.includes("slower")) {
      adjustRate(-1);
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

  useEffect(() => {
    runCommandRef.current = handleCommand;
  });

  const startGuide = () => {
    stopAllAudio();
    indexRef.current = 0;
    wantMicRef.current = true;
    setStatus("Voice guide is on.");
    speak(
      `How can I help you? You can say read from the beginning, next, previous, repeat, pause, resume, play, speed up, slow down, stop, quiz me, notes, I have a doubt, or a component name. ${summaryText()}`
    );
  };

  const handleStop = () => {
    stopAllAudio();
    stopSpeech();
    stopMic();
    setStatus("Stopped. Press Start voice guide to continue.");
  };

  const handleRateChange = (event) => {
    const nextRate = Number(event.target.value);
    rateRef.current = nextRate;
    setRate(nextRate);
  };

  useEffect(() => {
    if (currentComponent) {
      const index = components.findIndex(
        (component) => component.id === currentComponent.id
      );
      if (index >= 0) indexRef.current = index;
    }
  }, [components, currentComponent]);

  useEffect(() => {
    stopHybrid();
    return () => stopHybrid();
  }, [text, language, stopHybrid]);

  useEffect(() => {
    const isActive = hybrid.status === "loading" || hybrid.status === "speaking";
    if (isActive && !audioActiveRef.current) {
      audioActiveRef.current = true;
      window.dispatchEvent(new CustomEvent("chitra-audio-start"));
    } else if (!isActive && audioActiveRef.current) {
      audioActiveRef.current = false;
      window.dispatchEvent(new CustomEvent("chitra-audio-stop"));
    }
  }, [hybrid.status]);

  useEffect(() => () => {
    if (audioActiveRef.current) {
      window.dispatchEvent(new CustomEvent("chitra-audio-stop"));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onVoiceCommand = (event) => {
      if (typeof event.detail === "string") {
        suppressSpeechRef.current = Boolean(event.relayAcknowledgement);
        try {
          runCommandRef.current(event.detail);
        } finally {
          suppressSpeechRef.current = false;
        }
      }
    };
    const onAnnounce = (event) => {
      const announcedText = event.detail?.text;
      if (!announcedText) return;
      announceTextRef.current(announcedText);
    };
    const onAudioStart = () => {
      externalAudioRef.current = true;
      stopSpeech();
      pauseRecognition();
    };
    const onAudioStop = () => {
      externalAudioRef.current = false;
      if (wantMicRef.current) {
        setMicrophoneStatus("Microphone is off");
        scheduleMicRestart(300);
      }
    };
    const onMicrophoneStart = (event) => {
      if (event.detail?.owner === "voice-guide") return;
      externalMicRef.current = true;
      stopSpeech();
      pauseRecognition();
      setMicrophoneStatus("Microphone is on - listening");
    };
    const onMicrophoneStop = (event) => {
      if (event.detail?.owner === "voice-guide") return;
      externalMicRef.current = false;
      if (wantMicRef.current) {
        setMicrophoneStatus("Microphone is off");
        scheduleMicRestart(300);
      }
    };

    window.addEventListener("chitra-voice-command", onVoiceCommand);
    window.addEventListener("chitra-announce", onAnnounce);
    window.addEventListener("chitra-audio-start", onAudioStart);
    window.addEventListener("chitra-audio-stop", onAudioStop);
    window.addEventListener("chitra-microphone-start", onMicrophoneStart);
    window.addEventListener("chitra-microphone-stop", onMicrophoneStop);

    const recognitionRefForCleanup = recognitionRef;
    const wantMicRefForCleanup = wantMicRef;
    const activeRefForCleanup = recognitionActiveRef;
    const restartTimerRefForCleanup = restartTimerRef;
    const chunkTimerRefForCleanup = chunkTimerRef;
    const speechRunRefForCleanup = speechRunRef;
    const mountedRefForCleanup = mountedRef;
    const suppressSpeechRefForCleanup = suppressSpeechRef;
    return () => {
      window.removeEventListener("chitra-voice-command", onVoiceCommand);
      window.removeEventListener("chitra-announce", onAnnounce);
      window.removeEventListener("chitra-audio-start", onAudioStart);
      window.removeEventListener("chitra-audio-stop", onAudioStop);
      window.removeEventListener("chitra-microphone-start", onMicrophoneStart);
      window.removeEventListener("chitra-microphone-stop", onMicrophoneStop);
      mountedRefForCleanup.current = false;
      suppressSpeechRefForCleanup.current = false;
      wantMicRefForCleanup.current = false;
      activeRefForCleanup.current = false;
      speechRunRefForCleanup.current += 1;
      const recognition = recognitionRefForCleanup.current;
      recognitionRefForCleanup.current = null;
      if (recognition) {
        window.dispatchEvent(new CustomEvent("chitra-microphone-stop", {
          detail: { owner: "voice-guide" },
        }));
      }
      const restartTimer = restartTimerRefForCleanup.current;
      restartTimerRefForCleanup.current = null;
      const chunkTimer = chunkTimerRefForCleanup.current;
      chunkTimerRefForCleanup.current = null;
      if (restartTimer) clearTimeout(restartTimer);
      if (chunkTimer) clearTimeout(chunkTimer);
      try {
        recognition?.abort();
      } catch {
        // Recognition may already have stopped.
      }
      window.speechSynthesis?.cancel();
    };
  }, []);

  return (
    <section className="audio-panel" aria-label="Audio explanation">
      <h3>Listen to explanation</h3>
      <p>{selectedLanguage?.label || language}</p>
      <p role="status" aria-live="polite">
        {hybrid.status === "loading" && "Generating audio..."}
        {hybrid.status === "speaking" && "Speaking..."}
        {hybrid.status === "paused" && "Paused"}
        {hybrid.status === "completed" && "Explanation completed"}
        {hybrid.status === "error" && hybrid.error}
        {hybrid.status === "idle" && status}
      </p>
      <div>
        <button
          type="button"
          onClick={() => {
            stopAllAudio();
            if (!text) return;
            hybrid.speak({ text, language, pace: rate });
          }}
          disabled={!text || hybrid.status === "loading"}
        >
          Play
        </button>
        <button
          type="button"
          onClick={hybrid.pause}
          disabled={hybrid.status !== "speaking"}
        >
          Pause
        </button>
        <button
          type="button"
          onClick={hybrid.resume}
          disabled={hybrid.status !== "paused"}
        >
          Resume
        </button>
        <button
          type="button"
          onClick={() => {
            stopAllAudio();
            hybrid.replay();
          }}
          disabled={!text}
        >
          Replay
        </button>
        <button type="button" onClick={handleStop}>Stop</button>
      </div>
      <div>
        <button
          type="button"
          onClick={() => {
            stopAllAudio();
            readAll();
          }}
        >
          Read from start
        </button>
        <button type="button" onClick={goPrevious}>Previous</button>
        <button type="button" onClick={goNext}>Next</button>
        <button type="button" onClick={handleDoubt}>I have a doubt</button>
        <button type="button" onClick={() => handleCommand("quiz me")}>
          Quiz me
        </button>
        <button type="button" onClick={fetchNotes}>Notes</button>
        <button type="button" onClick={downloadNotes} disabled={!notesReady}>
          Download notes (.txt)
        </button>
      </div>
      <div>
        <button type="button" onClick={startGuide}>Start voice guide</button>
      </div>
      <p>{microphoneStatus}</p>
      <label htmlFor="speech-speed">Speed</label>
      <input
        id="speech-speed"
        type="range"
        min="0.75"
        max="2"
        step="0.25"
        value={rate}
        onChange={handleRateChange}
        aria-valuetext={`${rate} times speed`}
      />
      <span aria-hidden="true">{rate}x</span>
      <p>
        <small>
          Speech recognition works in Chrome and Edge and needs microphone
          permission.
        </small>
      </p>
    </section>
  );
}
