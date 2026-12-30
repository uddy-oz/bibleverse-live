# Sermon speech evaluation

## Why the old path missed references

Production 9b3f75e used browser recognition without an explicit audio track.
There was no input meter to distinguish silence, lost audio and a failed
transcription. A single transcript had to carry a complete reference. Matching
short names and numbers also picked up conversation. PR #1 (51deed0) added
sound-alikes, a four-second join, alternatives and optional WhisperLiveKit.
It still ranked before checking scripture bounds, stopped on recognition end,
and couldn't reliably follow corrections or distinguish an isolated chapter
from a person and a number.

## Decisions

- Request mono audio with echo cancellation, suppression and gain control.
  Constraints are requests, not guarantees. A level meter measures input, not
  ASR success. Browser speech uses the live track where supported; older
  implementations may ignore the track argument. Browser speech can send audio
  to a vendor. No transcript analytics or audio recording is added.
- Prefer browser speech for latency where supported. If unavailable, or for
  local processing, choose on-device Whisper. A 16 kHz AudioWorklet gates
  short noise, retains lead-in, segments on 550 ms silence and limits long
  speech to eight seconds with one second overlap. A worker runs q8 tiny.en
  on one WASM thread. One queued segment maximum; older pending audio can
  be dropped. The model host sees downloads, not sermon audio. No paid API
  or special URL needed. Optional loopback WhisperLiveKit remains supported.
- Only finals enter the detector. Rank at most five candidates using structure,
  recognizer scores, alternative order, agreement, and correction penalties.
  Use the existing dictionary, bounded edit distance and unique consonant
  signatures with number prefixes, not arbitrary nearest matches. Check actual
  KJV boundaries first. Close or weak candidates need an operator selection.
  Scores are heuristics, not probabilities. Browser scores of zero may mean
  unavailable. Text fragments expire after 4 s; chapter context after 15 s
  or unrelated speech, manual editing or a new session. These intervals are
  measured at transcript receipt, not utterance time. Live changes are manual.
- The browser recognizer retries interruptions at 0.4, 0.8, 1.6 and 3.2 s.
  Sustained sessions or new finals reset backoff. Permission denial and lost
  tracks require operator intervention. A successful start does not prove the
  service is returning transcripts. Stop and retry after changing inputs.

## Engineering review

Inspected implementations and available tests; no external project scripts
were run or source vendored. Maintenance observations are snapshots, not
support guarantees. The dedicated church projects had narrower recent
activity (August and April respectively); the general ASR and parser projects
showed December activity at review. No new npm dependency.

