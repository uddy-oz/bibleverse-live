// Mono 16 kHz. Keep a short lead-in so quiet consonants aren't lost when
// energy crosses the adaptive threshold. Process only in on-device mode.
class SpeechSegments extends AudioWorkletProcessor {
  samples = new Float32Array(8 * 16000 + 128);
  size = 0;
  quiet = 0;
  voiced = 0;
  floor = 0.002;

  process([channels]) {
    const frame = channels[0];
    if (!frame) return true;
    let energy = 0;
    for (const sample of frame) energy += sample * sample;
    const rms = Math.sqrt(energy / frame.length);
    const speaking = rms > Math.max(0.005, this.floor * 2.8);
    if (!this.voiced) this.floor += 0.015 * (Math.min(rms, 2 * this.floor) - this.floor);
    this.samples.set(frame, this.size);
    this.size += frame.length;
    if (speaking) {
      this.voiced += frame.length;
      this.quiet = 0;
    } else this.quiet += frame.length;
    if (this.size >= 128000 || (this.voiced && this.quiet >= 8800)) {
      if (this.voiced >= 1600) {
        const audio = this.samples.slice(0, this.size);
        this.port.postMessage(audio, [audio.buffer]);
      }
      const overlap = this.size >= 128000 ? 16000 : 3200;
      this.samples.copyWithin(0, this.size - overlap, this.size);
      this.size = overlap;
      this.voiced = this.quiet = 0;
    } else if (!this.voiced && this.size > 4800) {
      this.samples.copyWithin(0, this.size - 3200, this.size);
      this.size = 3200;
    }
    return true;
  }
}
registerProcessor("speech-segments", SpeechSegments);
