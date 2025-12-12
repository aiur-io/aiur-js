import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function sh(cmd, opts = {}) {
  execSync(cmd, {
    stdio: "inherit",
    ...opts,
  });
}

function shOut(cmd, opts = {}) {
  return execSync(cmd, {
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
    ...opts,
  }).trim();
}

const root = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiur-smoke-"));
const packsDir = path.join(tmp, "packs");
fs.mkdirSync(packsDir, { recursive: true });

const pkgs = ["core", "react", "next", "aiur-io"];

// Pack tarballs into tmp/packs
for (const p of pkgs) {
  const pkgDir = path.join(root, "packages", p);
  // pnpm pack prints the tarball filename
  const tgzName = shOut("pnpm pack --pack-destination " + packsDir, {
    cwd: pkgDir,
  });
  if (!tgzName.endsWith(".tgz")) {
    throw new Error("Unexpected pnpm pack output: " + tgzName);
  }
}

// Find tarballs (order matters: deps first)
// Match in order of specificity to avoid prefix collisions
let availableFiles = fs.readdirSync(packsDir).filter((f) => f.endsWith(".tgz"));

const findTgz = (namePrefix) => {
  const matches = availableFiles.filter((f) => f.startsWith(namePrefix));
  if (!matches.length) throw new Error("Missing tarball for " + namePrefix);
  const match = matches[0];
  // Remove matched file to avoid re-matching with less specific prefixes
  availableFiles = availableFiles.filter((f) => f !== match);
  return path.join(packsDir, match);
};

// Match most specific prefixes first
const coreTgz = findTgz("aiur-io-core-");
const reactTgz = findTgz("aiur-io-react-");
const nextTgz = findTgz("aiur-io-next-");
const metaTgz = findTgz("aiur-io-");

// Create temp consumer project
const appDir = path.join(tmp, "app");
fs.mkdirSync(appDir, { recursive: true });

// Pin dependencies explicitly to local tarballs so pnpm never hits the registry.
fs.writeFileSync(
  path.join(appDir, "package.json"),
  JSON.stringify(
    {
      name: "aiur-smoke-app",
      private: true,
      type: "module",
      dependencies: {
        "@aiur-io/core": `file:${coreTgz}`,
        "@aiur-io/react": `file:${reactTgz}`,
        "@aiur-io/next": `file:${nextTgz}`,
        "aiur-io": `file:${metaTgz}`,
      },
      pnpm: {
        overrides: {
          "@aiur-io/core": `file:${coreTgz}`,
          "@aiur-io/react": `file:${reactTgz}`,
          "@aiur-io/next": `file:${nextTgz}`,
          "aiur-io": `file:${metaTgz}`,
        },
      },
    },
    null,
    2
  )
);

sh("pnpm install", { cwd: appDir });

// Smoke import: ensure entrypoints load in Node
const smokeFile = path.join(appDir, "smoke.mjs");
fs.writeFileSync(
  smokeFile,
  [
    'const m = await import("aiur-io");',
    'if (!m || typeof m.init !== "function" || typeof m.track !== "function") {',
    '  throw new Error("aiur-io exports missing expected functions");',
    "}",
    'console.log("smoke ok:", Object.keys(m).sort().join(","));',
    "",
  ].join("\n")
);

sh(`node ${JSON.stringify(smokeFile)}`, { cwd: appDir });

console.log("Smoke pack test passed:", tmp);
