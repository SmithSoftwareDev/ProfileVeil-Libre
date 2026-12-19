const form = document.querySelector("form");
const button = document.querySelector("button");
const secret = document.querySelector("#secret");
const confirmation = document.querySelector("#confirmation");
const notice = document.querySelector("p");
const modes = {
  setup: ["Set up this profile", "Save and continue", "setup"],
  open: ["Pages unlocked", "Lock pages", "lock"],
  locked: ["Lock enabled", "Unlock pages", "unlock"],
  unavailable: ["Status unavailable", "Retry", "retry"]
};
let action;
let busy = false;

async function run(command) {
  if (busy) return;
  busy = button.disabled = true;
  notice.textContent = "";
  const message = {action: command};
  if (command === "setup" || command === "unlock") message.secret = secret.value;
  form.reset();
  let result;
  try {
    result = await chrome.runtime.sendMessage(message);
  } catch {
    result = null;
  }
  const status = result?.status ?? "unavailable";
  [document.querySelector("h1").textContent, button.textContent, action] = modes[status];
  secret.disabled = document.querySelector("#fields").hidden = !["setup", "locked"].includes(status);
  confirmation.disabled = document.querySelector("#repeat").hidden = status !== "setup";
  secret.autocomplete = status === "setup" ? "new-password" : "off";
  notice.textContent = status === "unavailable" ? "Cannot verify local state. Retry before relying on coverage."
    : result.error || (result.partial ? "Some tabs could not be confirmed. Check them individually." : "");
  form.hidden = busy = button.disabled = false;
  (secret.disabled ? button : secret).focus();
}

form.onsubmit = event => {
  event.preventDefault();
  if (action === "setup" && confirmation.value !== secret.value) {
    notice.textContent = "Entries do not match.";
    confirmation.focus();
    return;
  }
  run(action);
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.profile && !busy) run("status");
});
run("status");
