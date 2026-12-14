import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const increment = process.argv[2];

if (!["major", "minor", "patch"].includes(increment)) {
  throw new Error("Usage: node scripts/release-version.mjs <major|minor|patch>");
}

const { version } = JSON.parse(
  readFileSync(resolve(repoRoot, "package.json"), "utf8"),
);
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!match) {
  throw new Error(`Cannot increment non-numeric semantic version: ${version}`);
}

let [major, minor, patch] = match.slice(1).map(Number);
if (increment === "major") {
  major += 1;
  minor = 0;
  patch = 0;
} else if (increment === "minor") {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

const nextVersion = `${major}.${minor}.${patch}`;
console.log(`Starting release for v${nextVersion}`);
const result = spawnSync("bash", ["scripts/release.sh", nextVersion], {
  cwd: repoRoot,
  stdio: "inherit",
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
