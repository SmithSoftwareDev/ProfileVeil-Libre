// Default mode requires a browser that permits unpacked extensions.
// --harness runs the identical UI and guard scripts with simulated Chrome APIs.
const {chromium} = require("playwright");
const {randomUUID} = require("node:crypto");
const {mkdtempSync, readFileSync, rmSync} = require("node:fs");
const {createServer} = require("node:http");
const {tmpdir} = require("node:os");
const {resolve, join} = require("node:path");
const assert = require("node:assert/strict");

const harness = process.argv.includes("--harness");
const dir = resolve(__dirname, "../extension");
const profile = mkdtempSync(join(tmpdir(), "veil-test-"));
const files = ["settings.html", "settings.js", "settings.css", "guard.js", "worker.js", "state.js"];
const server = createServer((req, res) => {
  const file = req.url.slice(1);
  res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" :
    file.endsWith(".css") ? "text/css" : "text/html");
  res.end(files.includes(file) ? readFileSync(join(dir, file)) :
    '<input><button onclick="this.textContent=1">0</button>');
});

let context, origin, settings, id, worker, disabled = false;
async function startWorker() {
  worker = await context.newPage();
  await worker.goto(origin + "/background");
  await worker.exposeFunction("listTabs", () => context.pages().flatMap((p, i) =>
    p.url().startsWith(origin + "/page") ? [{id: i}] : []));
  await worker.exposeFunction("inject", async ({target}) => {
    await context.pages()[target.tabId].addScriptTag({path: join(dir, "guard.js")});
  });
  await worker.exposeFunction("notifyTab", i =>
    context.pages()[i].evaluate(() => new Promise(resolve =>
      window.receive("refresh", {id: "test"}, resolve))));
  await worker.evaluate(async () => {
    window.chrome.runtime = {
      id: "test", getURL: name => location.origin + "/" + name,
      onMessage: {addListener: fn => window.receive = fn},
      onStartup: {addListener() {}}, onInstalled: {addListener() {}}
    };
    window.chrome.storage = {local: {
      setAccessLevel: async () => {},
      get: async () => JSON.parse(localStorage.data || "{}"),
      set: async data => { localStorage.data = JSON.stringify(data); }
    }};
    window.chrome.scripting = {executeScript: window.inject};
    window.chrome.tabs = {query: window.listTabs, sendMessage: window.notifyTab};
    await import("/worker.js");
  });
}

async function launch(directory = profile) {
  context = await chromium.launchPersistentContext(directory, {
    channel: "chromium", executablePath: process.env.CHROMIUM || undefined,
    args: harness ? [] : ["--disable-extensions-except=" + dir, "--load-extension=" + dir]
  });
  context.setDefaultTimeout(6000);
  console.log(await context.browser().version(), harness ? "simulated APIs" : "native MV3");
  if (!harness) {
    const sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    id = new URL(sw.url()).hostname;
    settings = "chrome-extension://" + id + "/settings.html";
    return;
  }
  id = "test";
  settings = origin + "/settings.html";
  await startWorker();
  await context.exposeBinding("send", ({page}, msg) =>
    worker.evaluate(([url, request]) => new Promise(resolve => {
      if (!window.receive(request, {id: "test", url}, resolve)) resolve(null);
    }), [page.url(), msg]));
  await context.exposeFunction("enabled", () => !disabled);
  await context.addInitScript(({origin, guard}) => {
    if (location.origin !== origin || location.pathname === "/background") return;
    window.chrome.runtime = {
      id: "test", sendMessage: window.send,
      onMessage: {addListener: fn => window.receive = fn}
    };
    window.chrome.storage = {onChanged: {addListener() {}}};
    if (location.pathname.startsWith("/page") && location.pathname !== "/page-existing") {
      window.enabled().then(ok => { if (ok) (0, eval)(guard); });
    }
  }, {origin, guard: readFileSync(join(dir, "guard.js"), "utf8")});
}

