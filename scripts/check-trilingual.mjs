#!/usr/bin/env node
/**
 * Verifies that every post existing in posts/en/ also exists in posts/el/ and
 * posts/ru/, and that all three copies carry the same `updated:` date.
 *
 * Usage: node scripts/check-trilingual.mjs [--staged]
 *   --staged  only check files touched in the current staged diff
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const staged = args.includes("--staged");

const ROOT = path.resolve(import.meta.dirname, "..");
const LANGS = ["en", "el", "ru"];
const EN_DIR = path.join(ROOT, "posts", "en");

function updatedDate(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath, "utf8");
  const m = content.match(/^updated:\s*"?([^"\n]+)"?/m);
  return m ? m[1].trim() : null;
}

// Determine which EN post slugs to check
let slugs;
if (staged) {
  const changed = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  slugs = changed
    .filter((f) => /^posts\/[a-z]{2}\//.test(f))
    .map((f) => path.basename(f))
    .filter((v, i, a) => a.indexOf(v) === i); // unique slugs
} else {
  slugs = fs.readdirSync(EN_DIR).filter((f) => f.endsWith(".md"));
}

const problems = [];

for (const slug of slugs) {
  const dates = {};
  const missing = [];

  for (const lang of LANGS) {
    const p = path.join(ROOT, "posts", lang, slug);
    if (!fs.existsSync(p)) {
      missing.push(lang);
    } else {
      dates[lang] = updatedDate(p);
    }
  }

  if (missing.length) {
    problems.push(`${slug}: missing in ${missing.join(", ")}`);
    continue;
  }

  const uniqueDates = [...new Set(Object.values(dates))];
  if (uniqueDates.length > 1) {
    const detail = LANGS.map((l) => `${l}=${dates[l]}`).join(", ");
    problems.push(`${slug}: updated date mismatch — ${detail}`);
  }
}

if (problems.length) {
  console.error("check-trilingual: consistency problems found");
  for (const p of problems) console.error("  " + p);
  console.error(
    "Ensure EN, EL and RU versions of every changed post share the same `updated:` date."
  );
  process.exit(1);
}

console.log(`check-trilingual: ${slugs.length} post(s) OK (EN/EL/RU consistent)`);
