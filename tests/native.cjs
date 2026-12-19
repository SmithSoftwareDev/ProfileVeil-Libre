// Native MV3 qualification. Uses only Playwright's matching full Chromium build.
// Each case owns disposable profiles. Never log page content, secrets or raw errors.
const {chromium} = require("playwright");
const {randomInt, randomUUID} = require("node:crypto");
const {mkdtempSync, rmSync} = require("node:fs");
const {createServer} = require("node:http");
const {join, resolve} = require("node:path");
const {tmpdir} = require("node:os");

const extension = resolve(__dirname, "../extension");
const root = mkdtempSync(join(tmpdir(), "veil-native-"));
const contexts = new Set();
const tests = [];
const test = (name, run) => tests.push({name, run});
let origin, version;

// Keep the same sanitized record in the step log and the commit check.
const records = [];
function report(...fields) {
  const line = fields.join(" ");
  records.push(line);
  console.log(line);
}

function annotate() {
  if (process.env.GITHUB_ACTIONS !== "true") return;
  const text = records.join("\n").replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  console.log("::notice title=Native Chromium results::" + text);
}

// This page observes its own render timing. It never supplies a browser API.
// A frame callback is a possible exposure, not evidence of a physical display.
const fixture = `<!doctype html><meta charset="utf-8">
<style>body {background:#ffe742}</style>
<h1>Visible fixture</h1><input><button onclick="this.textContent='clicked'">test</button>
<script>
  window.exposed = 0;
  window.concealed = 0;
  window.coverAt = null;
  function sample() {
    const hit = document.elementFromPoint(16, 16);
    if (hit && hit.dataset.profileVeil === "cover") {
      window.coverAt = performance.now();
    } else {
      const body = getComputedStyle(document.body);
      const root = getComputedStyle(document.documentElement);
      if (body.visibility === "hidden" && body.opacity === "0" &&
          root.backgroundColor === "rgb(33, 75, 84)") window.concealed++;
      else window.exposed++;
      requestAnimationFrame(sample);
    }
  }
  requestAnimationFrame(sample);
</script>`;
const server = createServer((_, response) => {
  response.writeHead(200, {"Content-Type": "text/html", "Cache-Control": "no-store"});
  response.end(fixture);
});

class CheckFailure extends Error {}

function check(ok, reason) {
  if (!ok) throw new CheckFailure(reason);
}

async function launch(directory = mkdtempSync(join(root, "profile-")), restore = false) {
  const ctx = await chromium.launchPersistentContext(directory, {
    channel: "chromium",
    headless: true,
    timeout: 20000,
    ignoreDefaultArgs: ["--disable-extensions", ...(restore ? ["about:blank"] : [])],
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension,
      ...(restore ? ["--restore-last-session"] : [])]
  });
  contexts.add(ctx);
  ctx.setDefaultTimeout(8000);
  if (!version) {
    version = ctx.browser().version();
    report("Chromium", version);
  }
  const matches = worker => /^chrome-extension:\/\/[a-p]{32}\/worker\.js$/.test(worker.url());
  const worker = ctx.serviceWorkers().find(matches) ||
    await ctx.waitForEvent("serviceworker", {predicate: matches, timeout: 12000});
  const id = new URL(worker.url()).hostname;
  const ui = await visit(ctx, "chrome-extension://" + id + "/settings.html");
  check(await ui.evaluate(() => {
    const m = chrome.runtime.getManifest();
    return m.name === "ProfileVeil-Libre" && m.version === "0.1.0" &&
      m.manifest_version === 3 && m.background.service_worker === "worker.js" &&
      m.action.default_popup === m.options_page && m.options_page === "settings.html";
  }), "unexpected extension");
  return {ctx, ui, id, directory};
}

async function visit(ctx, url = origin + "/tab") {
  const page = await ctx.newPage();
  await page.goto(url);
  return page;
}

function control(ui, label) {
  return ui.getByRole("button", {name: label, exact: true});
}

async function setup(app, secret = randomUUID()) {
  const {ui} = app;
  await control(ui, "Save and continue").waitFor();
  await ui.fill("#secret", secret);
  await ui.fill("#confirmation", secret);
  await control(ui, "Save and continue").click();
  await control(ui, "Lock pages").waitFor();
  return secret;
}

