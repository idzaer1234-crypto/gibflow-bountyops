import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEnvFile } from "../src/env.js";

function tempEnvFile(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), "gibflow-env-"));
  const path = join(dir, ".env");
  writeFileSync(path, contents, "utf8");
  return path;
}

test("loads KEY=value pairs from a .env file", () => {
  const path = tempEnvFile([
    "# comment",
    "LIVEWEBDATA_API_KEY=from-file",
    "export OTHER_KEY=\"quoted value\""
  ].join("\n"));
  const env: NodeJS.ProcessEnv = {};
  loadEnvFile(path, env);
  assert.equal(env.LIVEWEBDATA_API_KEY, "from-file");
  assert.equal(env.OTHER_KEY, "quoted value");
});

test("does not override variables already set in the environment", () => {
  const path = tempEnvFile("LIVEWEBDATA_API_KEY=from-file\n");
  const env: NodeJS.ProcessEnv = { LIVEWEBDATA_API_KEY: "from-shell" };
  loadEnvFile(path, env);
  assert.equal(env.LIVEWEBDATA_API_KEY, "from-shell");
});

test("ignores a missing .env file", () => {
  const env: NodeJS.ProcessEnv = {};
  assert.doesNotThrow(() => loadEnvFile(join(tmpdir(), "gibflow-missing-env-file"), env));
  assert.deepEqual(env, {});
});
