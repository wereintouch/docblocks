import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const VECTOR_DIR = new URL("../../packages/react-ui/conformance/dbx-v1/", import.meta.url);
const VECTOR_FILES = [
  "X01.json",
  "X02.json",
  "X03.json",
  "X04.json",
  "X05.json",
  "X06.json",
  "X07.json",
  "X08.json",
  "X09.json",
];
const MANIFEST_FILE = "manifest.json";
const REVISION = "DBX/1";
const FIXTURE_REVISION = "candidate.4";

function isNonEmptyRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;
}

function isNonBlankString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

test("the DBX/1 fixture passport matches the exact files and their ordered raw-byte SHA-256", () => {
  const manifest = JSON.parse(readFileSync(new URL(MANIFEST_FILE, VECTOR_DIR), "utf8"));
  assert.equal(manifest.revision, REVISION);
  assert.equal(manifest.fixtureRevision, FIXTURE_REVISION);
  assert.deepEqual(manifest.files, VECTOR_FILES, "manifest files must be listed in digest order");

  const entries = readdirSync(VECTOR_DIR, { withFileTypes: true });
  assert.deepEqual(entries.map(({ name }) => name).sort(), [...VECTOR_FILES, MANIFEST_FILE].sort());
  for (const entry of entries) {
    assert.ok(entry.isFile(), `${entry.name} must be a regular file`);
  }

  const hash = createHash("sha256");
  for (const file of manifest.files) {
    hash.update(readFileSync(new URL(file, VECTOR_DIR)));
  }
  assert.equal(manifest.sha256, hash.digest("hex"), "fixture bytes must match the passport digest");
});

// This checks the scenario structure only. It does not execute bridge actions or verify outcomes.
test("DBX/1 vectors define named scenarios with setup, actions, and expected results", () => {
  for (const file of VECTOR_FILES) {
    const vector = JSON.parse(readFileSync(new URL(file, VECTOR_DIR), "utf8"));
    assert.ok(isNonEmptyRecord(vector), `${file}: expected a vector object`);
    assert.equal(vector.id, file.slice(0, -".json".length), `${file}: vector ID must match its filename`);
    assert.equal(vector.revision, REVISION, `${file}: wrong contract revision`);
    assert.ok(Array.isArray(vector.cases) && vector.cases.length > 0, `${file}: expected at least one case`);

    const caseNames = new Set();
    for (const [index, scenario] of vector.cases.entries()) {
      const label = `${file} case ${index + 1}`;
      assert.ok(isNonEmptyRecord(scenario), `${label}: expected a case object`);
      const { name, given, when, then } = scenario;
      assert.ok(isNonBlankString(name), `${label}: case must have a name`);
      assert.ok(!caseNames.has(name.trim()), `${label}: duplicate case name ${name}`);
      caseNames.add(name.trim());
      assert.ok(isNonEmptyRecord(given), `${label}: expected non-empty given setup`);
      assert.ok(isNonEmptyRecord(when), `${label}: expected a when object`);
      assert.ok(isNonEmptyRecord(then), `${label}: expected non-empty then results`);

      const actions = Object.hasOwn(when, "steps") ? when.steps : [when];
      assert.ok(Array.isArray(actions) && actions.length > 0, `${label}: expected at least one action`);
      for (const [stepIndex, step] of actions.entries()) {
        assert.ok(
          isNonEmptyRecord(step) && isNonBlankString(step.action),
          `${label} action ${stepIndex + 1}: expected a named action`
        );
      }
    }
  }
});