async function visit(url) {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function covered(page, expected = true) {
  await page.waitForFunction(([id, expected]) =>
    !!document.getElementById("veil-" + id) === expected, [id, expected]);
  if (expected) assert.ok(await page.evaluate(() =>
    document.elementFromPoint(10, 10)?.id.startsWith("veil-")));
}

async function main() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  await launch();
  const secret = randomUUID();
  const first = await visit(origin + "/page-existing");
  await first.fill("input", "draft");
  const ui = await visit(settings);
  await ui.fill("#secret", secret);
  await ui.fill("#confirmation", randomUUID());
  await ui.click("button");
  await ui.getByText("Entries do not match.").waitFor();
  await ui.fill("#confirmation", secret);
  await ui.click("button");
  await ui.getByText("Lock pages", {exact: true}).click();
  await covered(first);
  await first.bringToFront();
  await first.keyboard.press("Escape");
  await first.keyboard.type("ignored");
  const box = await first.locator("button").boundingBox();
  await first.mouse.click(box.x + 5, box.y + 5);
  assert.equal(await first.innerText("button"), "0");
  assert.equal(await first.inputValue("input"), "draft");
  await covered(first);
  if (harness) assert.deepEqual(await first.evaluate(() => window.send({action: "unlock"})),
    {status: "unavailable"});
  const next = await visit(origin + "/page2");
  await covered(next);
  await next.goto(origin + "/page3");
  await covered(next);
  await next.reload();
  await covered(next);
  const internal = await visit("chrome://version");
  await covered(internal, false);
  await ui.fill("#secret", randomUUID());
  await ui.click("button");
  await ui.getByText("Incorrect PIN or passphrase.").waitFor();
  await covered(first);
  await ui.fill("#secret", secret);
  await ui.click("button");
  await covered(first, false);
  await covered(next, false);
  assert.equal(await first.inputValue("input"), "draft");
  await first.click("button");
  assert.equal(await first.innerText("button"), "1");
  console.log("PASS setup, interaction, navigation, reload, internal page, unlock, draft");
  await ui.getByText("Lock pages", {exact: true}).click();
  await covered(first);
  if (harness) {
    await worker.evaluate(() => {
      const store = chrome.storage.local;
      const get = store.get;
      store.get = async () => {
        store.get = get;
        throw Error("temporary read failure");
      };
    });
    await ui.reload();
    await ui.getByText("Status unavailable", {exact: true}).waitFor();
    await ui.getByText("Retry", {exact: true}).click();
    await ui.getByText("Unlock pages", {exact: true}).waitFor();
    console.log("PASS simulated read failure and retry");
    await worker.close();
    await startWorker();
  } else {
    const cdp = await context.newCDPSession(ui);
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
  }
  await ui.reload();
  await ui.getByText("Unlock pages", {exact: true}).waitFor();
  await context.close();
  await launch();
  const restored = await visit(origin + "/page");
  await covered(restored);
  const reopened = await visit(settings);
  await reopened.getByText("Unlock pages", {exact: true}).waitFor();
  console.log("PASS worker recreation and persistent profile relaunch");
  if (harness) disabled = true;
  else {
    const manager = await visit("chrome://extensions");
    await manager.locator("extensions-item#" + id + " #enableToggle").click();
    await manager.waitForFunction(id =>
      document.querySelector("extensions-manager").shadowRoot.querySelector("extensions-item-list")
        .shadowRoot.getElementById(id)?.data.state === "DISABLED", id);
  }
  await restored.reload();
  await restored.click("button");
  assert.equal(await restored.innerText("button"), "1");
  console.log("PASS disablement bypass after reload");
  await context.close();
  disabled = false;
  await launch("");
  const fresh = await visit(settings);
  await fresh.getByText("Set up this profile", {exact: true}).waitFor();
  console.log("PASS separate profile starts unconfigured");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await context?.close();
  server.close();
  rmSync(profile, {recursive: true, force: true});
});
