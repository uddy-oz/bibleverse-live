import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { test, before, after } from "node:test";
import { chromium } from "playwright-core";
import { createServer, preview as previewServer } from "vite";

const executablePath = process.env.BVL_CHROME ?? [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(existsSync);
const evidence = process.env.BVL_SCREENSHOTS;
const workerUrl = /\/topicModel\.worker(?:\.ts|-[^/]+\.js)/;
let server;
let browser;
let url;
before(async () => {
  if (process.env.BVL_TEST_BUILT) {
    server = await previewServer({ preview: { host: "127.0.0.1", port: 0, open: false } });
  } else {
    server = await createServer({ server: { host: "127.0.0.1", port: 0, open: false } });
    await server.listen();
  }
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ executablePath });
  if (evidence) mkdirSync(evidence, { recursive: true });
}, { timeout: 120000 });
after(async () => {
  await browser?.close();
  if (server?.close) await server.close();
  else if (server?.httpServer) await new Promise((resolve, reject) => {
    server.httpServer.close((error) => error ? reject(error) : resolve());
  });
});

const preview = (page) => page.getByRole("region", { name: "Preview", exact: true });
const live = (page) => page.getByRole("region", { name: "Live Display", exact: true });
const ref = (area) => area.locator(".passageReference");
async function search(page, query) {
  await page.locator("#scripture-search").fill(query);
  await page.getByRole("button", { name: "Search", exact: true }).click();
}
async function shot(page, name) {
  if (evidence) await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
async function projectorText(projector, expected) {
  await projector.locator(".projectionReference").filter({ hasText: expected }).waitFor();
}

test("manual, abbreviated, spoken, typo, quote and range searches; preview is separate from live", async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(url);
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: "Open Display" }).click();
    const projector = await opened;
    await projector.locator(".projector").waitFor();
    for (const [input, expected] of [
      ["John 3:16", "John 3:16"], ["Jn 3:16", "John 3:16"], ["Psalm 23", "Psalm 23:1"],
      ["1 Corinthians 13:4", "1 Corinthians 13:4"], ["First Corinthians chapter thirteen verse four", "1 Corinthians 13:4"],
      ["Revalation 21:4", "Revelation 21:4"], ["Song of Solomon 2:17", "Song of Solomon 2:17"],
      ["Song of Solomon 2:2", "Song of Solomon 2:2"],
    ]) {
      await search(page, input);
      await ref(preview(page)).filter({ hasText: expected }).waitFor();
      await page.getByRole("button", { name: "Send Live" }).waitFor();
      await page.waitForFunction(() => !document.querySelector('[aria-labelledby="preview-heading"]')?.matches('[aria-busy="true"]'));
      assert.equal(await projector.locator(".projectionText").count(), 0);
    }
    await search(page, "Psalm 23:1-6");
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    await page.getByRole("button", { name: "Previous Verse", exact: true }).click();
    await page.getByText("Already at the first verse of this chapter.").waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    await projectorText(projector, "Psalm 23:1");
    await page.getByRole("button", { name: "Next live slide" }).click();
    await projectorText(projector, "Psalm 23:2");
    await page.locator("h1").click();
    await page.keyboard.press("ArrowRight");
    await projectorText(projector, "Psalm 23:3");
    await projector.keyboard.press("Escape");
    await projector.reload();
    await projectorText(projector, "Psalm 23:3");
    await search(page, "John 3:999");
    await page.getByText("John 3:999 is not a valid passage.").waitFor();
    await projectorText(projector, "Psalm 23:3");
    await search(page, "The Lord is my shepherd");
    await page.getByRole("heading", { name: "Quotation matches" }).waitFor();
    await preview(page).getByRole("button", { name: /^Psalm 23:1/ }).click();
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    await projectorText(projector, "Psalm 23:3");
    await shot(page, "after-desktop");
    await shot(projector, "after-projector");
    await page.getByRole("button", { name: "Blank Screen" }).click();
    await projector.locator(".projectionReference").waitFor({ state: "detached" });
    await projector.reload();
    assert.equal(await projector.locator(".projectionReference").count(), 0);
  } finally { await context.close(); }
}, { timeout: 75000 });

