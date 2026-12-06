import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const FIXTURE_ROOT = path.join(__dirname, "fixtures", "echo5-validation");
const PROTOCOLS_PATH = path.join(REPO_ROOT, "runtime", "protocols.json");

const expectations = JSON.parse(
  fs.readFileSync(path.join(FIXTURE_ROOT, "expectations.json"), "utf8")
);
const activeProtocolsDoc = JSON.parse(fs.readFileSync(PROTOCOLS_PATH, "utf8"));

/**
 * Reference validator used ONLY to verify internal consistency of the Task 3
 * fictional fixtures against expectations.json.
 * Production index/import schema and validator are owned by the integrator.
 */
function validateLibraryIndexFixture(filePath) {
  const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const libRoot = path.resolve(path.dirname(filePath));
  const seenIds = new Set();

  for (const entry of doc.entries || []) {
    if (seenIds.has(entry.entry_id)) {
      return { outcome: "REJECT", reasonCode: "DUPLICATE_ENTRY_ID" };
    }
    seenIds.add(entry.entry_id);

    const resolved = path.resolve(libRoot, entry.path || "");
    if (!resolved.startsWith(libRoot + path.sep)) {
      return { outcome: "REJECT", reasonCode: "PATH_TRAVERSAL_DENIED" };
    }
    if (!fs.existsSync(resolved)) {
      return { outcome: "REJECT", reasonCode: "MISSING_REFERENCED_FILE" };
    }
    if (
      !Number.isInteger(entry.page_start) ||
      !Number.isInteger(entry.page_end) ||
      !Number.isInteger(entry.page_count) ||
      entry.page_start < 1 ||
      entry.page_end < entry.page_start ||
      entry.page_end > entry.page_count
    ) {
      return { outcome: "REJECT", reasonCode: "INVALID_PAGE_RANGE" };
    }
  }

  return { outcome: "ACCEPT", reasonCode: "VALID_INDEX" };
}

function validateSessionImportFixture(filePath) {
  const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));

  if (doc.revealed !== true || !doc.reveal || !doc.reveal.revealed_at) {
    return { outcome: "REJECT", reasonCode: "MISSING_REVEAL" };
  }

  const activeProto = activeProtocolsDoc.protocols?.[doc.protocol_id];
  const isActiveMatch = activeProto && activeProto.version === doc.protocol_version;

  if (!isActiveMatch) {
    const archivalMatch = (expectations.archival_protocols_allowlist || []).find(
      (a) => a.protocol_id === doc.protocol_id && a.protocol_version === doc.protocol_version
    );
    if (archivalMatch) {
      return { outcome: "ACCEPT_ARCHIVAL_ONLY", reasonCode: "ARCHIVAL_PROTOCOL_VERSION" };
    }
    return { outcome: "REJECT", reasonCode: "UNKNOWN_PROTOCOL_VERSION" };
  }

  const hasUnknownOptional =
    doc.model_info?.viewer_model === "unknown" ||
    doc.evaluation?.judge_opinion === null;

  if (hasUnknownOptional) {
    return {
      outcome: "ACCEPT_WITH_UNKNOWN_METADATA",
      reasonCode: "VALID_REVEALED_WITH_UNKNOWN_FIELDS",
    };
  }

  return { outcome: "ACCEPT", reasonCode: "VALID_REVEALED_SESSION" };
}

test("ECHO-5 Task 3 fixtures exist, parse cleanly, and match expectations.json", async (t) => {
  assert.ok(Array.isArray(expectations.cases) && expectations.cases.length >= 7);

  for (const c of expectations.cases) {
    await t.test(`${c.sample_id}: ${c.scenario} -> ${c.expected_outcome}`, () => {
      const fullPath = path.join(FIXTURE_ROOT, c.file);
      assert.equal(fs.existsSync(fullPath), true, `Fixture file missing: ${c.file}`);

      const result =
        c.category === "library_index"
          ? validateLibraryIndexFixture(fullPath)
          : validateSessionImportFixture(fullPath);

      assert.equal(result.outcome, c.expected_outcome, `Outcome mismatch for ${c.sample_id}`);
      assert.equal(
        result.reasonCode,
        c.expected_reason_code,
        `Reason code mismatch for ${c.sample_id}`
      );
    });
  }
});