async function lock({ui}) {
  await control(ui, "Lock pages").click();
  await control(ui, "Unlock pages").waitFor();
}

async function unlock({ui}, secret) {
  await ui.fill("#secret", secret);
  await control(ui, "Unlock pages").click();
  await control(ui, "Lock pages").waitFor();
}

async function cover(page, id, locked = true) {
  await page.waitForFunction(({id, locked}) => {
    const host = document.getElementById("veil-" + id);
    return locked ? !!host && document.elementFromPoint(16, 16) === host : !host;
  }, {id, locked});
}

// Read Chromium's screenshot of a solid area on the synthetic page. Decode
// locally in the fixture. Neither images nor profile data leave the runner.
const temporaryColor = "33,75,84";
const modalColor = "16,44,51";
const fixtureColor = "255,231,66";

async function renderedPixel(page) {
  const png = await page.screenshot({clip: {x: 4, y: 4, width: 2, height: 2}});
  return page.evaluate(async data => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, 1, 1).data.slice(0, 3).join(",");
  }, png.toString("base64"));
}

async function timing(page, id, phase) {
  await page.bringToFront();
  await cover(page, id);
  await page.waitForFunction(() => typeof window.coverAt === "number" &&
    performance.getEntriesByName("first-contentful-paint").length > 0);
  const sample = await page.evaluate(() => ({
    exposed: window.exposed,
    concealed: window.concealed,
    firstPaint: Math.round(performance.getEntriesByName("first-contentful-paint")[0].startTime),
    cover: Math.round(window.coverAt)
  }));
  const pixel = await renderedPixel(page);
  report("Visibility", phase, "exposed", sample.exposed, "temporary", sample.concealed,
    "FCP ms", sample.firstPaint, "modal ms", sample.cover, "modal pixel", pixel);
  check(sample.exposed === 0, "fixture visible before cover");
  check(pixel === modalColor, "final cover pixel mismatch");
}

test("MV3 worker, shared popup and options document, first run", async () => {
  const {ui} = await launch();
  await control(ui, "Save and continue").waitFor();
  check(await ui.getByText("Casual privacy only").isVisible(), "warning absent");
  check(await ui.locator("input[type=password]").count() === 2, "missing setup fields");
});

test("PIN confirmation, wrong PIN rejection and correct unlock", async () => {
  const app = await launch();
  const {ui} = app;
  const pin = String(randomInt(100000, 1000000));
  const wrong = String((Number(pin[0]) + 1) % 10) + pin.slice(1);
  await ui.fill("#secret", pin);
  await ui.fill("#confirmation", wrong);
  await control(ui, "Save and continue").click();
  await ui.getByText("Entries do not match.").waitFor();
  await setup(app, pin);
  const page = await visit(app.ctx);
  await lock(app);
  await cover(page, app.id);
  await ui.fill("#secret", wrong);
  await control(ui, "Unlock pages").click();
  await ui.getByText("Incorrect PIN or passphrase.").waitFor();
  await cover(page, app.id);
  await unlock(app, pin);
  await cover(page, app.id, false);
});

test("manual lock over existing tab blocks interaction and preserves draft", async () => {
  const app = await launch();
  const page = await visit(app.ctx);
  const secret = await setup(app);
  await page.fill("input", "draft");
  await lock(app);
  await page.bringToFront();
  await cover(page, app.id);
  await page.keyboard.press("Escape");
  await page.keyboard.type("ignored");
  const box = await page.locator("button").boundingBox();
  await page.mouse.click(box.x + 3, box.y + 3);
  await cover(page, app.id);
  await unlock(app, secret);
  await cover(page, app.id, false);
  check(await page.inputValue("input") === "draft", "draft changed");
  check(await page.innerText("button") === "test", "click reached page");
  await page.click("button");
  check(await page.innerText("button") === "clicked", "page remained blocked");
});

test("new tab, navigation, reload, history and visibility sampling", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const page = await visit(app.ctx);
  await timing(page, app.id, "new");
  await page.goto(origin + "/next");
  await timing(page, app.id, "navigation");
  await page.reload();
  await timing(page, app.id, "reload");
  await page.goBack();
  check(page.url() === origin + "/tab", "history changed");
  await cover(page, app.id);
});

