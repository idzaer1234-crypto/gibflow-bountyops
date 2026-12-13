import test from "node:test";
import assert from "node:assert/strict";
import { readFlagValue } from "../src/args.js";

test("returns the value of a flag that is present", () => {
  assert.equal(
    readFlagValue(["--evidence-url", "https://example.com/docs"], "--evidence-url"),
    "https://example.com/docs"
  );
});

test("returns undefined when the flag is absent", () => {
  assert.equal(readFlagValue(["--repo", "owner/repo"], "--evidence-url"), undefined);
});

test("rejects a flag with no value", () => {
  assert.throws(() => readFlagValue(["--evidence-idempotency-key"], "--evidence-idempotency-key"), /requires a value/);
  assert.throws(() => readFlagValue(["--evidence-url"], "--evidence-url"), /requires a value/);
  assert.throws(() => readFlagValue(["--evidence-url", ""], "--evidence-url"), /requires a value/);
});

test("rejects a flag followed by another flag", () => {
  assert.throws(
    () => readFlagValue(["--evidence-url", "--amount", "25"], "--evidence-url"),
    /requires a value/
  );
});
