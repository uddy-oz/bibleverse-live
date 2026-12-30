// WhisperLiveKit's /v1/listen WebSocket accepts a continuous WebM/Opus
// stream in its default FFmpeg mode. Only use the operator's local server.
export const localWhisper = new URLSearchParams(location.search).get("speech") === "whisper";

export function startWhisper(ready: () => void, heard: (text: string, final: boolean) => void,
  failed: (reason: string) => void) {
  const mimeType = "audio/webm;codecs=opus";
  if (!navigator.mediaDevices || !window.MediaRecorder || !MediaRecorder.isTypeSupported(mimeType)) {
    throw new Error("WebM recording unavailable");
  }
  const url = new URL("ws://127.0.0.1:8000/v1/listen");
  url.searchParams.set("language", "en");
  url.searchParams.set("context", "Bible readings, Revelation, Genesis, Psalms, John, Corinthians, Philippians, chapter, verse");
  url.searchParams.set("interim_results", "true");
  url.searchParams.set("endpointing", "500");
  const socket = new WebSocket(url);
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let stopped = false;
  let sentence = "";
  let settle: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    clearTimeout(settle);
    if (!stopped && sentence) heard(sentence, true);
    sentence = "";
  }
  function stop() {
    stopped = true;
    clearTimeout(settle);
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
    socket.close();
  }
  function fail(message: string) {
    if (stopped) return;
    stop();
    failed(message);
  }
  socket.onerror = socket.onclose = () => fail("Local WhisperLiveKit unavailable. Check port 8000 or reopen without ?speech=whisper.");
  socket.onopen = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = ({ data }) => {
        if (stopped || !data.size || socket.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 1024 * 1024) return fail("WhisperLiveKit connection stalled.");
        socket.send(data);
      };
      recorder.onerror = () => fail("Audio recording stopped.");
      recorder.onstop = () => fail("Microphone off");
      recorder.start(250);
      ready();
    } catch { fail("Could not access microphone. Check permissions and input device."); }
  };
  socket.onmessage = ({ data }) => {
    try {
      const event = JSON.parse(data);
      if (event.type === "Error") return fail("WhisperLiveKit transcription failed.");
      if (event.type !== "Results") return;
      const part = event.channel?.alternatives?.[0]?.transcript?.trim();
      if (part) {
        const phrase = (sentence + " " + part).trim().slice(-500);
        heard(phrase, false);
        clearTimeout(settle);
        if (event.is_final) sentence = phrase;
        settle = setTimeout(flush, 1200);
      }
      if (event.speech_final) flush();
    } catch { fail("Unexpected WhisperLiveKit response."); }
  };
  return stop;
}