test("separate browser windows share manual state", async () => {
  const app = await launch();
  const secret = await setup(app);
  const first = await visit(app.ctx);
  const [second, secondId] = await Promise.all([
    app.ctx.waitForEvent("page"),
    app.ui.evaluate(async url => (await chrome.windows.create({url, type: "normal"})).id,
      origin + "/second")
  ]);
  await second.waitForURL(origin + "/second");
  check(secondId !== await app.ui.evaluate(async () => (await chrome.windows.getCurrent()).id),
    "same browser window");
  await lock(app);
  for (const page of [first, second]) await cover(page, app.id);
  await unlock(app, secret);
  for (const page of [first, second]) await cover(page, app.id, false);
});

test("independent profiles with the same extension ID", async () => {
  const a = await launch();
  await setup(a);
  await lock(a);
  const first = await visit(a.ctx);
  await cover(first, a.id);
  const b = await launch();
  check(a.id === b.id, "different extension IDs");
  const secret = await setup(b);
  const second = await visit(b.ctx);
  await second.click("button");
  await lock(b);
  await cover(second, b.id);
  await unlock(b, secret);
  await cover(second, b.id, false);
  await cover(first, a.id);
  await a.ui.reload();
  await control(a.ui, "Unlock pages").waitFor();
});

test("credential record contains only salt, verifier, version and lock flag", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const valid = await app.ui.evaluate(async () => {
    const {profile} = await chrome.storage.local.get("profile");
    const bytes = (a, n) => Array.isArray(a) && a.length === n &&
      a.every(v => Number.isInteger(v) && v >= 0 && v <= 255);
    return profile.locked === true && profile.version === 1 &&
      Object.keys(profile).sort().join(",") === "locked,salt,verifier,version" &&
      bytes(profile.salt, 16) && bytes(profile.verifier, 32);
  });
  check(valid, "unexpected stored record");
});

test("real isolated world cannot read the verifier or trigger a privileged action", async () => {
  const app = await launch();
  await setup(app);
  const page = await visit(app.ctx);
  const result = await app.ui.evaluate(async url => {
    const tab = (await chrome.tabs.query({})).find(t => t.url === url);
    const [injection] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      world: "ISOLATED",
      func: async () => {
        const guard = typeof globalThis.refreshProfileVeil === "function";
        const status = () => chrome.runtime.sendMessage({action: "status"});
        const before = await status();
        let denied = false;
        try {
          const data = await chrome.storage.local.get("profile");
          denied = !Object.hasOwn(data, "profile");
        } catch {
          denied = true;
        }
        // An accepted lock would mutate state. No credential enters this world.
        try { await chrome.runtime.sendMessage({action: "lock"}); } catch {}
        const after = await status();
        return {guard, denied, limited: [before, after].every(reply =>
          reply.status === "open" && Object.keys(reply).length === 1)};
      }
    });
    return injection.result;
  }, page.url());
  check(result?.guard && result.denied && result.limited, "content world isolation failed");
  await page.click("button");
  await lock(app);
  await cover(page, app.id);
});

test("actual worker stop, revival and persisted lock", async () => {
  const app = await launch();
  const secret = await setup(app);
  await lock(app);
  const {ctx, ui} = app;
  const background = () => ui.evaluate(async () =>
    (await chrome.runtime.getContexts({contextTypes: ["BACKGROUND"]}))[0]?.contextId);
  const before = await background();
  check(before, "worker was not running");
  const cdp = await ctx.newCDPSession(ui);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  await ui.waitForFunction(async () =>
    (await chrome.runtime.getContexts({contextTypes: ["BACKGROUND"]})).length === 0);
  await cdp.detach();
  const page = await visit(ctx);
  await cover(page, app.id);
  const after = await background();
  check(after && before !== after, "worker did not restart");
  await ui.reload();
  await control(ui, "Unlock pages").waitFor();
  await unlock(app, secret);
  await cover(page, app.id, false);
});

test("locked browser restart restores the actual tab and samples startup visibility", async () => {
  const app = await launch();
  const secret = await setup(app);
  await lock(app);
  const url = origin + "/restore";
  const page = await visit(app.ctx, url);
  await cover(page, app.id);
  await app.ui.close();
  await page.bringToFront();
  await app.ctx.close();
  contexts.delete(app.ctx);
  const restarted = await launch(app.directory, true);
  check(restarted.id === app.id, "extension identity changed");
  await control(restarted.ui, "Unlock pages").waitFor();
  const restored = restarted.ctx.pages().find(p => p.url() === url);
  check(restored, "browser did not restore the fixture tab");
  await timing(restored, app.id, "session-restore");
  await unlock(restarted, secret);
  await cover(restored, app.id, false);
});

