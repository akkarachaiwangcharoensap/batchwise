import { getItem } from "./query";
import { RequestError } from "./datasets/security";

export type ItemActionContext = { params: Promise<{ id: string }> };
export async function actionItem(context: ItemActionContext) {
  const id = Number((await context.params).id);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new RequestError(400, "Invalid item.");
  const item = getItem(id);
  if (!item) throw new RequestError(404, "This offer is no longer available.");
  return item;
}

export async function actionBody(
  req: Request,
  keys: string[],
  optional: string[] = [],
) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    throw new RequestError(400, "Use a JSON item action.");
  const reader = req.body?.getReader();
  if (!reader) throw new RequestError(400, "Missing item action.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      throw new RequestError(400, "Item action is too large.");
    }
    chunks.push(value);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError(400, "Invalid item action.");
  }
  if (
    !body ||
    Array.isArray(body) ||
    typeof body !== "object" ||
    Object.keys(body).some(
      (key) => !keys.includes(key) && !optional.includes(key),
    ) ||
    keys.some((key) => !Object.hasOwn(body, key)) ||
    typeof body.key !== "string" ||
    body.key.length > 4096
  )
    throw new RequestError(400, "Invalid item action.");
  return body;
}
