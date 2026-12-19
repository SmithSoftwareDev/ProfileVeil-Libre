const validSecret = value => typeof value === "string" &&
  value.trim().length >= 6 && value.length <= 256;
const bytes = (value, length) => Array.isArray(value) && value.length === length &&
  value.every(n => Number.isInteger(n) && n >= 0 && n <= 255);

async function derive(secret, salt) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt: new Uint8Array(salt)
  }, key, 256);
  return Array.from(new Uint8Array(bits));
}

export async function transition(store, {action, secret}) {
  const {profile} = await store.get("profile");
  if (profile !== undefined && (profile?.version !== 1 ||
      typeof profile.locked !== "boolean" || !bytes(profile.salt, 16) ||
      !bytes(profile.verifier, 32))) {
    throw new Error("Invalid profile");
  }

  const status = !profile ? "setup" : profile.locked ? "locked" : "open";
  if (action === "status") return {status};

  let next;
  if (action === "setup" && !profile && validSecret(secret)) {
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
    next = {version: 1, salt, verifier: await derive(secret, salt), locked: false};
  } else if (action === "lock" && status === "open") {
    next = {...profile, locked: true};
  } else if (action === "unlock" && status === "locked" && validSecret(secret)) {
    const candidate = await derive(secret, profile.salt);
    const mismatch = candidate.reduce((diff, byte, i) => diff | (byte ^ profile.verifier[i]), 0);
    if (mismatch) return {status, error: "Incorrect PIN or passphrase."};
    next = {...profile, locked: false};
  } else {
    return {status, error: "Check your entry and try again."};
  }
  await store.set({profile: next});
  return {status: next.locked ? "locked" : "open"};
}