test("autocomplete keyboard selection retains the verse; range navigation breaks out; chapters fit", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    await page.goto(url);
    const input = page.locator("#scripture-search");
    await input.fill("cor 13:4");
    await input.press("ArrowDown");
    await input.press("Enter");
    assert.equal(await input.inputValue(), "1 Corinthians 13:4");
    await input.press("Enter");
    await ref(preview(page)).filter({ hasText: "1 Corinthians 13:4" }).waitFor();
    await search(page, "John 12:6-7");
    await ref(preview(page)).filter({ hasText: "John 12:6" }).waitFor();
    await page.getByRole("button", { name: "Next preview slide" }).click();
    assert.equal(await page.getByRole("button", { name: "Next preview slide" }).isEnabled(), false);
    await page.getByRole("button", { name: "Next Verse", exact: true }).click();
    await ref(preview(page)).filter({ hasText: "John 12:8" }).waitFor();
    await search(page, "Psalm 119");
    await preview(page).getByText("1 / 176", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    await shot(page, "after-mobile");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await search(page, "Esther 8:9");
    await ref(preview(page)).filter({ hasText: "Esther 8:9" }).waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    const projector = await context.newPage();
    await projector.goto(url + "/display");
    await projectorText(projector, "Esther 8:9");
    for (const viewport of [{ width: 390, height: 844 }, { width: 667, height: 375 }, { width: 1440, height: 900 }]) {
      await projector.setViewportSize(viewport);
      await projector.waitForFunction(() => {
        const content = document.querySelector(".projectionContent").getBoundingClientRect();
        return content.top >= 0 && content.bottom <= innerHeight && content.left >= 0 && content.right <= innerWidth;
      });
    }
  } finally { await context.close(); }
}, { timeout: 75000 });

test("rapid searches, blank while loading, retry after network failure, and storage recovery", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const projector = await context.newPage();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let seen;
    const requested = new Promise((resolve) => { seen = resolve; });
    await context.route("**/kjv-1769.json", async (route) => {
      seen();
      await gate;
      await route.continue();
    }, { times: 1 });
    await page.goto(url);
    await projector.goto(url + "/display");
    await search(page, "John 3:16");
    await requested;
    await search(page, "Psalm 23");
    release();
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    await projectorText(projector, "Psalm 23:1");
    await page.reload();
    let releaseBlank;
    const blankGate = new Promise((resolve) => { releaseBlank = resolve; });
    let sawBlank;
    const blankRequested = new Promise((resolve) => { sawBlank = resolve; });
    await context.route("**/kjv-1769.json", async (route) => {
      sawBlank();
      await blankGate;
      await route.continue();
    }, { times: 1 });
    await search(page, "John 3:16");
    await blankRequested;
    await page.getByRole("button", { name: "Blank Screen" }).click();
    releaseBlank();
    await projector.locator(".projectionReference").waitFor({ state: "detached" });
    await page.waitForTimeout(650);
    assert.equal(await ref(preview(page)).count(), 0);
    assert.equal(await projector.locator(".projectionText").count(), 0);
    await page.reload();
    await context.route("**/kjv-1769.json", (route) => route.abort(), { times: 1 });
    await search(page, "Psalm 23");
    await page.getByText("Scripture could not load. Check your connection and try again.").waitFor();
    await search(page, "Psalm 23");
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    await projectorText(projector, "Psalm 23:1");
    await page.evaluate(() => localStorage.setItem("bibleverse_display", "{bad"));
    await projector.locator(".projectionText").waitFor({ state: "detached" });
    await projector.reload();
    assert.equal(await projector.locator(".projectionText").count(), 0);
    await page.getByRole("button", { name: "Send Live" }).click();
    await projectorText(projector, "Psalm 23:1");
    await page.evaluate(() => localStorage.clear());
    await projector.locator(".projectionText").waitFor({ state: "detached" });
  } finally { await context.close(); }
}, { timeout: 75000 });

