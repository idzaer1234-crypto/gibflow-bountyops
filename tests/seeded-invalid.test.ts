import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  computeSeededLock,
  verifySeededInvalidRecords,
  type SeededInvalidRecordSet,
  type SeededLock
} from "../src/seeded.js";
import { VERIFIER_VERSION } from "../src/validator.js";

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), "utf8")) as T;
}

const set = readJson<SeededInvalidRecordSet>("../verification/seeded-invalid-records.json");
const lock = readJson<SeededLock>("../verification/seeded-invalid-records.lock.json");

assert.equal(set.verifierVersion, VERIFIER_VERSION);
assert.equal(set.frozen, true);
assert.equal(set.appendOnly, true);
assert.match(set.mergeSha, /^[0-9a-f]{40}$/);
assert.ok(set.records.length >= 15, "expected a broad set of seeded invalid records");

const categories = new Set(set.records.map((record) => record.category));
for (const required of ["lookalike-domain", "repository-mismatch", "embedded-credentials", "invalid-amount"]) {
  assert.ok(categories.has(required), `missing seeded category: ${required}`);
}

const ids = set.records.map((record) => record.id);
assert.equal(new Set(ids).size, ids.length, "record ids must be unique");

for (const record of set.records) {
  assert.equal(record.expectedValid, false);
  assert.equal(record.verifierVersion, VERIFIER_VERSION);
  assert.equal(record.testCommand, set.testCommand);
  assert.equal(record.mergeSha, set.mergeSha);
  assert.ok(record.expectedRejectionReason.length > 0, `record ${record.id} needs an expected rejection reason`);
}

const computedLock = computeSeededLock(set);
assert.equal(lock.algorithm, "sha256");
assert.deepEqual(lock, computedLock, "record set must stay frozen; append new records and run npm run seeded:lock");

const report = verifySeededInvalidRecords(set, lock);
assert.equal(report.ok, true, JSON.stringify({ setFailures: report.setFailures, failed: report.results.filter((r) => !r.pass) }, null, 2));
assert.equal(report.total, set.records.length);
assert.equal(report.failed, 0);
assert.equal(report.passed, set.records.length);

// A tampered record must be caught by the verifier.
const tamperedSet: SeededInvalidRecordSet = {
  ...set,
  records: set.records.map((record, index) =>
    index === 0 ? { ...record, overrides: { sourceIssue: "https://github.com/acme/project/issues/12" } } : record
  )
};
const tamperedReport = verifySeededInvalidRecords(tamperedSet, lock);
assert.equal(tamperedReport.ok, false);
assert.ok(tamperedReport.setFailures.some((failure) => failure.includes("append-only violation")));
assert.ok(tamperedReport.results[0].failures.some((failure) => failure.includes("verifier accepted an invalid record")));

// A wrong expected rejection reason must also fail.
const wrongReasonSet: SeededInvalidRecordSet = {
  ...set,
  records: set.records.map((record, index) =>
    index === 0 ? { ...record, expectedRejectionReason: "some other reason" } : record
  )
};
assert.equal(verifySeededInvalidRecords(wrongReasonSet, null).ok, false);

console.log(`seeded invalid record tests passed (${report.passed}/${report.total}, verifier ${report.verifierVersion}, merge ${report.mergeSha.slice(0, 7)})`);
