import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  computeSeededLock,
  type SeededInvalidRecordSet,
  type SeededLock
} from "./seeded.js";

const recordsPath = fileURLToPath(new URL("../verification/seeded-invalid-records.json", import.meta.url));
const lockPath = fileURLToPath(new URL("../verification/seeded-invalid-records.lock.json", import.meta.url));

const set = JSON.parse(readFileSync(recordsPath, "utf8")) as SeededInvalidRecordSet;
const next = computeSeededLock(set);

if (existsSync(lockPath)) {
  const existing = JSON.parse(readFileSync(lockPath, "utf8")) as SeededLock;
  if (existing.algorithm !== "sha256") {
    console.error(`Unsupported lock algorithm: ${existing.algorithm}`);
    process.exit(1);
  }
  if (existing.records.length > next.records.length) {
    console.error(`Lock has ${existing.records.length} entries but the record set has ${next.records.length}; records cannot be removed.`);
    process.exit(1);
  }
  for (let index = 0; index < existing.records.length; index += 1) {
    const locked = existing.records[index];
    const current = next.records[index];
    if (locked.id !== current.id) {
      console.error(`Append-only violation at index ${index}: locked id ${locked.id} but found ${current.id}.`);
      process.exit(1);
    }
    if (locked.sha256 !== current.sha256) {
      console.error(`Append-only violation: record ${locked.id} changed since it was locked.`);
      process.exit(1);
    }
  }
  if (existing.records.length === next.records.length) {
    if (existing.rootHash === next.rootHash) {
      console.log(`Lock is already up to date (${next.records.length} records).`);
      process.exit(0);
    }
    console.error("Lock rootHash does not match the current record set.");
    process.exit(1);
  }
  console.log(`Appending ${next.records.length - existing.records.length} new record(s) to the lock.`);
}

writeFileSync(lockPath, `${JSON.stringify(next, null, 2)}\n`);
console.log(`Wrote ${lockPath} with ${next.records.length} locked records (rootHash ${next.rootHash}).`);
