import { useEffect, useRef, useState } from "react";
import type { Utterance } from "./speech.ts";
import { localWhisper, startWhisper } from "./whisper.ts";

type RecognitionResult = { isFinal: boolean; length?: number; [index: number]: Utterance };
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: () => void;
  onend: () => void;
  onresult: (event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void;
  onerror: (event: { error: string }) => void;
  start(track: MediaStreamTrack): void;
  abort(): void;
};

function recognitionClass() {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

type Session = {
  signal: AbortSignal;
  status: (message: string) => void;
  fail: (message: string) => void;
  hear: (rows: Utterance[], final: boolean) => void;
};

function browserSpeech(track: MediaStreamTrack, session: Session) {
  const Recognizer = recognitionClass();
  if (!Recognizer) return session.fail("Browser speech unavailable. Try on-device speech.");
  const { signal, status, fail, hear } = session;
  let failures = 0;
  let timer: number;
  let current: Recognition | undefined;
  function release() {
    clearTimeout(timer);
    const old = current;
    current = undefined;
    try { old?.abort(); } catch { /* Already ended. */ }
  }
  signal.addEventListener("abort", release, { once: true });
  function start() {
    if (signal.aborted || !Recognizer) return;
    try {
      const engine = new Recognizer();
      current = engine;
      engine.continuous = engine.interimResults = true;
      engine.lang = "en-US";
      engine.maxAlternatives = 5;
      const started = Date.now();
      function retry() {
        if (current !== engine) return;
        release();
        if (Date.now() - started > 20000) failures = 0;
        if (++failures > 4) return fail("Browser transcription unavailable. Try on-device speech.");
        status("Transcription interrupted. Reconnecting...");
        timer = window.setTimeout(start, 400 * 2 ** (failures - 1));
      }
      engine.onstart = () => {
        if (current !== engine) return;
        clearTimeout(timer);
        status("Listening");
      };
      engine.onresult = ({ resultIndex, results }) => {
        if (current !== engine) return;
        const changed = Array.from(results).slice(resultIndex);
        for (const row of changed) {
          if (!row.isFinal) continue;
          const rows = Array.from({ length: Math.min(row.length ?? 1, 5) }, (_, i) => row[i]);
          if (rows[0]?.transcript.trim()) {
            failures = 0;
            status("Listening");
            hear(rows, true);
          } else status("Listening. No clear transcript returned.");
        }
        const interim = changed.filter(row => !row.isFinal).map(row => row[0].transcript).join(" ").trim();
        if (interim) hear([{ transcript: interim }], false);
      };
      engine.onerror = ({ error }) => {
        if (current !== engine) return;
        if (error === "audio-capture") fail("Microphone capture failed. Check your input.");
        else if (error === "not-allowed" || error === "service-not-allowed") fail("Browser transcription denied. Try on-device speech.");
        else retry();
      };
      engine.onend = retry;
      timer = window.setTimeout(retry, 12000);
      engine.start(track);
    } catch { fail("Could not start browser transcription. Try on-device speech."); }
  }
  start();
}

function deviceSpeech(session: Session, capture: () => Promise<MediaStreamAudioSourceNode | undefined>) {
  const { signal, status, fail, hear } = session;
  status("Loading on-device speech (41 MB model)...");
  const worker = new Worker(new URL("./transcribe.worker.ts", import.meta.url), { type: "module" });
  let timer = window.setTimeout(() => fail("Speech model timed out. Check your connection."), 110000);
  let pending: Float32Array | undefined;
  let busy = false;
  const ready = () => status("Listening on device");
  const send = (audio: Float32Array) => {
    busy = true;
    timer = window.setTimeout(() => fail("On-device transcription timed out."), 20000);
    worker.postMessage(audio, [audio.buffer]);
  };
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    worker.terminate();
  }, { once: true });
  worker.onerror = () => fail("On-device speech unavailable. Try Browser speech.");
  worker.onmessage = async ({ data }) => {
    if (signal.aborted) return;
    clearTimeout(timer);
    if (data.error) return fail(data.error);
    if (data.ready) {
      const source = await capture();
      if (!source || signal.aborted) return;
      try {
        await source.context.audioWorklet.addModule("/speech-segments.js");
        if (signal.aborted) return;
        const vad = new AudioWorkletNode(source.context, "speech-segments", { channelCount: 1, channelCountMode: "explicit" });
        vad.onprocessorerror = () => fail("Audio processing failed. Try Browser speech.");
        vad.port.onmessage = ({ data: audio }) => {
          if (signal.aborted) return;
          if (!busy) send(audio);
          else {
            if (pending) status("Transcription falling behind. Skipping older audio.");
            pending = audio;
          }
        };
        source.connect(vad).connect(source.context.destination);
        ready();
      } catch { fail("Audio processing unavailable. Try Browser speech."); }
    } else {
      busy = false;
      if (data.text) hear([{ transcript: data.text }], true);
      if (pending) {
        send(pending);
        pending = undefined;
      } else ready();
    }
  };
}

