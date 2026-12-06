import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const requiredEnvironment = [
  "GITHUB_REPOSITORY",
  "GITHUB_SHA",
  "RELEASE_TAG",
  "GITEE_TOKEN",
];

for (const name of requiredEnvironment) {
  if (!process.env[name]) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
}

const [githubOwner, githubRepo] = process.env.GITHUB_REPOSITORY.split("/");
if (!githubOwner || !githubRepo) {
  throw new Error("GITHUB_REPOSITORY must be in owner/repository format.");
}

const giteeOwner = "zoelee";
const giteeRepo = "english-pod-manager";
const giteeApi = `https://gitee.com/api/v5/repos/${giteeOwner}/${giteeRepo}`;
const releaseTag = process.env.RELEASE_TAG;
const githubHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

if (process.env.GITHUB_TOKEN) {
  githubHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
}

async function getWithRetry(url, description, options = {}) {
  const maxAttempts = 3;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(60_000),
      });
      const body = await response.text();
      return { response, body };
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) {
        break;
      }

      const delayMs = 1_000 * 2 ** (attempt - 1);
      const errorCode = error?.cause?.code ?? error?.name ?? "network error";
      console.warn(
        `${description} failed (${errorCode}); retrying in ${delayMs / 1_000}s (${attempt}/${maxAttempts}).`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  const errorCode = lastError?.cause?.code ?? lastError?.name ?? "network error";
  throw new Error(`${description} failed after ${maxAttempts} attempts (${errorCode}).`, {
    cause: lastError,
  });
}

async function readJson(response, description, body) {
  const responseBody = body ?? await response.text();
  let data;

  try {
    data = responseBody ? JSON.parse(responseBody) : null;
  } catch {
    throw new Error(`${description} returned invalid JSON (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = data?.message ?? data?.error ?? response.statusText;
    throw new Error(`${description} failed (HTTP ${response.status}): ${message}`);
  }

  return data;
}

const {
  response: githubResponse,
  body: githubResponseBody,
} = await getWithRetry(
  `https://api.github.com/repos/${githubOwner}/${githubRepo}/releases/tags/${encodeURIComponent(releaseTag)}`,
  "Fetching GitHub release",
  { headers: githubHeaders },
);
const githubRelease = await readJson(
  githubResponse,
  "Fetching GitHub release",
  githubResponseBody,
);

const giteeToken = process.env.GITEE_TOKEN;
const giteeReleaseUrl = `${giteeApi}/releases/tags/${encodeURIComponent(releaseTag)}?access_token=${encodeURIComponent(giteeToken)}`;
let {
  response: giteeReleaseResponse,
  body: giteeReleaseBody,
} = await getWithRetry(
  giteeReleaseUrl,
  "Looking up Gitee release",
);
let giteeRelease = null;

if (giteeReleaseResponse.status === 404) {
  giteeRelease = null;
} else {
  const releaseByTag = await readJson(
    giteeReleaseResponse,
    "Looking up Gitee release",
    giteeReleaseBody,
  );
  if (releaseByTag !== null) {
    giteeRelease = releaseByTag;
  }
}

if (giteeRelease === null) {
  const form = new URLSearchParams({
    tag_name: releaseTag,
    name: githubRelease.name || releaseTag,
    body: githubRelease.body || "",
    target_commitish: process.env.GITHUB_SHA,
  });
  form.set("access_token", giteeToken);

  giteeReleaseResponse = await fetch(`${giteeApi}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  giteeRelease = await readJson(giteeReleaseResponse, "Creating Gitee release");
  console.log(`Created Gitee release for ${releaseTag}.`);
} else {
  console.log(`Gitee release ${releaseTag} already exists.`);
}

if (!giteeRelease?.id) {
  throw new Error(`Gitee did not return a release ID for ${releaseTag}.`);
}

const assetsUrl = new URL(`${giteeApi}/releases/${giteeRelease.id}/attach_files`);
assetsUrl.searchParams.set("access_token", giteeToken);
assetsUrl.searchParams.set("per_page", "100");
console.log(`Checking Gitee assets for ${releaseTag}.`);
const {
  response: assetsResponse,
  body: assetsResponseBody,
} = await getWithRetry(assetsUrl, "Listing Gitee release assets");
const existingAssets = await readJson(
  assetsResponse,
  "Listing Gitee release assets",
  assetsResponseBody,
);
if (!Array.isArray(existingAssets)) {
  throw new Error("Gitee returned an unexpected release-assets response.");
}

const existingAssetNames = new Set(existingAssets.map((asset) => asset.name));
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const assetsDirectory = path.resolve(scriptDirectory, "..", "release-assets");

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nestedFiles = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.isDirectory() ? listFiles(entryPath) : [entryPath];
    }),
  );
  return nestedFiles.flat();
}

const assetPaths = (await listFiles(assetsDirectory)).sort();
if (assetPaths.length === 0) {
  throw new Error("No installer files were found in release-assets.");
}

for (const assetPath of assetPaths) {
  const assetName = path.basename(assetPath);
  if (existingAssetNames.has(assetName)) {
    console.log(`Skipping existing Gitee asset: ${assetName}`);
    continue;
  }

  const form = new FormData();
  form.set("access_token", giteeToken);
  form.set("file", new Blob([await readFile(assetPath)]), assetName);

  const uploadResponse = await fetch(
    `${giteeApi}/releases/${giteeRelease.id}/attach_files`,
    {
      method: "POST",
      body: form,
    },
  );
  await readJson(uploadResponse, `Uploading Gitee asset ${assetName}`);
  existingAssetNames.add(assetName);
  console.log(`Uploaded Gitee asset: ${assetName}`);
}
