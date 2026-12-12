// Checks that regression tests fail against the code they were written to
// catch a bug in, and pass on this code.
//
//   npm run test:original -- <commit> [title pattern]
//
// The commit is required. This used to default to main, but the author
// recreates main as a single commit of the already-fixed code each time
// the project is published, so "main" stops meaning "before the fix" and
// every check would report a failure. Give the commit the bug was in
// instead, and a pattern (a vitest -t regex, "regression:" by default)
// that picks the tests written against it, for example:
//
//   npm run test:original -- 5c2e7fc "regression: (a binned|pagesLeftOut|a page left)"
//
// A regression test that passes against the code it claims to catch a bug
// in is testing nothing. This makes that a check rather than a claim.
//
// The original src/ is written out of git into .against-original/ inside
// the project, so that its bare imports ("vue", "pdf-lib") resolve to this
// node_modules, and the suite is pointed at it through the "@" alias
// (PDF_SPLICE_SRC in vitest.config.js). Only src/ is swapped: the tests and
// their helpers are this commit's.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, ".against-original");
const git = (...args) => execFileSync("git", args, { cwd: ROOT, maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });

const [REF = process.env.ORIGINAL_REF, PATTERN = "regression:"] = process.argv.slice(2);
if (!REF) {
  console.log("usage: npm run test:original -- <commit> [title pattern]");
  process.exit(1);
}
try {
  git("rev-parse", "--verify", "--quiet", `${REF}^{commit}`);
} catch {
  console.log(`FAIL ${REF} is not a commit here`);
  process.exit(1);
}

function extractOriginal() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = git("ls-tree", "-r", "--name-only", REF, "src").toString().split("\n").filter(Boolean);
  for (const file of files) {
    const dest = path.join(OUT, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, git("show", `${REF}:${file}`));
  }
  return files.length;
}

// Runs vitest on the regression tests only and returns { fullName: status }.
function run(src) {
  const report = path.join(OUT, `report-${src ? "original" : "current"}.json`);
  const env = { ...process.env };
  if (src) env.PDF_SPLICE_SRC = src;
  else delete env.PDF_SPLICE_SRC;
  const vitest = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");
  spawnSync(process.execPath, [vitest, "run", "-t", PATTERN, "--reporter=json", `--outputFile=${report}`], {
    cwd: ROOT,
    env,
    stdio: "ignore",
  });
  const json = JSON.parse(fs.readFileSync(report, "utf8"));
  const statuses = {};
  for (const file of json.testResults) {
    for (const t of file.assertionResults) {
      if (t.status === "skipped" || t.status === "pending") continue;
      statuses[`${path.relative(ROOT, file.name)} > ${t.fullName}`] = t.status;
    }
  }
  return statuses;
}

const count = extractOriginal();
const sha = git("rev-parse", "--short", REF).toString().trim();
console.log(`original: ${REF} (${sha}), ${count} files under src/`);

let failures = 0;
try {
  const current = run(null);
  const original = run(path.join(OUT, "src"));
  const names = Object.keys(current).sort();
  if (names.length === 0) {
    console.log("FAIL no regression tests found");
    failures++;
  }
  for (const name of names) {
    const now = current[name];
    const then = original[name] ?? "did not run";
    const ok = now === "passed" && then === "failed";
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}\n       current: ${now}, original: ${then}`);
  }
  console.log(`\n${names.length - failures}/${names.length} regression tests pass now and fail on ${REF}`);
} finally {
  fs.rmSync(OUT, { recursive: true, force: true });
}
process.exitCode = failures ? 1 : 0;
