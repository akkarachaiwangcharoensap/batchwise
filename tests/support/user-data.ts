import { loadSavedUserData } from "../../lib/user-data/client";
import type { UserRecord } from "../../lib/user-data/contract";

/** API fixture for existing display/preference tests; real SQLite tests are separate. */
export async function savedUserFixture(values: Record<string, string> = {}) {
  const rows = new Map<string, UserRecord>(
    Object.entries(values).map(([key, value]) => [
      key,
      { key, value, version: 1 },
    ]),
  );
  globalThis.fetch = async (_input, init) => {
    if (init?.body) {
      for (const change of JSON.parse(String(init.body))
        .changes as UserRecord[])
        rows.set(change.key, {
          ...change,
          version: (rows.get(change.key)?.version ?? 0) + 1,
        });
    }
    return Response.json({ records: [...rows.values()], migrated: true });
  };
  await loadSavedUserData();
}
