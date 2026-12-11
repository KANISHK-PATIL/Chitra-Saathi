import { useEffect, useMemo, useRef, useState } from "react";
import useHybridSpeech from "../../audio/hooks/useHybridSpeech";
import { deriveRelationsFromDescriptions } from "../utils/relations";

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
  onAnalysisUpdate,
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
  const silenceTimerRef = useRef(null);
  const accumulatedRef = useRef("");
  const [relationFrom, setRelationFrom] = useState("");
  const [relationTo, setRelationTo] = useState("");
  const [relationText, setRelationText] = useState("");
  const [relationBusy, setRelationBusy] = useState(false);
  const [relationVersion, setRelationVersion] = useState(0);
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
  const announcedIdRef = useRef("");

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
      const spokenId = announcedIdRef.current;
      const target = components.find((component) =>
        spokenId
          ? component.id === spokenId
          : announcedText.startsWith(component.name)
      );
      const extra = target ? connectionsSentence(target) : "";
      speak(`${announcedText}${extra}`);
      if (wantMicRef.current) scheduleMicRestart(1400);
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
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => {
      recognitionActiveRef.current = true;
      if (mountedRef.current) {
        setMicrophoneStatus("Microphone is on - listening");
      }
    };
    recognition.onresult = (event) => {
      let combined = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const alternative = event.results[i]?.[0];
        if (alternative?.transcript) combined += alternative.transcript + " ";
      }
      combined = combined.trim();
      if (!combined) return;
      accumulatedRef.current = combined;
      setStatus(`You said: ${combined}`);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(() => {
        silenceTimerRef.current = null;
        const finalText = (accumulatedRef.current || "").trim();
        accumulatedRef.current = "";
        if (!finalText) return;
        if (questionModeRef.current) {
          questionModeRef.current = false;
          if (finalText.split(/\s+/).length < 2) {
            busyRef.current = false;
            setStatus("I only heard part of your question. Please say it again.");
            return;
          }
          askQuestionRef.current(finalText);
          return;
        }
        runCommandRef.current(finalText);
      }, 2500);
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

  const edges = Array.isArray(analysis?.connections) ? analysis.connections : [];
  const storedRelations = useMemo(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.sessionStorage.getItem("chitra-relations");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [relationVersion]);
  const derivedRelations = useMemo(
    () => deriveRelationsFromDescriptions(components),
    [components]
  );
  const allEdges = useMemo(
    () => [...edges, ...derivedRelations, ...storedRelations],
    [edges, derivedRelations, storedRelations]
  );

  // Breadth-first search: level by level, so a component one hop away
  // always outranks one three hops away.
  const bfsNeighbours = (startId, maxHops = 2) => {
    const adjacency = new Map();
    for (const edge of allEdges) {
      const source = edge.from || edge.source_id;
      const target = edge.to || edge.target_id;
      if (!source || !target) continue;
      if (!adjacency.has(source)) adjacency.set(source, []);
      if (!adjacency.has(target)) adjacency.set(target, []);
      adjacency.get(source).push(target);
      adjacency.get(target).push(source);
    }
    const seen = new Set([startId]);
    const order = [];
    let frontier = [startId];
    for (let hop = 1; hop <= maxHops && frontier.length; hop += 1) {
      const next = [];
      for (const id of frontier) {
        for (const neighbour of adjacency.get(id) || []) {
          if (seen.has(neighbour)) continue;
          seen.add(neighbour);
          order.push(neighbour);
          next.push(neighbour);
        }
      }
      frontier = next;
    }
    return order;
  };

  const edgesFor = (componentId) =>
    allEdges.filter((edge) => {
      const source = edge.from || edge.source_id;
      const target = edge.to || edge.target_id;
      return source === componentId || target === componentId;
    });

  const nameOf = (componentId) =>
    components.find((component) => component.id === componentId)?.name ||
    "another component";

  const recordRelation = () => {
    if (relationBusy) return;
    if (!relationFrom || !relationTo || !relationText.trim()) {
      speak("Choose both components and type the relation.");
      return;
    }
    if (relationFrom === relationTo) {
      speak("Choose two different components.");
      return;
    }
    setRelationBusy(true);
    setStatus("Recording relation.");
    speak("Recording the relation.");
    fetch(`${apiBase}/correct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        analysis,
        corrections: {
          connections: [
            {
              from: relationFrom,
              to: relationTo,
              relationship: relationText.trim(),
            },
          ],
        },
      }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Correct failed (${response.status})`);
        return response.json();
      })
      .then((updated) => {
        if (typeof onAnalysisUpdate === "function") onAnalysisUpdate(updated);
        const added = (updated.connections || []).find(
          (edge) =>
            (edge.from || edge.source_id) === relationFrom &&
            (edge.to || edge.target_id) === relationTo &&
            edge.relationship === relationText.trim()
        );
        if (added && typeof window !== "undefined") {
          try {
            const existing = JSON.parse(
              window.sessionStorage.getItem("chitra-relations") || "[]"
            );
            window.sessionStorage.setItem(
              "chitra-relations",
              JSON.stringify([...existing, added])
            );
          } catch {
            // storage unavailable; the relation still exists in this render
          }
        }
        setRelationVersion((value) => value + 1);
        setRelationText("");
        setStatus("Relation recorded and marked for review.");
        speak(
          `Relation recorded. ${nameOf(relationFrom)} to ${nameOf(
            relationTo
          )}. It is marked for review.`
        );
      })
      .catch((error) => {
        console.warn("Relation failed:", error);
        setStatus("The relation could not be recorded.");
        speak("The relation could not be recorded.");
      })
      .finally(() => setRelationBusy(false));
  };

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
    const overview = (analysis?.diagram?.overview || "").trim();
    const parts = [`This is the diagram of ${title}.`];
    if (overview) parts.push(overview);
    if (components.length) {
      parts.push(`${components.length} components were identified.`);
      parts.push(
        `They are: ${components.map((component) => component.name).join(", ")}.`
      );
    } else if (labels.length) {
      parts.push(
        `No components were identified, but ${labels.length} text labels were recognised.`
      );
    }
    return parts.join(" ");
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
    speak(`${summaryText()} ${readingDisclaimer}`, () => readAt(0));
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
    const direct = edges.find((edge) => {
      const source = edge.from || edge.source_id;
      const target = edge.to || edge.target_id;
      return (
        (source === first.id && target === second.id) ||
        (source === second.id && target === first.id)
      );
    });
    if (direct) {
      speak(
        `${first.name} and ${second.name} are connected. ${direct.relationship}`
      );
      return;
    }
    const hops = bfsNeighbours(first.id, 3);
    if (hops.includes(second.id)) {
      speak(
        `${first.name} reaches ${second.name} through ${hops.indexOf(second.id) + 1} stored connection(s), but no direct relation is recorded.`
      );
      return;
    }
    speak(
      `No stored connection is available between ${first.name} and ${second.name}. Use the record relation form to add one.`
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

  const descriceConnections = (component) => {
    if (!component) return "";
    const linked = edgesFor(component.id);
    if (!linked.length) return "";
    const spoken = linked.slice(0, 4).map((edge) => {
      const source = edge.from || edge.source_id;
      const target = edge.to || edge.target_id;
      const other = source === component.id ? target : source;
      return `${nameOf(other)}. ${edge.relationship}`;
    });
    return ` Connected to ${spoken.join(" Also connected to ")}`;
  };

  const connectionsSentence = (component) => {
    if (!component) return "";
    const linked = edgesFor(component.id);
    if (!linked.length) return "";
    const parts = linked.slice(0, 4).map((edge) => {
      const source = edge.from || edge.source_id;
      const target = edge.to || edge.target_id;
      const other = source === component.id ? target : source;
      return `${nameOf(other)}. ${edge.relationship}`;
    });
    return ` Connected to ${parts.join(" Also connected to ")}`;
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

  const toMarkdown = (text) => {
    const out = [];
    const put = (line) => {
      if (out.length && out[out.length - 1] !== "") out.push("");
      out.push(line);
    };
    let inComponents = false;
    let inLabels = false;

    for (const raw of text.split("\n")) {
      const line = raw.trimEnd();
      if (!line) continue;
      const t = line.trim();

      if (/^Title:\s*/.test(t)) {
        put("# " + t.replace(/^Title:\s*/, ""));
        inComponents = false; inLabels = false; continue;
      }
      if (/^Diagram type:\s*/.test(t)) {
        put("**Diagram type:** " + t.replace(/^Diagram type:\s*/, "")); continue;
      }
      if (/^Overview:\s*/.test(t)) {
        put("## Overview"); put(t.replace(/^Overview:\s*/, "")); continue;
      }
      if (/^Image:\s*/.test(t)) {
        put("*Image: " + t.replace(/^Image:\s*/, "") + "*"); continue;
      }
      if (/^(Recognised|Recognized) text labels:?$/.test(t)) {
        put("## Recognised labels"); inLabels = true; inComponents = false; continue;
      }
      if (/^Higher-confidence readings/.test(t)) { put("### Higher confidence"); continue; }
      if (/^Lower-confidence/.test(t)) { put("### Lower confidence"); continue; }
      if (/^Components:?$/.test(t)) {
        put("## Components"); inComponents = true; inLabels = false; continue;
      }
      if (/^Relationships:?$/.test(t)) { put("## Relationships"); inComponents = false; continue; }
      if (/^Warnings:?$/.test(t)) { put("## Warnings"); inComponents = false; continue; }

      const numbered = t.match(/^(\d+)\.\s+(.*)$/);
      if (numbered && inComponents) {
        const name = numbered[2].split(". ")[0];
        put("### " + numbered[1] + ". " + name);
        const rest = numbered[2].slice(name.length + 2).trim();
        if (rest) put(rest);
        continue;
      }
      if (numbered && inLabels) { put("- " + numbered[2]); continue; }
      if (/^-\s+/.test(t)) { put(t); continue; }
      if (/^(OCR confidence is a heuristic|AI-generated descriptions)/.test(t)) {
        put("> " + t); continue;
      }
      put(t);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  };

  const toPdf = (text) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) {
      document.body.removeChild(frame);
      speak("This browser cannot create a PDF.");
      return;
    }
    doc.open();
    doc.write(
      "<!doctype html><html><head><meta charset='utf-8'><title>Diagram notes</title>" +
        "<style>body{font:14px/1.6 Georgia,serif;margin:36px;white-space:pre-wrap}" +
        "h1{font-size:15px;margin:0 0 18px}</style></head>" +
        "<body><h1>Diagram notes</h1><div id='n'></div></body></html>"
    );
    doc.close();
    doc.getElementById("n").textContent = text;
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        speak("This browser cannot create a PDF.");
      }
    };
    setTimeout(() => {
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    }, 60000);
  };

  const downloadNotes = async (format) => {
    if (!notesRef.current) {
      setStatus("Preparing notes.");
      speak("Preparing your notes.");
      try {
        const response = await fetch(`${apiBase}/export`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(analysis),
        });
        if (!response.ok) throw new Error(`Export failed (${response.status})`);
        notesRef.current = await response.text();
        setNotesReady(true);
      } catch {
        setStatus("Notes are unavailable right now.");
        speak("Notes are unavailable right now.");
        return;
      }
    }
    if (format === "pdf") {
      toPdf(notesRef.current);
      setStatus("Choose Save as PDF in the print dialog.");
      return;
    }
    const isMarkdown = format === "md";
    const payload = isMarkdown ? toMarkdown(notesRef.current) : notesRef.current;
    const blob = new Blob([payload], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = isMarkdown ? "diagram-notes.md" : "diagram-notes.txt";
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
    if (said.includes("speed up") || said.includes("faster") ||
        said.includes("fast") || said.includes("speed increase")) {
      adjustRate(1);
      return;
    }
    if (said.includes("slow") || said.includes("slower") ||
        said.includes("speed decrease")) {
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
    if (said.includes("download")) { downloadNotes("txt"); return; }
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
      announcedIdRef.current = event.detail?.id || "";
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
        <button type="button" onClick={() => downloadNotes("txt")} disabled={!notesReady}>
          Download notes (.txt)
        </button>
        <button type="button" onClick={() => downloadNotes("md")} disabled={!notesReady}>
          Download notes (.md)
        </button>
        <button type="button" onClick={() => downloadNotes("pdf")} disabled={!notesReady}>
          Download notes (.pdf)
        </button>
      </div>
      <div>
        <button type="button" onClick={startGuide}>Start voice guide</button>
      </div>
      <div>
        <label htmlFor="relation-from">Record a relation</label>
        <select
          id="relation-from"
          value={relationFrom}
          onChange={(event) => setRelationFrom(event.target.value)}
        >
          <option value="">From...</option>
          {components.map((component) => (
            <option key={component.id} value={component.id}>
              {component.name}
            </option>
          ))}
        </select>
        <select
          aria-label="To component"
          value={relationTo}
          onChange={(event) => setRelationTo(event.target.value)}
        >
          <option value="">To...</option>
          {components.map((component) => (
            <option key={component.id} value={component.id}>
              {component.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Relationship"
          type="text"
          value={relationText}
          placeholder="Blood flows from here into the right atrium."
          onChange={(event) => setRelationText(event.target.value)}
        />
        <button type="button" onClick={recordRelation} disabled={relationBusy}>
          Add relation
        </button>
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
