import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, KeyboardEvent as InputKeyEvent } from "react";
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Clock, Mic, Monitor, MonitorOff, Search } from "lucide-react";
import { bookSuggestions } from "./lib/books.ts";
import { readLive, subscribeLive, writeLive } from "./lib/live.ts";
import type { LiveSlide } from "./lib/live.ts";
import { localWhisper } from "./lib/whisper.ts";
import { formatReference, type ScriptureReference } from "./lib/reference.ts";
import { createDetector } from "./lib/speech.ts";
import { adjacentVerse, findQuotes, getPassage, loadCorpus, SearchError } from "./lib/scripture.ts";
import type { Passage } from "./lib/scripture.ts";
import { searchScripture } from "./lib/search.ts";
import type { SearchOutcome } from "./lib/search.ts";
import { useMicrophone } from "./lib/useMicrophone.ts";
import "./App.css";

type Position = { passage: Passage; index: number };
type Results = Extract<SearchOutcome, { type: "matches" }>;

const icons = {
  search: Search, mic: Mic, monitor: Monitor, book: BookOpen, left: ChevronLeft,
  right: ChevronRight, arrow: ArrowRight, blank: MonitorOff, clock: Clock,
};

function Icon({ name }: { name: keyof typeof icons }) {
  const Symbol = icons[name];
  return <Symbol className="icon" strokeWidth={1.7} aria-hidden="true"/>;
}

function project(position: Position): LiveSlide {
  const { reference, text } = position.passage.slides[position.index];
  return { reference, text, currentSlide: position.index + 1, totalSlides: position.passage.slides.length };
}

function PassageContent({ slide, empty }: { slide: LiveSlide | null; empty: string }) {
  return slide ? <>
    <p className="passageReference">{slide.reference} <span>KJV</span></p>
    <p className="passageText">{slide.text}</p>
  </> : <div className="placeholder"><Icon name="book"/><p>{empty}</p></div>;
}

function Projector() {
  const live = useSyncExternalStore(subscribeLive, readLive);
  const viewport = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = viewport.current;
    const verse = content.current;
    if (!frame || !verse) return;
    function fit() {
      if (!frame || !verse) return;
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      let low = 12;
      let high = width >= 1400 ? 78 : width >= 900 ? 62 : width >= 520 ? 44 : 34;
      while (low < high) {
        const candidate = Math.ceil((low + high) / 2);
        verse.style.setProperty("--projection-size", `${candidate}px`);
        if (verse.offsetHeight <= height) low = candidate;
        else high = candidate - 1;
      }
      verse.style.setProperty("--projection-size", `${low}px`);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [live]);
  return <main className="projector" aria-label="Scripture projector">
    {live && <section className="projectionViewport" ref={viewport}>
      <div className="projectionContent" ref={content}>
        <p className="projectionText">{live.text}</p>
        <p className="projectionReference">{live.reference} <span>KJV</span></p>
      </div>
    </section>}
  </main>;
}

function Navigation({ label, slide, onMove }: {
  label: string; slide: LiveSlide | null; onMove: (direction: -1 | 1) => void;
}) {
  return <div className="navigation" role="group" aria-label={`${label} slide controls`}>
    <button type="button" className="iconButton" onClick={() => onMove(-1)}
      title={`Previous ${label.toLowerCase()} slide`} aria-label={`Previous ${label.toLowerCase()} slide`}
      disabled={!slide || slide.currentSlide <= 1}><Icon name="left"/></button>
    <span>{slide ? `${slide.currentSlide} / ${slide.totalSlides}` : "-"}</span>
    <button type="button" className="iconButton" onClick={() => onMove(1)}
      title={`Next ${label.toLowerCase()} slide`} aria-label={`Next ${label.toLowerCase()} slide`}
      disabled={!slide || slide.currentSlide >= slide.totalSlides}><Icon name="right"/></button>
  </div>;
}

