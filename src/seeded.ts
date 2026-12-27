import { createHash } from "node:crypto";
import type { BountyPlan } from "./types.js";
import { VERIFIER_VERSION, validatePlan } from "./validator.js";

export type SeededInvalidRecord = {
  id: string;
  category: string;
  description: string;
  overrides: Partial<BountyPlan>;
  expectedValid: boolean;
  expectedRejectionReason: string;
  verifierVersion: string;
  testCommand: string;
  mergeSha: string;
};

export type SeededInvalidRecordSet = {
  schemaVersion: number;
  frozen: boolean;
  appendOnly: boolean;
  verifierVersion: string;
  testCommand: string;
  mergeSha: string;
  mergeShaSource: string;
  seededAt: string;
  policy: string;
  basePlan: BountyPlan;
  records: SeededInvalidRecord[];
};

export type SeededLockEntry = {
  id: string;
  sha256: string;
};

export type SeededLock = {
  schemaVersion: number;
  algorithm: string;
  rootHash: string;
  records: SeededLockEntry[];
};

export type SeededRecordResult = {
  id: string;
  category: string;
  pass: boolean;
  valid: boolean;
  expectedRejectionReason: string;
  actualErrors: string[];
  verifierVersion: string;
  testCommand: string;
  mergeSha: string;
  sha256: string;
  failures: string[];
};

export type SeededVerificationReport = {
  ok: boolean;
  verifierVersion: string;
  mergeSha: string;
  testCommand: string;
  checkedAt: string;
  total: number;
  passed: number;
  failed: number;
  setFailures: string[];
  results: SeededRecordResult[];
};

const MERGE_SHA_PATTERN = /^[0-9a-f]{40}$/;

function sortForKeyOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortForKeyOrder);
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([key, entryValue]) => [key, sortForKeyOrder(entryValue)]));
  }
  return value;
}

export function canonicalize(value: unknown): string {
  return JSON.stringify(sortForKeyOrder(value));
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function hashSeededRecord(record: SeededInvalidRecord): string {
  return sha256Hex(canonicalize(record));
}

export function computeSeededLock(set: SeededInvalidRecordSet): SeededLock {
  const entries: SeededLockEntry[] = set.records.map((record) => ({
    id: record.id,
    sha256: hashSeededRecord(record)
  }));
  return {
    schemaVersion: 1,
    algorithm: "sha256",
    rootHash: sha256Hex(canonicalize(entries)),
    records: entries
  };
}

export function verifySeededInvalidRecords(
  set: SeededInvalidRecordSet,
  lock: SeededLock | null,
  now: Date = new Date()
): SeededVerificationReport {
  const setFailures: string[] = [];
  const results: SeededRecordResult[] = [];

  if (set.schemaVersion !== 1) setFailures.push(`unsupported schemaVersion: ${set.schemaVersion}`);
  if (set.frozen !== true || set.appendOnly !== true) {
    setFailures.push("seeded record set must declare frozen: true and appendOnly: true");
  }
  if (set.verifierVersion !== VERIFIER_VERSION) {
    setFailures.push(`set verifierVersion ${set.verifierVersion} does not match current verifier ${VERIFIER_VERSION}`);
  }
  if (!MERGE_SHA_PATTERN.test(set.mergeSha)) {
    setFailures.push(`set mergeSha is not a 40-character commit SHA: ${set.mergeSha}`);
  }
  if (Array.isArray(set.records) === false || set.records.length === 0) {
    setFailures.push("seeded record set has no records");
  }

  const seenIds = new Set<string>();
  for (const record of set.records ?? []) {
    const failures: string[] = [];
    const sha256 = hashSeededRecord(record);

    if (seenIds.has(record.id)) failures.push(`duplicate record id: ${record.id}`);
    seenIds.add(record.id);

    if (record.verifierVersion !== VERIFIER_VERSION) {
      failures.push(`record verifierVersion ${record.verifierVersion} does not match current verifier ${VERIFIER_VERSION}`);
    }
    if (record.verifierVersion !== set.verifierVersion) {
      failures.push(`record verifierVersion ${record.verifierVersion} does not match set verifierVersion ${set.verifierVersion}`);
    }
    if (record.mergeSha !== set.mergeSha) {
      failures.push(`record mergeSha ${record.mergeSha} does not match set mergeSha ${set.mergeSha}`);
    }
    if (!MERGE_SHA_PATTERN.test(record.mergeSha)) {
      failures.push(`record mergeSha is not a 40-character commit SHA: ${record.mergeSha}`);
    }
    if (record.testCommand !== set.testCommand) {
      failures.push(`record testCommand ${record.testCommand} does not match set testCommand ${set.testCommand}`);
    }

    const plan: BountyPlan = { ...set.basePlan, ...record.overrides };
    const validation = validatePlan(plan);

    if (validation.valid !== false) {
      failures.push("verifier accepted an invalid record");
    }
    if (record.expectedValid !== false) {
      failures.push("seeded invalid record must declare expectedValid: false");
    }
    if (!validation.errors.includes(record.expectedRejectionReason)) {
      failures.push(
        `expected rejection reason not found: ${JSON.stringify(record.expectedRejectionReason)}; actual: ${JSON.stringify(validation.errors)}`
      );
    }

    results.push({
      id: record.id,
      category: record.category,
      pass: failures.length === 0,
      valid: validation.valid,
      expectedRejectionReason: record.expectedRejectionReason,
      actualErrors: validation.errors,
      verifierVersion: record.verifierVersion,
      testCommand: record.testCommand,
      mergeSha: record.mergeSha,
      sha256,
      failures
    });
  }

  if (!lock) {
    setFailures.push("lock file is missing; run npm run seeded:lock to freeze the current record set");
  } else {
    if (lock.algorithm !== "sha256") setFailures.push(`unsupported lock algorithm: ${lock.algorithm}`);
    if (lock.records.length > set.records.length) {
      setFailures.push(`lock has ${lock.records.length} entries but the record set has only ${set.records.length}`);
    }
    const expected = computeSeededLock(set);
    if (lock.rootHash !== expected.rootHash) {
      setFailures.push("lock rootHash does not match the current record set");
    }
    const comparable = Math.min(lock.records.length, set.records.length);
    for (let index = 0; index < comparable; index += 1) {
      const locked = lock.records[index];
      const current = expected.records[index];
      if (locked.id !== current.id) {
        setFailures.push(`append-only violation at index ${index}: locked id ${locked.id} but found ${current.id}`);
      } else if (locked.sha256 !== current.sha256) {
        setFailures.push(`append-only violation: record ${locked.id} changed since it was locked`);
      }
    }
    const lockedIds = new Set(lock.records.map((entry) => entry.id));
    for (const record of set.records) {
      if (!lockedIds.has(record.id)) {
        setFailures.push(`record ${record.id} is not in the lock file; run npm run seeded:lock to append it`);
      }
    }
  }

  const passed = results.filter((result) => result.pass).length;
  const failed = results.length - passed;

  return {
    ok: setFailures.length === 0 && failed === 0,
    verifierVersion: VERIFIER_VERSION,
    mergeSha: set.mergeSha,
    testCommand: set.testCommand,
    checkedAt: now.toISOString(),
    total: results.length,
    passed,
    failed,
    setFailures,
    results
  };
}
