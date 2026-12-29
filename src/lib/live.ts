import type { Slide } from "./scripture.ts";

export type LiveSlide = Pick<Slide, "reference" | "text"> & { currentSlide: number; totalSlides: number };
const key = "bibleverse_display";
const eventName = "bibleverse:live";
let cachedRaw: string | null | undefined;
let cachedSlide: LiveSlide | null = null;

export function readLive(): LiveSlide | null {
  let raw: string | null;
  try { raw = localStorage.getItem(key); } catch { return null; }
  if (raw === cachedRaw) return cachedSlide;
  cachedRaw = raw;
  cachedSlide = null;
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value && typeof value.reference === "string" && value.reference.length <= 160 &&
      typeof value.text === "string" && value.text.trim() && value.text.length <= 5000 &&
      Number.isSafeInteger(value.currentSlide) && Number.isSafeInteger(value.totalSlides) &&
      value.currentSlide > 0 && value.totalSlides >= value.currentSlide) {
      cachedSlide = { reference: value.reference, text: value.text, currentSlide: value.currentSlide, totalSlides: value.totalSlides };
    }
  } catch { /* Invalid saved data should appear blank. */ }
  return cachedSlide;
}

export function subscribeLive(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.storageArea === localStorage && (event.key === key || event.key === null)) listener();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(eventName, listener);
  window.addEventListener("pageshow", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(eventName, listener);
    window.removeEventListener("pageshow", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

export function writeLive(slide: LiveSlide | null) {
  try {
    if (slide) localStorage.setItem(key, JSON.stringify({ ...slide, version: "KJV" }));
    else localStorage.removeItem(key);
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(eventName));
  return true;
}
