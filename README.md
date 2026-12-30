# BibleVerse Live

BibleVerse Live helps a church media operator find, check, and present scripture
without interrupting a service. This sprint is an independent portfolio project
inspired by the Patry AI Hackathon, not an official competition entry.

## Run It

Use Node.js 24 LTS:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Open Display launches `/display` in a second tab
of the same browser profile; move that tab to the projector and use the
browser's full-screen mode. No API key, environment variable, account, or paid
service is needed to run the app.

```sh
npm test
npm run lint
npm run build
npm run test:browser
```

Browser tests use an installed Chrome, Chromium, or Edge. Set `BVL_CHROME` if
the executable is in a nonstandard location, `BVL_SCREENSHOTS` to save
screenshots, and `BVL_TEST_BUILT=1` to test the built app after `npm run build`.
The model-backed test needs internet access for the first model
download. These variables configure tests, not the application.

## Search, Preview, Send Live

- Search by reference, abbreviation, chapter, or range: `Jn 3:16`,
  `Psalm 23`, `Psalm 23:1-6`, or `Rom 8:28`.
- Typed or spoken references work in natural form, for example
  `First Corinthians chapter thirteen verse four`. Unambiguous common book typos
  are corrected and labeled.
- Find partial KJV quotations such as `The Lord is my shepherd`, or try
  `Scriptures about fear` for topic suggestions.
- Select a result or review the verse in Preview, then use Send Live. Preview
  controls never move the projector. Live arrows move through the current
  passage; Blank Screen blacks out the projector. Preview verse controls can
  step out of a selected range within the chapter.
- Press `/` to focus search, use Up/Down and Enter for book suggestions, and
  press Escape to dismiss them. Left/Right advance live slides outside inputs
  and interactive controls. Blank Screen and Send Live are explicit actions.
- Start Listening to stage scripture from final transcripts. Speech can never
  send live, navigate the projector, or blank it. Recently Live is session-only.

## Voice recognition and optional WhisperLiveKit

Browser speech uses your browser's speech service, which may send audio to
its provider. The Heard line shows the
raw transcript. Preview and the search box show the verified passage instead.
The app checks up to five browser alternatives, joins address fragments within
four seconds, and applies sound alike corrections to spoken references.
For example, "relations five is five" can resolve to Revelation 5:5. Always
check Preview. Ordinary speech can be misheard and similar names can collide.
Editing a manual query pauses voice staging until you submit or clear it.

