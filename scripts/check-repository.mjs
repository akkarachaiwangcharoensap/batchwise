import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gitFiles = (args) =>
  execFileSync("git", ["ls-files", "-z", ...args], { cwd: root })
    .toString()
    .split("\0")
    .filter(Boolean);
const tracked = gitFiles([]);
const candidates = new Set([
  ...tracked,
  ...gitFiles(["--others", "--exclude-standard"]),
]);
const failures = [];
const privateFile =
  /(?:^|\/)(?:\.env(?:\..*)?|[^/]*\.db(?:[.-][^/]*)?|[^/]*\.log|\.DS_Store)$/i;
const generatedDir =
  /^(?:node_modules|\.next[^/]*|\.venv|test-results|playwright-report|data\/(?:raw|state))(?:\/|$)/;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/,
];

for (const name of tracked) {
  if (
    (privateFile.test(name) && !/\.example$/.test(name)) ||
    generatedDir.test(name) ||
    /(?:^|\/)flyer-personal-data[^/]*\.json$/i.test(name) ||
    /\.lock$/.test(name)
  )
    failures.push(`${name}: runtime or private file is tracked`);
}

let markdownCount = 0;
for (const name of candidates) {
  const file = path.join(root, name);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
  if (fs.statSync(file).size > 10 * 1024 * 1024) {
    failures.push(
      `${name}: source file exceeds 10 MiB; review before publishing`,
    );
    continue;
  }
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0)) continue;
  const content = bytes.toString("utf8");
  if (secretPatterns.some((pattern) => pattern.test(content)))
    failures.push(`${name}: possible credential pattern; review privately`);
  if (!name.endsWith(".md")) continue;
  markdownCount++;
  // Ignore fenced code examples; validate local paths, not remote URLs/anchors.
  const prose = content.replace(
    /^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$/gm,
    "",
  );
  for (const match of prose.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    const target = match[1]
      .trim()
      .replace(/^<|>$/g, "")
      .split(/\s+["']/)[0];
    if (/^(?:[a-z][a-z\d+.-]*:|#|\/)/i.test(target)) continue;
    const relative = target.split(/[?#]/)[0];
    if (!relative) continue;
    let destination;
    try {
      destination = decodeURIComponent(relative);
    } catch {
      failures.push(`${name}: malformed local link`);
      continue;
    }
    if (!fs.existsSync(path.resolve(path.dirname(file), destination)))
      failures.push(`${name}: missing local link destination ${destination}`);
  }
}

if (failures.length) {
  process.stderr.write(`${failures.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Repository checks passed: ${tracked.length} tracked paths, ${markdownCount} Markdown files.\n`,
  );
}
