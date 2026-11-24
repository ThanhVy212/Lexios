#!/usr/bin/env node
/**
 * Repository hygiene checks that do not require network access.
 *
 * Run with `npm run security:check`. Pass `--full` to also run the production
 * dependency audit.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { extname } from "node:path";

const full = process.argv.includes("--full");
const failures = [];
const warnings = [];

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

function runNpm(args) {
  if (process.platform === "win32") {
    const command = ["npm", ...args].join(" ");
    return execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", command], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  return run("npm", args);
}

function trackedFiles() {
  return run("git", ["ls-files", "-z"])
    .split("\0")
    .filter(Boolean);
}

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

let files = [];
try {
  files = trackedFiles();
} catch {
  fail("Unable to list tracked files. Is Git installed and is this a repository?");
}

const secretFilePatterns = [
  { re: /(^|\/)\.env($|\.)/, label: "environment file" },
  { re: /\.(pem|key|p12|pfx)$/i, label: "private key or certificate" },
  { re: /(^|\/)\.idea\//, label: "IDE metadata directory" },
];

for (const file of files) {
  if (file === ".env.example") continue;
  for (const { re, label } of secretFilePatterns) {
    if (re.test(file)) {
      fail(`Tracked ${label}: ${file}`);
    }
  }
}

const gitignore = files.includes(".gitignore")
  ? readFileSync(".gitignore", "utf8")
  : "";
if (gitignore) {
  if (!/^\s*\.env\*/m.test(gitignore)) {
    fail(".gitignore does not ignore .env* files.");
  }
  if (!/^\s*\/?\.idea\/?\s*$/m.test(gitignore)) {
    warn(".gitignore does not ignore IDE metadata (.idea/).");
  }
} else if (files.length > 0) {
  warn("No .gitignore found.");
}

const secretPatterns = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: "private key" },
  { re: /mongodb(?:\+srv)?:\/\/[^\s/:@]+:[^\s/@]+@/, label: "database URL with credentials" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, label: "AWS access key" },
  { re: /\bsk_(?:live|test)_[0-9A-Za-z]{16,}\b/, label: "payment provider secret key" },
  { re: /\bgh[pousr]_[0-9A-Za-z]{36,}\b/, label: "GitHub token" },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, label: "Slack token" },
];

const scannable = files.filter((file) => {
  if (file.startsWith("node_modules/")) return false;
  if (file === "package-lock.json") return false;
  if (/\.(png|jpe?g|gif|webp|avif|ico|svg|pdf|woff2?|ttf|otf|mp3|wav|mp4)$/i.test(file)) {
    return false;
  }
  return [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yml", ".yaml", ".md"].includes(
    extname(file)
  );
});

for (const file of scannable) {
  let content;
  try {
    content = readFileSync(file, "utf8");
  } catch {
    continue;
  }

  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const { re, label } of secretPatterns) {
      if (re.test(line)) {
        fail(`Possible ${label} in ${file}:${index + 1} (value redacted)`);
      }
    }
  }
}

if (full) {
  let auditJson = "";
  try {
    auditJson = runNpm(["audit", "--omit=dev", "--json"]);
  } catch (error) {
    auditJson = `${error.stdout ?? ""}`.trim();
    if (!auditJson) {
      const stderr = `${error.stderr ?? ""}`.trim();
      if (stderr) console.error(stderr);
      fail("Production dependency audit could not be completed.");
    }
  }

  if (auditJson) {
    try {
      const report = JSON.parse(auditJson);
      const counts = report.metadata?.vulnerabilities ?? {};
      const blocking = (counts.high ?? 0) + (counts.critical ?? 0);

      if (blocking > 0) {
        const names = Object.entries(report.vulnerabilities ?? {})
          .filter(([, item]) => item.severity === "high" || item.severity === "critical")
          .map(([name, item]) => `${name} (${item.severity})`);
        fail(
          `Production dependency audit found ${blocking} high/critical issue(s): ${
            names.join(", ") || "unknown packages"
          }`
        );
      } else {
        const moderate = counts.moderate ?? 0;
        console.log(
          `PASS  production dependency audit (no high or critical findings${
            moderate ? `, ${moderate} moderate` : ""
          })`
        );
      }
    } catch {
      fail("Production dependency audit returned unreadable JSON.");
    }
  }
}

for (const message of warnings) {
  console.warn(`WARN  ${message}`);
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`FAIL  ${message}`);
  }
  console.error(`\nSecurity checks failed with ${failures.length} issue(s).`);
  process.exit(1);
}

console.log(`PASS  repository security checks (${files.length} tracked files scanned)`);