Choose **On-device Whisper** before starting to transcribe audio on this
device instead. This downloads [Whisper tiny.en](https://huggingface.co/onnx-community/whisper-tiny.en/tree/794207fec2761281fe63a23a94b7e9f53a4efbc1)
(English q8, about 41 MB, Apache-2.0) and the runtime on demand. It requires
no server setup or key but can lag or skip segments on a busy laptop.
Stop listening before switching engines. See the [speech evaluation](SPEECH.md)
for measurements, privacy, failure modes and rehearsal instructions.

For a local speech engine, use [WhisperLiveKit](https://github.com/QuentinFuxa/WhisperLiveKit)
with its Deepgram compatible WebSocket endpoint. This is optional. Use Python
3.11 to 3.13 in a virtual environment with FFmpeg on PATH, then run:

```sh
python -m pip install whisperlivekit
wlk --host 127.0.0.1 --port 8000 --model base --language en
```

Use a release supporting `/v1/listen` with encoded WebM input. Leave PCM mode off.
The server downloads its speech model on first use. Open the controller with
`?speech=whisper` in Chrome on the same computer, then choose **Start local Whisper**.
Allow local network access and microphone access if prompted. This mode sends
WebM audio only to the local service on port 8000. It does not silently switch
providers. Remove the query parameter to return to browser recognition.
If browser policy blocks loopback connections, use the local Vite controller.
The static Vercel deployment includes the client, not a hosted speech server.

## Architecture and AI

React and TypeScript run on a static Vite site. Reference parsing is
deterministic and goes directly to a same-origin 1769 KJV snapshot. Partial
quotation search matches normalized words against all 31,102 verses in memory.
References and quotations never require the model or a remote Bible service.
Only the latest active search can update Preview. Live state is separate and
syncs between same-origin tabs using a validated localStorage record.

For topics, a worker runs the quantized
[MiniLM sentence embedding model][onnx-model] using Transformers.js and ONNX
Runtime. It ranks 24 editorial topic groups using vector similarity, with a
small keyword signal. Matching groups point to references in the KJV dataset.
The model never writes scripture or controls the projector. If the model
download/inference fails, keyword suggestions are explicitly labeled; unrelated
queries can return no match. There is no Gemini integration.

### Data and Provider Choice

| Option | Sprint decision |
| --- | --- |
| Pinned [Scrollmapper 1769 KJV][snapshot] | Chosen for predictable local retrieval, no quota, and full-corpus quote search. First load downloads one roughly 4 MB JSON asset before compression. |
| [bible-api.com][bible-api] | Useful keyless service for references, but not a local quote index or semantic search engine. Retained as a comparison, not a runtime dependency. |
| [API.Bible][api-plans] | A future option for licensed translations. Starter currently includes 5,000 calls/month; Pro starts at $29/month before translation fees or overages. Create an app in its dashboard and keep the key server-side as `API_BIBLE_KEY` if integrated later. |
| Full-corpus semantic embeddings | Broader topic coverage, but needs an embedding build pipeline, more download/storage, and relevance testing. The small curated model index is a more predictable fit for this demo. |

### Third-Party Components

The build ships the browser bundle's license texts at `/third-party-notices.txt`
and the Scripture dataset notice at `/scrollmapper-LICENSE.txt`.

- [Scrollmapper dataset tooling][scrollmapper-license] is MIT. The selected
  snapshot is its 1769 KJV edition; the original KJV is public domain in the
  U.S., but the Authorized Version has separate [UK Crown rights][kjv-rights].
  Check territorial rights before broad distribution. The pinned import script
  (`node scripts/import-kjv.mjs`) validates book order and verse numbering.
- [MiniLM][minilm] and [Transformers.js][transformers-license] are Apache
  2.0. [ONNX Runtime][onnx-license], [React][react-license], [Vite][vite-license]
  and [Lucide icons][lucide-license] use MIT or ISC as indicated by their licenses.
- [Playwright][playwright-license] is an Apache 2.0 developer-only dependency.

### Known Limits

- KJV only. Quotations must match words within one verse; no full-Bible
  semantic coverage, fuzzy quotation search, or arbitrary topic recall.
- Topic model files are fetched on demand from Hugging Face; runtime files may
  be served by jsDelivr in development. Query text is embedded locally, not sent
  to a model endpoint. The browser's speech service may process audio remotely.
- Microphone support varies by browser, OS, network, and permissions. Use
  Chrome on localhost or HTTPS and rehearse on the actual service laptop.
- Controller and projector must share the same origin and browser profile.
  Projector refresh restores its last slide, but a controller refresh does not
  restore its active navigation queue or history. No multi-device sync.
- There is no offline installation or distributed fallback; keeping the app
  and projector open is not a substitute for a rehearsal.

## Two-Minute Demo

1. Open Display and place it beside the controller. Search `Jn 3:16`;
   show that Preview fills while the projector stays blank. Send Live.
2. Search `The Lord is my shepherd`, select Psalm 23:1, and show that
   John 3:16 remains on air until the operator sends the new verse.
3. Search `Scriptures about fear` and preview Isaiah 41:10. Explain that
   the model finds a topic, and the app retrieves the actual verse from KJV.
4. Search `Psalm 23:1-6`, send it live, advance one slide, refresh the
   projector, then use Blank Screen. If the microphone was rehearsed, stage
   `First Corinthians chapter thirteen verse four` by voice in step 2.

[snapshot]: https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/formats/json/KJV.json
[scrollmapper-license]: https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/LICENSE
[kjv-rights]: https://guides.library.yale.edu/newtestament/kjv
[minilm]: https://huggingface.co/sentence-transformers/paraphrase-MiniLM-L3-v2
[onnx-model]: https://huggingface.co/Xenova/paraphrase-MiniLM-L3-v2/tree/4b544e74dfc3256b2b56849ea5d7064fee1ac846
[transformers-license]: https://github.com/huggingface/transformers.js/blob/4.4.0/LICENSE
[onnx-license]: https://github.com/microsoft/onnxruntime/blob/main/LICENSE
[react-license]: https://github.com/facebook/react/blob/main/LICENSE
[vite-license]: https://github.com/vitejs/vite/blob/main/LICENSE
[lucide-license]: https://lucide.dev/license
[playwright-license]: https://github.com/microsoft/playwright/blob/main/LICENSE
[api-plans]: https://docs.api.bible/quick-start/create-your-account/
[bible-api]: https://bible-api.com/
