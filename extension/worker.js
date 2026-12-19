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
      return await chrome.tabs.sendMessage(tab.id, "refresh", {frameId: 0});
    } catch {
      await chrome.scripting.executeScript({
        target: {tabId: tab.id}, files: ["guard.js"], injectImmediately: true
      });
      return chrome.tabs.sendMessage(tab.id, "refresh", {frameId: 0});
    }
  }));
  return results.some(result => result.status === "rejected" || result.value !== true);
}

chrome.runtime.onInstalled.addListener(() => refreshTabs().catch(() => {}));
chrome.runtime.onStartup.addListener(() => refreshTabs().catch(() => {}));

function validRequest(request) {
  if (!request || typeof request !== "object" || Array.isArray(request) ||
      !Object.hasOwn(request, "action")) return false;
  const count = Object.keys(request).length;
  if (["status", "retry", "lock"].includes(request.action)) return count === 1;
  return ["setup", "unlock"].includes(request.action) && count === 2 &&
    Object.hasOwn(request, "secret") && typeof request.secret === "string" &&
    request.secret.length <= 256;
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (!validRequest(request) ||
      (request.action !== "status" && sender.url !== chrome.runtime.getURL("settings.html"))) {
    respond({status: "unavailable"});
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
