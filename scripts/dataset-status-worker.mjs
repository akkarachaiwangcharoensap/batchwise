import { parentPort, workerData } from "node:worker_threads";
import fs from "node:fs";
import Database from "better-sqlite3";

const db = new Database(workerData.flyer, { readonly: true });
try {
  db.pragma("busy_timeout = 5000");
  for (const name of ["statscan", "benchmark"]) {
    if (fs.existsSync(workerData[name]))
      db.prepare(`ATTACH DATABASE ? AS ${name}`).run(workerData[name]);
  }
  db.pragma("query_only = ON");
  parentPort.postMessage(
    Object.fromEntries(
      Object.entries(workerData.queries).map(([name, sql]) => [
        name,
        sql ? db.prepare(sql).all() : [],
      ]),
    ),
  );
} finally {
  db.close();
}
