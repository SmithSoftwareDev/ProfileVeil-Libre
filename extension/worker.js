import {transition} from "./state.js";

const store = chrome.storage.local;
const restrict = () => store.setAccessLevel({accessLevel: "TRUSTED_CONTEXTS"});
const ready = restrict().catch(() => false);
let queue = Promise.resolve();

// Reach documents that predate installation too. A restricted or closed tab
// must never prevent updates to other tabs. Guards pull the latest state.
async function refreshTabs() {
  const tabs = await chrome.tabs.query({url: ["http://*/*", "https://*/*"]});
  const results = await Promise.allSettled(tabs.map(async tab => {
    try {
      await chrome.tabs.sendMessage(tab.id, "refresh", {frameId: 0});
    } catch {
      await chrome.scripting.executeScript({
        target: {tabId: tab.id}, files: ["guard.js"], injectImmediately: true
      });
    }
  }));
  return results.some(result => result.status === "rejected");
}

chrome.runtime.onInstalled.addListener(() => refreshTabs().catch(() => {}));
chrome.runtime.onStartup.addListener(() => refreshTabs().catch(() => {}));

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id ||
      (request?.action !== "status" && sender.url !== chrome.runtime.getURL("settings.html"))) {
    return false;
  }
  // Serialize read-modify-write operations, including competing setup windows.
  // Notify tabs outside the queue so their status reads cannot deadlock.
  queue = queue.then(async () => {
    if (await ready === false) await restrict();
    return transition(store, request.action === "retry" ? {action: "status"} : request);
  }).catch(() => ({status: "unavailable"}));

  queue.then(async result => {
    if (request.action !== "status" && !result.error && result.status !== "unavailable") {
      result.partial = await Promise.race([
        refreshTabs().catch(() => true),
        new Promise(resolve => setTimeout(() => resolve(true), 2000))
      ]);
    }
    respond(result);
  });
  return true;
});
