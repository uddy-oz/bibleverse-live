import { useCallback, useEffect, useRef, useState } from "react";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  abort(): void;
};

function recognitionClass() {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const errors: Record<string, string> = {
  "not-allowed": "Microphone access was denied.",
  "service-not-allowed": "Speech recognition permission was denied.",
  "audio-capture": "No microphone is available.",
  "no-speech": "No speech detected.",
  network: "Speech recognition lost its connection.",
};

export function useMicrophone(onFinal: (text: string) => void) {
  const [status, setStatus] = useState("Microphone off");
  const [active, setActive] = useState(false);
  const [transcript, setTranscript] = useState("");
  const current = useRef<Recognition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dispose = useCallback(() => {
    clearTimeout(timer.current);
    const recognition = current.current;
    current.current = null;
    if (!recognition) return;
    recognition.onstart = recognition.onend = recognition.onerror = recognition.onresult = null;
    try { recognition.abort(); } catch { /* The browser may have already stopped. */ }
  }, []);

  useEffect(() => dispose, [dispose]);

  function finish(message: string) {
    dispose();
    setActive(false);
    setStatus(message);
  }

  function start() {
    if (current.current) return;
    const Recognizer = recognitionClass();
    if (!Recognizer) {
      setStatus("Speech recognition is unavailable in this browser.");
      return;
    }
    try {
      const recognition = new Recognizer();
      current.current = recognition;
      recognition.continuous = recognition.interimResults = true;
      recognition.lang = "en-US";
      setActive(true);
      setTranscript("");
      setStatus("Waiting for microphone...");
      let last = { text: "", at: 0 };
      recognition.onstart = () => {
        if (current.current !== recognition) return;
        clearTimeout(timer.current);
        setStatus("Listening");
      };
      recognition.onresult = ({ resultIndex, results }) => {
        if (current.current !== recognition) return;
        const rows = Array.from(results).slice(resultIndex);
        const latest = rows.map((row) => row[0].transcript.trim()).join(" ").trim();
        if (latest) setTranscript(latest);
        const final = rows.filter((row) => row.isFinal).map((row) => row[0].transcript.trim()).join(" ").trim();
        const normalized = final.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
        const now = Date.now();
        if (normalized && (normalized !== last.text || now - last.at > 1500)) {
          last = { text: normalized, at: now };
          onFinal(final);
        }
      };
      recognition.onerror = ({ error }) => {
        if (current.current === recognition) finish(errors[error] ?? "Speech recognition stopped. Try again.");
      };
      recognition.onend = () => {
        if (current.current === recognition) finish("Microphone off");
      };
      timer.current = setTimeout(() => {
        if (current.current === recognition) finish("Microphone did not start. Check your browser permissions.");
      }, 15000);
      recognition.start();
    } catch {
      finish("Could not start the microphone.");
    }
  }
  return { active, status, transcript, start, stop: () => finish("Microphone off") };
}