| Reference | Relevant code, tests and decision |
| --- | --- |
| [OpenRhema](https://github.com/TopGradeTech/openrhema/tree/main/src-tauri/crates/detection/src) (MIT) | Rust direct parser, context, fuzzy matching, sentence buffer and boundary tests. Shorten context for a continuously open mic. No Tauri dependency. |
| [Verse Listener](https://github.com/AnclaTechs/verse-listener/tree/main/core) (GPL-3.0) | Python detector and transcription, VAD, beam search. Avoid session-long deduplication, which can suppress a repeated reading. No code imported. |
| [Bible Passage Reference Parser](https://github.com/openbibleinfo/Bible-Passage-Reference-Parser) (MIT) | ESM parser and bcv_parser specs: rich written grammar, not acoustic correction. Keep the existing KJV index as authority. |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/tree/master/sherpa-onnx/csrc) (Apache-2.0) | Context graph and test: prefix rewards and completion. Streaming hotwords attractive, but model-specific transducer, token files, modified beam search and another WASM runtime needed. |
| [WhisperLiveKit](https://github.com/QuentinFuxa/WhisperLiveKit) (Apache-2.0) | audio_processor and streaming lifecycle tests: Silero gating, batching and FFmpeg lifecycle. Useful on a dedicated computer; not a static production solution. |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) | transcribe.py and transcription tests: CTranslate2 VAD, hotwords and thresholds. Efficient on supported CPU/GPU hosts; requires a server. |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT) | stream example, silence and zero-sample tests: overlap useful. Native or separate WASM integration; model memory and CPU remain constraints. |
| [Transformers.js](https://github.com/huggingface/transformers.js) (Apache-2.0) | ASR pipeline, stride/chunk handling and pipeline tests. Already installed. [Pinned model](https://huggingface.co/onnx-community/whisper-tiny.en) around 41 MB q8 vs roughly 77 MB for base.en q8. Smaller model preferred for first download; not accent tuned. |
| [Vosk](https://github.com/alphacep/vosk-api) (Apache-2.0) | recognizer.cc and word example. Low latency, [small models](https://alphacephei.com/vosk/models) around 50 MB / 300 MB RAM. A closed grammar risks forcing background speech into plausible references. Model licenses vary. |

[Web Speech](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API)
has variable browser support, especially for biasing. [Continuous listening discussion](https://github.com/JamesBrill/react-speech-recognition/issues/187)
illustrates why recognition end is not always a user stop.
[Deepgram keyterms](https://developers.deepgram.com/docs/keyterm) and
[OpenAI realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription)
would need network access, protected credentials, billing and consent for
external audio. Neither is required or tested. A [Nigerian English adaptation](https://github.com/TechByChibuzo/whisper-nigerian-english)
reports WER gains on its evaluation, not proof of scripture accuracy on this
microphone. No validated accent ranking between providers is available here.

## Reproduce

Use Node 24 with the full Git history. Run npm ci, npm run build, npm run
lint, npm test and npm run test:browser (set BVL_TEST_BUILT=1 for dist).

- node tests/speech-eval.mjs evaluates the two reviewed Git revisions and
  current detector on one common corpus. Add --holdout for the separate
  reserved cases. Score the final staged reference including ranges, not
  suggestion hits. Negative = no valid reference staged. These are parser
  comparisons, not an end-to-end simulation of historic topic search.
- node tests/audio-eval.mjs launches isolated Chrome on Windows with Microsoft
  David and Zira desktop voices, four rates, a seeded low-level noise mix in
  the second half, and a generated WAV as its only fake microphone. Browser
  speech may forward synthetic audio. Add --local for actual on-device inference,
  --spaced for longer pauses, or --production to check the current live site.
  Check the logged bundle: production changes after release. No personal audio
  is supplied. Plain playback cannot emulate room echo or a Nigerian speaker.
- Audio metric: correct normalized query plus first slide, within 20 s after
  the expected end (including late hits). Also report hits before the next
  clip, unmatched changes and negative-window false positives. Delays from
  nominal last voiced sample to UI include capture startup offsets; approximate,
  not calibrated acoustic latency. CPU is Chrome process CPU time / wall time
  in one-core units. Memory sums Chrome process working sets sampled every
  15 s, including shared pages. Neither is isolated model resource use.
  Old-parser replay is a count of expected references recovered from the same
  top finals (unordered, capped by expected occurrence counts), not the old app.

## Measurements during development

| Transcript cases | Production | PR #1 | New |
| --- | ---: | ---: | ---: |
| Clear | 198/198 | 198/198 | 198/198 |
| Varied | 17/26 | 23/26 | 26/26 |
| Context | 1/12 | 4/12 | 12/12 |
| False positives | 31/133 | 29/133 | 0/133 |
| Reserved references | 1/74 | 4/74 | 74/74 |
| Reserved false positives | 5/20 | 5/20 | 0/20 |

66 reserved samples share "starting at verse" across all books; this
exposes one systematic issue, not 66 independent improvements. Fixtures
are synthetic, not independently blinded. The detector's development run
took 0.16/1.15 ms median/p95 per segment vs 0.24/2.80 ms for the old parser.

Synthetic streaming on Chrome, development bundle index-D4DB1Efy.js:

| Engine | Exact within 20 s | Before next clip | p50 / p95 seconds | CPU / sampled peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Production index-suH-Awe7.js | 0/12 | 0 | n/a | 7% / 606 |
| Browser speech | 6/12 | 6 | 1.57 / 1.61 | 39% / 675 |
| On-device | 12/12 | 0 | 6.10 / 6.81 | 107% / 1188 |

Production gave no transcripts in the automation setup; its implicit input
path could not be independently verified. Do not infer 0% physical accuracy.
Old parser replay on the new browser/device top transcripts recovered 5/12
and 10/12 respectively. New runs had no unmatched preview changes during
the four negatives. Browser results varied (also 7/12). Whisper needed ~10 s
initialization and could fall behind under load. A ~79-89 s stream is not
a service-length soak. These clips informed tuning; neither a 95% field rate
nor accent performance is established. No authorized recorded sermon or
physical microphone test was available.

## Physical rehearsal

Test both engines with the actual PA feed and laptop. Start with silence,
then speech and check the meter. Read Matthew 5:1, Revelation 5:5 and John
3:16 at different speeds. Pause between book and numbers, correct a verse,
repeat it and mix in unrelated announcements. Check Heard, normalized search,
Preview and Live independently. Try a range with music or audience noise,
disconnect and restore the input, and run a full service-length rehearsal.
Record intended reference, transcript, displayed reference, misses and delays
with speaker consent. Do not assume these synthetic scores transfer to church.
