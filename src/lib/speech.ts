import { formatReference, spokenReference } from "./reference.ts";

// Each recognition session owns its short-lived context. A pause can split
// "Revelation", "chapter five", and "verse five" into three final results.
export function speechSession(deliver: (text: string) => void) {
  let previous = "";
  let at = -Infinity;
  let last = "";
  let sent = -Infinity;
  return (alternatives: string[], now = Date.now()) => {
    const raw = alternatives[0]?.trim();
    if (!raw) return;
    const continuation = /^(?:chapter|verse[s]?|versus|is|through|to|until|[0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;
    const prefix = now - at <= 4000 ? previous : "";
    const candidates = alternatives.slice(0, 5).map((text) => {
      const single = spokenReference(text);
      const joined = prefix && continuation.test(text) && !single
        ? prefix.replace(/[.,!?]+$/, "") + " " + text : text;
      const ref = single ?? spokenReference(joined);
      const score = ref ? (ref.first !== undefined ? 4 : 1) + Number(!ref.corrected) : 0;
      return { text: joined, ref, score };
    });
    const best = candidates.sort((a, b) => b.score - a.score)[0];
    previous = best.ref?.first === undefined ? best.text.split(/\s+/).slice(-10).join(" ") : "";
    at = now;
    const key = best.ref ? formatReference(best.ref) : raw.toLowerCase();
    if (last === key && now - sent < 1500) return;
    last = key;
    sent = now;
    deliver(best.ref ? best.text : raw);
  };
}