test("a slower topic search cannot replace a newer reference search", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    let arrived;
    const started = new Promise((resolve) => { arrived = resolve; });
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await context.route(workerUrl, async (route) => {
      arrived();
      await gate;
      await route.abort();
    }, { times: 1 });
    await page.goto(url);
    await search(page, "Scriptures about fear");
    await started;
    await search(page, "John 3:16");
    await ref(preview(page)).filter({ hasText: "John 3:16" }).waitFor();
    release();
    await page.getByRole("button", { name: "Send Live" }).click();
    assert.match(await ref(live(page)).textContent(), /John 3:16/);
    assert.equal(await page.getByRole("heading", { name: /topic suggestions/i }).count(), 0);
  } finally { await context.close(); }
}, { timeout: 30000 });

test("native microphone denial is recoverable; injected recognition only updates preview", async () => {
  const denied = await browser.newContext();
  try {
    const page = await denied.newPage();
    const cdp = await denied.newCDPSession(page);
    await cdp.send("Browser.setPermission", { permission: { name: "microphone" }, setting: "denied", origin: url });
    await page.goto(url);
    await page.getByRole("button", { name: "Start Listening" }).click();
    await page.getByText("Microphone access was denied.").waitFor();
    assert.ok(await page.getByRole("button", { name: "Start Listening" }).isEnabled());
  } finally { await denied.close(); }
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const dest = audio.createMediaStreamDestination();
        window.track = dest.stream.getAudioTracks()[0];
        return dest.stream;
      };
      window.SpeechRecognition = class {
        start() { window.recognizer = this; this.onstart?.(); }
        abort() { this.onend?.(); }
      };
    });
    const page = await context.newPage();
    await page.goto(url);
    await search(page, "John 3:16");
    await ref(preview(page)).filter({ hasText: "John 3:16" }).waitFor();
    await page.getByRole("button", { name: "Send Live" }).click();
    await page.getByRole("button", { name: "Start Listening" }).click();
    await page.waitForFunction(() => window.recognizer);
    const hear = (text, isFinal = true) => page.evaluate(([transcript, isFinal]) => {
      window.recognizer.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript } }] });
    }, [text, isFinal]);
    await hear("Psalm twenty three", false);
    await page.getByText("Heard: Psalm twenty three").waitFor();
    assert.match(await ref(preview(page)).textContent(), /John 3:16/);
    await hear("Clear display");
    assert.match(await ref(live(page)).textContent(), /John 3:16/);
    await hear("First Corinthians chapter thirteen verse four");
    await ref(preview(page)).filter({ hasText: "1 Corinthians 13:4" }).waitFor();
    assert.match(await ref(live(page)).textContent(), /John 3:16/);
    const input = page.locator("#scripture-search");
    await input.fill("");
    await hear("relations five is five");
    await ref(preview(page)).filter({ hasText: "Revelation 5:5" }).waitFor();
    assert.equal(await input.inputValue(), "Revelation 5:5");
    await page.getByText("Heard: relations five is five").waitFor();
    await input.fill("Working on my next passage");
    await hear("Genesis one verse one");
    assert.equal(await input.inputValue(), "Working on my next passage");
    await input.fill("");
    await hear("what's happened to John 3:16");
    await ref(preview(page)).filter({ hasText: "John 3:16" }).waitFor();
    await hear("Revelations");
    await hear("five");
    await hear("verse five");
    await ref(preview(page)).filter({ hasText: "Revelation 5:5" }).waitFor();
    await page.evaluate(() => window.recognizer.onresult({ resultIndex: 0,
      results: [{ isFinal: true, length: 2, 0: { transcript: "bad audio" }, 1: { transcript: "Psalm 23:1" } }] }));
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    assert.match(await ref(live(page)).textContent(), /John 3:16/);
    await hear("Sorry, I meant verse six.");
    await ref(preview(page)).filter({ hasText: "Psalm 23:6" }).waitFor();
    await page.evaluate(() => window.recognizer.onresult({ resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "Mark 3:4", confidence: 0.35 } }] }));
    await page.getByRole("button", { name: "Mark 3:4" }).waitFor();
    assert.match(await ref(preview(page)).textContent(), /Psalm 23:6/);
    await page.evaluate(() => {
      window.first = window.recognizer;
      window.first.onend();
    });
    await page.waitForFunction(() => window.first !== window.recognizer);
    await hear("John 3:16");
    await ref(preview(page)).filter({ hasText: "John 3:16" }).waitFor();
    await hear("Psalm 23:1");
    await ref(preview(page)).filter({ hasText: "Psalm 23:1" }).waitFor();
    await page.getByRole("button", { name: "Stop Listening" }).click();
    assert.equal(await page.evaluate(() => window.track.readyState), "ended");
    await hear("Psalm twenty three");
    assert.match(await ref(preview(page)).textContent(), /Psalm 23:1/);
  } finally { await context.close(); }
}, { timeout: 75000 });

