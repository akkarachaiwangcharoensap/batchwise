import { spawn } from "node:child_process";
import nextEnv from "@next/env";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
nextEnv.loadEnvConfig(root);
const python =
  process.env.PIPELINE_PYTHON ||
  path.join(
    root,
    process.platform === "win32"
      ? ".venv/Scripts/python.exe"
      : ".venv/bin/python",
  );
if (!fs.existsSync(python)) {
  process.stderr.write(
    "Create this project's Python virtual environment or configure PIPELINE_PYTHON with its executable path.\n",
  );
  process.exit(1);
}
const child = spawn(
  python,
  ["-m", "grocery_pipeline.enrichment", ...process.argv.slice(2)],
  {
    cwd: root,
    env: { ...process.env, PYTHONUTF8: "1" },
    stdio: "inherit",
    shell: false,
  },
);
child.on("error", (error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