export function useMicrophone(onFinal: (rows: Utterance[]) => void) {
  const [status, setStatus] = useState("Microphone off");
  const [active, setActive] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [engine, setEngine] = useState(recognitionClass() ? "browser" : "device");
  const meter = useRef<HTMLMeterElement>(null);
  const current = useRef<AbortController | null>(null);

  function stop(message = "Microphone off") {
    current.current?.abort();
    current.current = null;
    setActive(false);
    setStatus(message);
  }
  useEffect(() => {
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      current.current?.abort();
    };
  }, []);

  function start() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const session: Session = {
      signal,
      fail: message => { if (!signal.aborted) stop(message); },
      status: message => { if (!signal.aborted) setStatus(message); },
      hear: (rows, final) => {
        if (signal.aborted) return;
        setTranscript(rows[0].transcript.trim().slice(-500));
        if (final) onFinal(rows);
      },
    };
    setActive(true);
    setTranscript("");
    if (localWhisper) {
      try {
        setStatus("Connecting to local WhisperLiveKit...");
        const timer = window.setTimeout(() => session.fail("Local WhisperLiveKit did not start."), 15000);
        const close = startWhisper(() => {
          clearTimeout(timer);
          session.status("Listening with local WhisperLiveKit");
        }, (text, final) => session.hear([{ transcript: text }], final), session.fail);
        signal.addEventListener("abort", () => { clearTimeout(timer); close(); }, { once: true });
      } catch { session.fail("Local WhisperLiveKit needs WebM support."); }
      return;
    }
    try {
      const audio = new AudioContext(engine === "device" ? { sampleRate: 16000 } : {});
      signal.addEventListener("abort", () => void audio.close(), { once: true });
      async function capture() {
        session.status("Waiting for microphone...");
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: {
            echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1,
          } });
          const release = () => stream.getTracks().forEach(track => track.stop());
          if (signal.aborted) { release(); return; }
          signal.addEventListener("abort", release, { once: true });
          const track = stream.getAudioTracks()[0];
          track.onended = () => session.fail("Microphone disconnected. Check your input and restart.");
          const source = audio.createMediaStreamSource(stream);
          const analyser = audio.createAnalyser();
          source.connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          const timer = window.setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            const rms = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
            if (meter.current) meter.current.value = Math.min(1, Math.sqrt(rms * 5));
          }, 100);
          signal.addEventListener("abort", () => clearInterval(timer), { once: true });
          return source;
        } catch (error) {
          session.fail(error instanceof DOMException && error.name === "NotAllowedError"
            ? "Microphone access was denied." : "Could not open microphone. Check your input.");
        }
      }
      void audio.resume().catch(() => session.fail("Audio suspended. Start listening again."));
      if (engine === "device") deviceSpeech(session, capture);
      else void capture().then(source => {
        if (source && !signal.aborted) browserSpeech(source.mediaStream.getAudioTracks()[0], session);
      });
    } catch { session.fail("Could not initialize audio in this browser."); }
  }
  return { active, status, transcript, engine, setEngine, meter, start, stop };
}