test("topic search uses the actual embedding model, with keyword fallback on model failure", async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await search(page, "Scriptures about fear");
    await page.getByRole("heading", { name: "AI topic suggestions" }).waitFor({ timeout: 33000 });
    await page.getByRole("button", { name: /^Isaiah 41:10/ }).waitFor();
    await search(page, "I cannot stop thinking about what might happen tomorrow");
    await page.getByRole("heading", { name: "AI topic suggestions" }).waitFor();
    await page.getByRole("button", { name: /^Matthew 6:25-34/ }).waitFor();
    await shot(page, "after-topic");
  } finally { await context.close(); }
  const blocked = await browser.newContext();
  try {
    await blocked.route(workerUrl, (route) => route.abort());
    const page = await blocked.newPage();
    await page.goto(url);
    await search(page, "Scriptures about fear");
    await page.getByRole("heading", { name: "Keyword topic suggestions" }).waitFor({ timeout: 33000 });
    await page.getByRole("button", { name: /^Isaiah 41:10/ }).waitFor();
  } finally { await blocked.close(); }
}, { timeout: 90000 });

test("stop during permission prompt and cap repeated transcription failures", async () => {
  const page = await browser.newPage();
  try {
    await page.addInitScript(() => {
      window.starts = 0;
      navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
        const stream = new AudioContext().createMediaStreamDestination().stream;
        window.capture = stream.getAudioTracks()[0];
        window.grant = () => resolve(stream);
      });
      window.SpeechRecognition = class {
        start() {
          window.starts++;
          this.onstart();
          this.onerror({ error: "network" });
          this.onend();
        }
        abort() { this.onend(); }
      };
    });
    await page.goto(url);
    const start = page.getByRole("button", { name: "Start Listening" });
    await start.click();
    await page.getByRole("button", { name: "Stop Listening" }).click();
    await page.evaluate(() => window.grant());
    await page.waitForFunction(() => window.capture.readyState === "ended");
    assert.equal(await page.evaluate(() => window.starts), 0);
    await start.click();
    await page.evaluate(() => window.grant());
    await page.getByText("Browser transcription unavailable. Try on-device speech.").waitFor();
    assert.equal(await page.evaluate(() => window.starts), 5);
    assert.equal(await page.evaluate(() => window.capture.readyState), "ended");
  } finally { await page.close(); }
}, { timeout: 45000 });

test("local WhisperLiveKit streams WebM, combines final segments and releases audio", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const dest = audio.createMediaStreamDestination();
        const source = audio.createOscillator();
        source.connect(dest);
        source.start();
        window.testInput = dest.stream;
        return dest.stream;
      };
    });
    let sent = false;
    await page.routeWebSocket(/127\.0\.0\.1:8000\/v1\/listen/, socket => {
      socket.onMessage(frame => {
        if (sent || !frame.length) return;
        sent = true;
        for (const [transcript, final] of [["Revelations", false], ["relations five", true], ["is five", true]]) {
          socket.send(JSON.stringify({ type: "Results", is_final: final, speech_final: transcript === "is five",
            channel: { alternatives: [{ transcript }] } }));
        }
      });
    });
    await page.goto(url + "/?speech=whisper");
    await page.getByRole("button", { name: "Start local Whisper" }).click();
    await ref(preview(page)).filter({ hasText: "Revelation 5:5" }).waitFor({ timeout: 10000 });
    assert.equal(sent, true);
    assert.equal(await ref(live(page)).count(), 0);
    await page.getByRole("button", { name: "Stop Listening" }).click();
    assert.equal(await page.evaluate(() => window.testInput.getTracks()[0].readyState), "ended");
  } finally { await context.close(); }
});
