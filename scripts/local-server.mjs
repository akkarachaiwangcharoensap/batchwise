// The local refresh capability is only asserted by a launcher that binds Next to loopback.
import { spawn } from "node:child_process";
const mode = process.argv[2] === "start" ? "start" : "dev";
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    mode,
    "--hostname",
    "127.0.0.1",
    ...process.argv.slice(3),
  ],
  {
    stdio: "inherit",
    env: { ...process.env, PIPELINE_LOCAL_BOUND: "1" },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
