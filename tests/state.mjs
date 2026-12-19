import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {transition} from "../extension/state.js";

function fixture() {
  let data = {};
  const store = {
    get: async () => structuredClone(data),
    set: async value => { data = structuredClone(value); }
  };
  return {store, run: (action, secret) => transition(store, {action, secret})};
}

test("first run, salted verifier and authenticated transitions", async () => {
  const secret = randomUUID();
  const {run, store} = fixture();
  assert.equal((await run("status")).status, "setup");
  assert.ok((await run("setup", secret.slice(0, 5))).error);
  assert.equal((await run("setup", secret)).status, "open");
  const saved = await store.get();
  assert.equal(JSON.stringify(saved).includes(secret), false);
  const other = fixture();
  await other.run("setup", secret);
  assert.notDeepEqual(saved.profile.salt, (await other.store.get()).profile.salt);
  assert.notDeepEqual(saved.profile.verifier, (await other.store.get()).profile.verifier);
  assert.ok((await run("setup", randomUUID())).error);
  assert.equal((await run("lock")).status, "locked");
  assert.ok((await run("unlock", randomUUID())).error);
  assert.deepEqual(await run("status"), {status: "locked"});
  assert.deepEqual(await run("unlock", secret), {status: "open"});
});

test("failed writes preserve prior state, malformed storage cannot reset credentials", async () => {
  const {run, store} = fixture();
  const secret = randomUUID();
  await run("setup", secret);
  await run("lock");
  const set = store.set;
  store.set = async () => { throw Error("write failed"); };
  await assert.rejects(run("unlock", secret), /write failed/);
  assert.deepEqual(await run("status"), {status: "locked"});
  store.set = set;
  await run("unlock", secret);
  assert.equal((await run("status")).status, "open");
  await set({profile: null});
  await assert.rejects(run("setup", secret), /Invalid profile/);
});
