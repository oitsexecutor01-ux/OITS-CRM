import assert from "node:assert/strict";
import { test } from "node:test";
import { ensureCallAudio, releaseCallAudio } from "../src/lib/call-audio";

function fakeContext(state: AudioContextState, close: () => Promise<void>) {
  return { state, close } as AudioContext;
}
test("repeated cleanup detaches audio immediately and closes it only once", () => {
  let closes = 0;
  const ref = { current: fakeContext("running", async () => { closes++; }) as AudioContext | null };
  releaseCallAudio(ref); releaseCallAudio(ref);
  assert.equal(ref.current, null); assert.equal(closes, 1);
});
test("cleanup ignores an already closed context", () => {
  const ref = { current: fakeContext("closed", () => { throw new Error("Cannot close a closed AudioContext"); }) as AudioContext | null };
  releaseCallAudio(ref); assert.equal(ref.current, null);
});
test("a racing close rejection and synchronous close failure do not escape cleanup", async () => {
  for (const close of [() => Promise.reject(new Error("Already closed")), () => { throw new Error("Already closed"); }]) {
    const ref = { current: fakeContext("running", close) as AudioContext | null };
    releaseCallAudio(ref); assert.equal(ref.current, null);
  }
  // Flush rejections; the node test runner fails on unhandled rejections.
  await new Promise(resolve => setImmediate(resolve));
});
test("audio can be unlocked again after cleanup or an externally closed context", () => {
  let creates = 0;
  const create = () => { creates++; return fakeContext("suspended", async () => {}); };
  const ref: { current: AudioContext | null } = { current: null };
  const first = ensureCallAudio(ref, create);
  assert.equal(ensureCallAudio(ref, create), first); assert.equal(creates, 1);
  releaseCallAudio(ref);
  assert.notEqual(ensureCallAudio(ref, create), first); assert.equal(creates, 2);
  ref.current = fakeContext("closed", async () => {});
  assert.equal(ensureCallAudio(ref, create).state, "suspended"); assert.equal(creates, 3);
});