function Controller() {
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<Position | null>(null);
  const [liveRun, setLiveRun] = useState<Position | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [liveNotice, setLiveNotice] = useState("");
  const [showBooks, setShowBooks] = useState(false);
  const [activeBook, setActiveBook] = useState(-1);
  const searchArea = useRef<HTMLFormElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const speechEpoch = useRef(0);
  const detector = useRef<ReturnType<typeof createDetector> | null>(null);
  const [choices, setChoices] = useState<string[]>([]);
  function resetSpeech() {
    speechEpoch.current++;
    detector.current = null;
    setChoices([]);
  }
  const editing = useRef(false);
  const voiceRequest = useRef(false);
  const request = useRef<AbortController | null>(null);
  const live = useSyncExternalStore(subscribeLive, readLive);
  const previewSlide = preview && project(preview);
  const runSlide = liveRun && project(liveRun);
  const canNavigateLive = !!(live && runSlide && live.reference === runSlide.reference &&
    live.text === runSlide.text && live.currentSlide === runSlide.currentSlide && live.totalSlides === runSlide.totalSlides);
  const suggestions = showBooks ? bookSuggestions(query) : [];

  function runSearch(text: string, fromVoice = false, match?: { address: ScriptureReference }, step?: { position: Position; direction: -1 | 1 }) {
    const clean = fromVoice ? text.trim().slice(-500) : text.trim().slice(0, 500);
    if (!clean && !step) return;
    // A live microphone must not take over a search the operator is typing or running.
    if (fromVoice && (editing.current || (request.current && !voiceRequest.current))) return;
    if (!fromVoice) resetSpeech();
    voiceRequest.current = fromVoice;
    editing.current = false;
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    if (!step && !fromVoice) setQuery(clean);
    setShowBooks(false);
    setResults(null);
    setNotice("");
    setLoading(true);
    void (async () => {
      try {
        let result: SearchOutcome;
        if (step || match) {
          const data = await loadCorpus();
          active.signal.throwIfAborted();
          result = { type: "passage", corrected: !!match?.address.corrected, passage: step
            ? adjacentVerse(data, step.position.passage, step.position.index, step.direction)
            : getPassage(data, match!.address) };
        } else {
          result = await searchScripture(clean, active.signal, fromVoice);
        }
        if (active.signal.aborted) return;
        if (result.type === "passage") {
          setPreview({ passage: result.passage, index: 0 });
          if (step || fromVoice) setQuery(result.passage.reference);
          if (result.corrected) setNotice(`${fromVoice ? "Corrected to" : "Matched"} ${result.passage.reference}.`);
        } else if (result.type === "matches") {
          setResults(result);
          setPreview(null);
        } else {
          setNotice(result.modelUnavailable
            ? "Topic search is unavailable and no exact matches were found."
            : "No scripture found. Try a reference, a KJV quotation, or a common topic.");
        }
      } catch (error) {
        if (active.signal.aborted) return;
        setNotice(error instanceof SearchError ? error.message : "Scripture could not load. Check your connection and try again.");
      } finally {
        if (request.current === active) {
          request.current = null;
          setLoading(false);
        }
      }
    })();
  }

  const { meter, ...microphone } = useMicrophone((rows) => {
    if (editing.current || (request.current && !voiceRequest.current)) return;
    const epoch = speechEpoch.current;
    void loadCorpus().then(data => {
      if (epoch !== speechEpoch.current || editing.current) return;
      const detect = detector.current ??= createDetector(data);
      const decision = detect(rows);
      setChoices(decision?.type === "suggest" ? decision.references : []);
      if (decision?.type === "match") {
        runSearch(formatReference(decision.address), true, decision);
      } else if (!decision && !request.current) {
        const text = rows[0].transcript.trim().slice(-500);
        const topic = /^(?:(?:find|show)(?: me)? )?(?:bible )?(?:scriptures?|verses?|passages?) (?:about|on|for) /i.test(text);
        if (rows[0].confidence && rows[0].confidence < 0.5) return;
        if (topic) runSearch(text, true);
        else if (text.split(/\s+/).length >= 5) {
          setChoices(findQuotes(data, text).slice(0, 3).map(match => match.reference));
        }
      }
    }).catch(() => {
      if (epoch === speechEpoch.current) setNotice("Scripture could not load. Check your connection.");
    });
  });

  useEffect(() => {
    function close(event: PointerEvent) {
      if (!searchArea.current?.contains(event.target as Node)) setShowBooks(false);
    }
    document.addEventListener("pointerdown", close);
    return () => {
      speechEpoch.current = -1;
      document.removeEventListener("pointerdown", close);
      request.current?.abort();
      request.current = null;
    };
  }, []);

  function stageMove(direction: -1 | 1, allowAdjacent = false) {
    if (!preview || loading) return;
    resetSpeech();
    const next = preview.index + direction;
    if (preview.passage.slides[next]) setPreview({ ...preview, index: next });
    else if (allowAdjacent) runSearch("", false, undefined, { position: preview, direction });
  }

  function publish(position: Position) {
    const written = writeLive(project(position));
    if (!written) {
      setLiveNotice("The display could not sync. Check this browser's storage settings.");
      return;
    }
    setLiveRun(position);
    setLiveNotice("");
    setHistory((items) => [position.passage.reference, ...items.filter((item) => item !== position.passage.reference)].slice(0, 6));
  }

  function liveMove(direction: -1 | 1) {
    if (!canNavigateLive || !liveRun) return;
    const index = liveRun.index + direction;
    if (liveRun.passage.slides[index]) publish({ ...liveRun, index });
  }

  function blank() {
    resetSpeech();
    request.current?.abort();
    request.current = null;
    setLoading(false);
    setNotice("");
    if (writeLive(null)) {
      setLiveRun(null);
      setLiveNotice("");
    } else setLiveNotice("The display could not be blanked. Check this browser's storage settings.");
  }

  const moveLiveByKey = useEffectEvent((direction: -1 | 1) => liveMove(direction));
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || event.repeat || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey ||
        target?.closest("input,textarea,select,button,a,[contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "/") {
        event.preventDefault();
        searchInput.current?.focus();
      } else if (key === "arrowleft" || key === "arrowright") {
        event.preventDefault();
        moveLiveByKey(key === "arrowleft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);

  function selectBook(index: number) {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    editing.current = true;
    setQuery(suggestion.input);
    setShowBooks(false);
    setActiveBook(-1);
    searchInput.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (suggestions[activeBook]) selectBook(activeBook);
    else runSearch(query);
  }

  function inputKey(event: InputKeyEvent<HTMLInputElement>) {
    if (event.key === "Escape" && showBooks) {
      event.preventDefault();
      setShowBooks(false);
      setActiveBook(-1);
    } else if (suggestions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActiveBook((index) => event.key === "ArrowDown" ? (index + 1) % suggestions.length
        : index <= 0 ? suggestions.length - 1 : index - 1);
    }
  }

  return <main className="dashboard">
    <header className="topBar">
      <div className="brand"><span className="brandMark"><Icon name="book"/></span><h1>BibleVerse <span>Live</span></h1></div>
      <a className="button" href="/display" target="_blank" rel="noopener noreferrer"><Icon name="monitor"/>Open Display</a>
    </header>

    <section className="searchBand" aria-label="Scripture search">
      <div className="searchLabel"><label htmlFor="scripture-search">Find Scripture</label><span className="version">King James Version</span></div>
      <div className="searchActions">
        <form ref={searchArea} className="searchForm" onSubmit={submit}>
          <div className="searchInput"><Icon name="search"/>
            <input id="scripture-search" ref={searchInput} placeholder="Search a reference, quotation, or topic"
              type="text" maxLength={500} autoComplete="off" value={query}
              role="combobox" aria-autocomplete="list" aria-expanded={!!suggestions.length}
              aria-controls={suggestions.length ? "book-options" : undefined}
              aria-activedescendant={suggestions[activeBook] ? `book-${activeBook}` : undefined}
              aria-keyshortcuts="/" onKeyDown={inputKey} onFocus={() => setShowBooks(true)}
              onBlur={() => { setShowBooks(false); setActiveBook(-1); }}
              onChange={(event) => {
                resetSpeech();
                editing.current = !!event.target.value.trim();
                if (request.current) {
                  request.current.abort();
                  request.current = null;
                  setLoading(false);
                }
                setQuery(event.target.value);
                setShowBooks(true);
                setActiveBook(-1);
              }}
            />
            {suggestions.length > 0 && <div className="bookOptions" id="book-options" role="listbox" aria-label="Bible books">
              {suggestions.map(({ book }, i) => <div key={book} id={`book-${i}`} role="option"
                aria-selected={i === activeBook} onMouseDown={(event) => event.preventDefault()} onClick={() => selectBook(i)}>{book}</div>)}
            </div>}
          </div>
          <button type="submit" className="primary" disabled={!query.trim()}>Search</button>
        </form>
        <button type="button" className="microphone" aria-pressed={microphone.active}
          onClick={() => {
            resetSpeech();
            if (microphone.active) {
              microphone.stop();
              if (voiceRequest.current) {
                request.current?.abort();
                request.current = null;
                setLoading(false);
              }
            } else {
              editing.current = false;
              void loadCorpus().catch(() => {});
              microphone.start();
            }
          }}>
          <Icon name="mic"/>{microphone.active ? "Stop Listening" : localWhisper ? "Start local Whisper" : "Start Listening"}
        </button>
      </div>
      <div className="searchStatus">
        <p role="status"><span className={microphone.active ? "micDot active" : "micDot"}/>{microphone.status}</p>
        {!localWhisper && <>
          {microphone.active && <meter ref={meter} aria-label="Microphone level" min="0" max="1"/>}
          <select className="engine" aria-label="Speech engine" disabled={microphone.active}
            value={microphone.engine} onChange={e => microphone.setEngine(e.target.value)}>
            <option value="browser">Browser speech</option>
            <option value="device">On-device Whisper</option>
          </select>
        </>}
        {microphone.transcript && <p className="transcript">Heard: {microphone.transcript}</p>}
        {microphone.active && choices.length > 0 && <div className="heardChoices">Did you mean?
          {choices.map(ref => <button key={ref} onClick={() => runSearch(ref)}>{ref}</button>)}
        </div>}
      </div>
      {(loading || notice) && <p className="notice" role="status">{loading ? "Searching scripture..." : notice}</p>}
    </section>

    <div className="workspace">
      <section className="station" aria-labelledby="preview-heading" aria-busy={loading}>
        <div className="stationHeader"><h2 id="preview-heading"><Icon name="book"/>Preview</h2>{preview && <span>{preview.passage.reference}</span>}</div>
        <div className="stationBody" aria-live="polite">
          {results ? <div className="results">
            <h3>{results.method === "quote" ? "Quotation matches" : results.method === "model" ? "AI topic suggestions" : "Keyword topic suggestions"}</h3>
            {results.matches.map((match) => <button className="resultRow" key={match.reference} type="button"
              onClick={() => runSearch(formatReference(match.address), false, match)}>
              <span><strong>{match.reference}</strong><small>{match.text}</small></span><Icon name="right"/>
            </button>)}
          </div> : <PassageContent slide={previewSlide} empty="No scripture in preview"/>}
        </div>
        <div className="stationFooter">
          <Navigation label="Preview" slide={previewSlide} onMove={stageMove}/>
          <button type="button" className="primary" onClick={() => preview && publish(preview)} disabled={!preview || loading}>
            Send Live<Icon name="arrow"/>
          </button>
        </div>
        <div className="verseActions">
          <button type="button" disabled={!preview || loading} onClick={() => stageMove(-1, true)}>Previous Verse</button>
          <button type="button" disabled={!preview || loading} onClick={() => stageMove(1, true)}>Next Verse</button>
        </div>
      </section>

      <section className="station liveStation" aria-labelledby="live-heading">
        <div className="stationHeader"><h2 id="live-heading"><Icon name="monitor"/>Live Display</h2>
          <span className={live ? "liveStatus onAir" : "liveStatus"}><i/>{live ? "On air" : "Blank"}</span>
        </div>
        <div className="stationBody liveBody"><PassageContent slide={live} empty="Display is blank"/></div>
        <div className="stationFooter">
          <Navigation label="Live" slide={canNavigateLive ? live : null} onMove={liveMove}/>
          <button type="button" onClick={blank} disabled={!live && !loading}><Icon name="blank"/>Blank Screen</button>
        </div>
        {liveNotice && <p className="notice liveNotice" role="alert">{liveNotice}</p>}
      </section>
    </div>

    <section className="recent" aria-labelledby="recent-heading">
      <h2 id="recent-heading"><Icon name="clock"/>Recently Live</h2>
      {history.length ? <ul>{history.map((reference) => <li key={reference}><button type="button" onClick={() => runSearch(reference)}>{reference}</button></li>)}</ul>
        : <p>No recent passages this session</p>}
    </section>
  </main>;
}

export default function App() {
  return window.location.pathname.replace(/\/$/, "") === "/display" ? <Projector/> : <Controller/>;
}
