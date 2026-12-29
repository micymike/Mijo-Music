import assert from "node:assert/strict";
import test from "node:test";
import {
  isAbortedMediaError,
  isInterruptedPlayError,
} from "../src/lib/audio/playErrors.ts";

test("classifies interrupted play() rejections as non-errors", () => {
  const abort = new Error("The play() request was interrupted by a call to load()");
  abort.name = "AbortError";
  assert.equal(isInterruptedPlayError(abort), true);

  const notAllowed = new Error("play() failed because the user didn't interact first");
  notAllowed.name = "NotAllowedError";
  assert.equal(isInterruptedPlayError(notAllowed), false);

  assert.equal(isInterruptedPlayError(new Error("network boom")), false);
  assert.equal(isInterruptedPlayError("AbortError"), false);
  assert.equal(isInterruptedPlayError(undefined), false);
});

test("classifies MEDIA_ERR_ABORTED (code 1) as a non-error", () => {
  assert.equal(isAbortedMediaError(1), true);
  assert.equal(isAbortedMediaError(2), false); // MEDIA_ERR_NETWORK
  assert.equal(isAbortedMediaError(3), false); // MEDIA_ERR_DECODE
  assert.equal(isAbortedMediaError(4), false); // MEDIA_ERR_SRC_NOT_SUPPORTED
  assert.equal(isAbortedMediaError(null), false);
  assert.equal(isAbortedMediaError(undefined), false);
});
