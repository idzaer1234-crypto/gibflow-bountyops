import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  verifySeededInvalidRecords,
  type SeededInvalidRecordSet,
  type SeededLock
} from "./seeded.js";

const recordsPath = fileURLToPath(new URL("../verification/seeded-invalid-records.json", import.meta.url));
const lockPath = fileURLToPath(new URL("../verification/seeded-invalid-records.lock.json", import.meta.url));

const set = JSON.parse(readFileSync(recordsPath, "utf8")) as SeededInvalidRecordSet;
const lock = existsSync(lockPath) ? (JSON.parse(readFileSync(lockPath, "utf8")) as SeededLock) : null;

const report = verifySeededInvalidRecords(set, lock);

console.log(
  JSON.stringify(
    {
      ok: report.ok,
      verifierVersion: report.verifierVersion,
      mergeSha: report.mergeSha,
      testCommand: report.testCommand,
      checkedAt: report.checkedAt,
      total: report.total,
      passed: report.passed,
      failed: report.failed,
      setFailures: report.setFailures,
      results: report.results.map((result) => ({
        id: result.id,
        category: result.category,
        pass: result.pass,
        expectedRejectionReason: result.expectedRejectionReason,
        actualErrors: result.actualErrors,
        verifierVersion: result.verifierVersion,
        testCommand: result.testCommand,
        mergeSha: result.mergeSha,
        sha256: result.sha256,
        failures: result.failures
      }))
    },
    null,
    2
  )
);

if (!report.ok) process.exit(1);
