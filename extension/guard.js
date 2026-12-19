(() => {
  // This global belongs to the isolated extension world.
  if (globalThis.refreshProfileVeil) {
    globalThis.refreshProfileVeil();
    return;
  }
  const id = "veil-" + chrome.runtime.id;
  const host = document.createElement("div");
  host.id = id;
  host.dataset.profileVeil = "cover";
  host.style.setProperty("display", "block", "important");
  const shadow = host.attachShadow({mode: "closed"});
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "ProfileVeil-Libre");
  const title = document.createElement("h1");
  const hint = document.createElement("p");
  dialog.append(title, hint);
  shadow.append(dialog);
  const style = new CSSStyleSheet();
  style.replaceSync(`
    dialog, dialog::backdrop { background: #102c33; }
    dialog {
      position: fixed; inset: 0; box-sizing: border-box; margin: 0;
      width: 100%; height: 100%; max-width: none; max-height: none;
      border: 0; padding: 24px; color: #e9fffa; text-align: center;
      font: 16px/1.55 system-ui, sans-serif; overscroll-behavior: contain;
    }
    dialog[open] { display: grid; align-content: center; }
    h1 { font-size: 28px; margin: 0; }
    p { color: #b2ded9; margin: 8px 0; }
  `);
  shadow.adoptedStyleSheets = [style];
  dialog.oncancel = event => event.preventDefault();

  let covered = false;
  function block(event) {
    if (!host.isConnected) return;
    event.stopImmediatePropagation();
    if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
  }
  const events = ["keydown", "keyup", "keypress", "wheel", "touchmove", "click",
                  "pointerdown", "mousedown", "contextmenu", "paste", "copy"];

  function render(status) {
    const root = document.documentElement;
    if (!root) return;
    // A disabled or reloaded extension can leave an orphaned cover.
    const old = document.getElementById(id);
    if (old && old !== host && old.parentNode === root && old.dataset?.profileVeil === "cover") old.remove();
    const active = status !== "open" && status !== "setup";
    if (active !== covered) {
      for (const type of events) {
        if (active) window.addEventListener(type, block, {capture: true, passive: false});
        else window.removeEventListener(type, block, true);
      }
      covered = active;
    }
    if (!covered) {
      if (dialog.open) dialog.close();
      host.remove();
      root.setAttribute("data-profileveil-ready", "");
      return;
    }
    title.textContent = status === "locked" ? "Pages locked" : "Lock status unavailable";
    hint.textContent = status === "locked"
      ? "Open ProfileVeil-Libre in the browser toolbar to unlock."
      : "Check ProfileVeil-Libre in the toolbar, then switch away and back to retry.";
    if (!host.isConnected) root.append(host);
    if (!dialog.open) dialog.showModal();
    // Release the initial stylesheet only after the modal takes over.
    root.setAttribute("data-profileveil-ready", "");
  }

  let generation = 0;
  let retryTimer;
  async function refresh(retry = true) {
    const current = ++generation;
    clearTimeout(retryTimer);
    let timer;
    let status = "unavailable";
    try {
      const reply = await Promise.race([
        chrome.runtime.sendMessage({action: "status"}),
        new Promise(resolve => { timer = setTimeout(resolve, 2000); })
      ]);
      if (reply && typeof reply === "object" && !Array.isArray(reply) &&
          Object.keys(reply).length === 1 && Object.hasOwn(reply, "status") &&
          ["open", "setup", "locked"].includes(reply.status)) {
        status = reply.status;
      }
    } catch {
      if (!chrome.runtime?.id) return false;
    } finally {
      clearTimeout(timer);
    }
    if (current !== generation) return false;
    render(status);
    if (status === "unavailable" && retry) {
      retryTimer = setTimeout(() => refresh(false), 750);
    }
    return status !== "unavailable";
  }
  globalThis.refreshProfileVeil = refresh;
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id === chrome.runtime.id && message === "refresh") {
      refresh().then(respond, () => respond(false));
      return true;
    }
    return false;
  });
  window.addEventListener("pageshow", () => refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  if (document.documentElement) refresh();
  else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      refresh();
    });
    observer.observe(document, {childList: true});
  }
})();
