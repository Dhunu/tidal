import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Every test file gets its own empty database, so the real data/tracker.db is never touched.
process.env.TRACKER_DATA_DIR = mkdtempSync(path.join(tmpdir(), "tracker-test-"));
