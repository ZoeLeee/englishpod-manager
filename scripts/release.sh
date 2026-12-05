#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(git -C "$script_dir/.." rev-parse --show-toplevel)"
cd "$repo_root"

version="${1:-}"
if [[ "$version" == v* ]]; then
  version="${version#v}"
fi

if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]]; then
  echo "Usage: bash scripts/release.sh <version> (for example: 0.2.0)" >&2
  exit 1
fi

tag="v$version"
branch="$(git branch --show-current)"
if [[ -z "$branch" ]]; then
  echo "Cannot release from a detached HEAD." >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "The working tree is not clean. Commit or stash changes before releasing." >&2
  exit 1
fi

git remote get-url origin >/dev/null

if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
  echo "Tag '$tag' already exists locally." >&2
  exit 1
fi

if ! remote_tag="$(git ls-remote --tags --refs origin "refs/tags/$tag")"; then
  echo "Could not check whether tag '$tag' exists on origin." >&2
  exit 1
fi
if [[ -n "$remote_tag" ]]; then
  echo "Tag '$tag' already exists on origin." >&2
  exit 1
fi

read -r -p "Update versions, commit, and push branch '$branch' and tag '$tag'? [y/N] " confirmation
confirmation="${confirmation%$'\r'}"
case "$confirmation" in
  y|Y|yes|YES) ;;
  *)
    echo "Release cancelled."
    exit 0
    ;;
esac

node - "$version" <<'NODE'
const fs = require("node:fs");

const version = process.argv[2];
const packagePath = "package.json";
const tauriPath = "src-tauri/tauri.conf.json";
const cargoPath = "src-tauri/Cargo.toml";
const lockPath = "src-tauri/Cargo.lock";

const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
const tauriConfig = JSON.parse(fs.readFileSync(tauriPath, "utf8"));
packageJson.version = version;
tauriConfig.version = version;

let cargoToml = fs.readFileSync(cargoPath, "utf8");
const cargoVersionPattern = /^version = "[^"]+"$/gm;
if ([...cargoToml.matchAll(cargoVersionPattern)].length !== 1) {
  throw new Error(`Expected one package version in ${cargoPath}`);
}
cargoToml = cargoToml.replace(cargoVersionPattern, `version = "${version}"`);

let cargoLock = fs.readFileSync(lockPath, "utf8");
const lockVersionPattern =
  /(\[\[package\]\]\r?\nname = "englishpod-desktop"\r?\nversion = ")[^"]+(")/g;
if ([...cargoLock.matchAll(lockVersionPattern)].length !== 1) {
  throw new Error(`Expected one englishpod-desktop package in ${lockPath}`);
}
cargoLock = cargoLock.replace(lockVersionPattern, `$1${version}$2`);

fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
fs.writeFileSync(tauriPath, `${JSON.stringify(tauriConfig, null, 2)}\n`);
fs.writeFileSync(cargoPath, cargoToml);
fs.writeFileSync(lockPath, cargoLock);
NODE

git add -- package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore: release $tag"
git push origin "HEAD:refs/heads/$branch"
git tag -a "$tag" -m "Release $tag"
git push origin "refs/tags/$tag"

echo "Released $tag. GitHub Actions will build and publish the installers."
