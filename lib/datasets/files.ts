import fs from "node:fs";
import path from "node:path";
import { dbPath, datasetPath } from "../db";

import type { DataFile } from "../types";
export function dataFiles(): { backups: DataFile[]; downloads: DataFile[] } {
  const state = path.resolve(process.env.PIPELINE_STATE_DIR || "data/state");
  const raw = path.resolve(process.env.PIPELINE_RAW_DIR || "data/raw");
  const list = (directory: string, pattern: RegExp) => {
    try {
      return fs
        .readdirSync(directory)
        .filter((name) => pattern.test(name))
        .map((name) => ({
          id: `file:${name}`,
          name,
          file: path.join(directory, name),
        }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  };
  const read = (entries: { id: string; name: string; file: string }[]) =>
    entries
      .flatMap(({ id, name, file }) => {
        try {
          const stat = fs.lstatSync(file);
          return stat.isFile() && !stat.isSymbolicLink()
            ? [
                {
                  id,
                  name,
                  bytes: stat.size,
                  modified_at: stat.mtime.toISOString(),
                },
              ]
            : [];
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
          throw error;
        }
      })
      .sort((a, b) => b.modified_at.localeCompare(a.modified_at));
  return {
    backups: read([
      ...list(
        path.join(state, "cleanup-backups"),
        /^(?:(?:flyers|comparisons|monthly-averages)-)?[a-f0-9-]{36}\.db$/,
      ),
      {
        id: "previous:flyers",
        name: "Flyer rollback snapshot",
        file: `${dbPath()}.previous`,
      },
      {
        id: "previous:statscan",
        name: "Monthly-average rollback snapshot",
        file: `${datasetPath("statscan")}.previous`,
      },
      {
        id: "previous:matcher",
        name: "Comparison rollback snapshot",
        file: `${datasetPath("benchmark")}.previous`,
      },
    ]),
    downloads: read(
      list(raw, /^(?:[a-f0-9]{64}\.zip|[A-Za-z0-9_.-]+\.download)$/),
    ),
  };
}