test("browser-internal page rejects extension injection", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const internal = await visit(app.ctx, "chrome://version/");
  await internal.bringToFront();
  const restricted = await app.ui.evaluate(async () => {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab?.id) return false;
    try {
      await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => true});
      return false;
    } catch {
      return true;
    }
  });
  check(restricted, "internal page injection succeeded");
  await cover(internal, app.id, false);
});

test("withholding and restoring site access changes coverage", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const page = await visit(app.ctx);
  await cover(page, app.id);
  const manager = await visit(app.ctx, "chrome://extensions/?id=" + app.id);
  const access = manager.locator("select#hostAccess");
  await access.selectOption("ON_CLICK");
  await app.ui.waitForFunction(async origin =>
    !await chrome.permissions.contains({origins: [origin + "/*"]}), "http://127.0.0.1");
  await page.reload();
  await page.click("button");
  check(await page.innerText("button") === "clicked", "withheld site remained blocked");
  await access.selectOption("ON_ALL_SITES");
  await app.ui.waitForFunction(async origin =>
    await chrome.permissions.contains({origins: [origin + "/*"]}), "http://127.0.0.1");
  await page.reload();
  await cover(page, app.id);
});

test("disabling the extension and reloading bypasses the cover", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const page = await visit(app.ctx);
  await cover(page, app.id);
  const manager = await visit(app.ctx, "chrome://extensions/");
  const toggle = manager.locator("extensions-item#" + app.id + " #enableToggle");
  await toggle.click();
  await manager.locator("extensions-item#" + app.id + " #enableToggle:not([checked])").waitFor();
  await page.reload();
  await page.click("button");
  check(await page.innerText("button") === "clicked", "page inaccessible after disablement");
});

// Hold just the disposable extension worker's event loop. No extension APIs
// are replaced. The fixed upper bound also permits recovery without a restart.
async function stallWorker(app, milliseconds) {
  const worker = app.ctx.serviceWorkers().find(w =>
    w.url() === "chrome-extension://" + app.id + "/worker.js");
  check(worker, "worker missing during fault injection");
  await worker.evaluate(ms => {
    setTimeout(() => {
      const end = performance.now() + ms;
      while (performance.now() < end) { /* deliberately busy */ }
    }, 0);
  }, milliseconds);
}

test("setup and unlocked pages release CSS, preserve layout and accept keyboard input", async () => {
  const app = await launch();
  const page = await visit(app.ctx);
  await page.locator("input").waitFor();
  check(await renderedPixel(page) === fixtureColor, "setup page concealed");
  await setup(app);
  await page.reload();
  await page.locator("input").waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.type("draft");
  check(await page.inputValue("input") === "draft", "unlocked keyboard navigation failed");
  check(await renderedPixel(page) === fixtureColor, "unlocked page concealed");
});

test("delayed locked status conceals pixels until the modal takes over", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const page = await app.ctx.newPage();
  await stallWorker(app, 1250);
  await page.goto(origin + "/delay");
  const pending = await renderedPixel(page);
  check(pending === temporaryColor, "temporary concealment pixel mismatch");
  check(!await page.locator("input").isVisible(), "input visible during delay");
  await timing(page, app.id, "delayed");
  check(await page.evaluate(() => window.concealed > 0), "delay not sampled");
  report("Pending pixel", pending);
});

test("timeout shows accessible recovery notice and bounded retry restores unlocked use", async () => {
  const app = await launch();
  await setup(app);
  const page = await app.ctx.newPage();
  const cdp = await app.ctx.newCDPSession(page);
  await stallWorker(app, 3300);
  await page.goto(origin + "/timeout");
  await cover(page, app.id);
  const {nodes} = await cdp.send("Accessibility.getFullAXTree");
  check(nodes.some(n => n.role.value === "heading" &&
    n.name?.value === "Lock status unavailable"), "missing recovery heading");
  check(await renderedPixel(page) === modalColor, "timeout exposed fixture");
  await cover(page, app.id, false);
  await page.click("button");
  check(await renderedPixel(page) === fixtureColor, "automatic retry failed");
});

test("malformed and unknown requests return safe errors and leave storage unchanged", async () => {
  const app = await launch();
  await setup(app);
  const valid = await app.ui.evaluate(async () => {
    const read = () => chrome.storage.local.get("profile").then(data => JSON.stringify(data));
    const before = await read();
    const invalid = [null, false, [], {}, {action: null}, {action: "constructor"},
      {action: "unknown"}, {action: "lock", extra: true}, {action: "retry", secret: null},
      {action: "status", unexpected: true}, {action: "unlock"}, {action: "setup", secret: []},
      {action: "unlock", secret: " ".repeat(257)}];
    for (const request of invalid) {
      const result = await chrome.runtime.sendMessage(chrome.runtime.id, request, {});
      if (result?.status !== "unavailable" || Object.keys(result).length !== 1) return false;
    }
    return before === await read() && (await chrome.runtime.sendMessage({action: "status"})).status === "open";
  });
  check(valid, "unsafe response or mutation");
  await lock(app);
});

// Use an additional real extension document as a competing responder. Stall
// the real worker briefly so that the intentionally invalid replies win.
test("missing, unknown and malformed status replies keep the page covered", async () => {
  const app = await launch();
  const secret = await setup(app);
  await lock(app);
  const page = await visit(app.ctx);
  await cover(page, app.id);
  await stallWorker(app, 1500);
  const rejected = await app.ui.evaluate(async url => {
    const tab = (await chrome.tabs.query({})).find(t => t.url === url);
    let value;
    function invalid(message, sender, respond) {
      if (sender.tab?.id === tab.id && message?.action === "status") respond(value);
    }
    chrome.runtime.onMessage.addListener(invalid);
    try {
      for (value of [undefined, null, {}, [], {status: "unknown"}, {status: ["open"]},
        {status: "open", error: true}, {status: "setup", partial: true}]) {
        if (await chrome.tabs.sendMessage(tab.id, "refresh") !== false) return false;
      }
      return true;
    } finally {
      chrome.runtime.onMessage.removeListener(invalid);
    }
  }, page.url());
  check(rejected, "malformed reply accepted");
  await cover(page, app.id);
  check(await renderedPixel(page) === modalColor, "failed status exposed pixels");
  await unlock(app, secret);
  await cover(page, app.id, false);
});

test("invalid settings response offers Retry and recovers the saved lock", async () => {
  const app = await launch();
  await setup(app);
  await lock(app);
  const other = await app.ctx.newPage();
  await app.ui.evaluate(() => {
    chrome.runtime.onMessage.addListener(function once(message, sender, respond) {
      if (message?.action === "status" && sender.url === location.href) {
        chrome.runtime.onMessage.removeListener(once);
        respond({status: "constructor"});
      }
    });
  });
  await stallWorker(app, 1200);
  await other.goto(app.ui.url());
  await control(other, "Retry").click();
  await control(other, "Unlock pages").waitFor();
});

async function main() {
  report("Playwright", require("playwright/package.json").version);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  let passed = 0, failed = 0;
  for (const {name, run} of tests) {
    try {
      await run();
      report("PASS", name);
      passed++;
    } catch (error) {
      // Playwright errors can contain fill arguments, profile paths or DOM text.
      const line = error.stack?.match(/native\.cjs:(\d+):/)?.[1] || "unknown";
      const reason = error instanceof CheckFailure ? error.message :
        (error.name === "TimeoutError" ? "timeout" : "browser error");
      report("FAIL", name, "-", reason, "at test line", line);
      failed++;
    } finally {
      await Promise.allSettled([...contexts].map(ctx => ctx.close()));
      contexts.clear();
    }
    if (!passed && failed) break; // No point launching again if installation failed.
  }
  const skipped = tests.length - passed - failed;
  report("Native totals:", tests.length, "passed", passed, "failed", failed, "skipped", skipped);
  annotate();
  if (failed || skipped) process.exitCode = 1;
}

main().catch(() => {
  console.error("Native runner failed outside a test");
  process.exitCode = 1;
}).finally(() => {
  server.close();
  rmSync(root, {recursive: true, force: true});
});
