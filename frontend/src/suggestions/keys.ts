import { createStore, get, update } from "idb-keyval";
import { newKeys } from "./notes";

const store = createStore("aayo-inboxes", "keys");
type Keys = Awaited<ReturnType<typeof newKeys>>;
export async function readingKey(boxId: string) {
  return (await get<Keys>(boxId, store))?.privateKey;
}

/** Commit the non-exportable browser key before opening delivery. Reuse it
 * across concurrent tabs and retries after an uncertain response. */
export async function enrol(boxId: string) {
  const keys = await newKeys();
  await update<Keys>(boxId, (existing) => existing ?? keys, store);
  const saved = await get<Keys>(boxId, store);
  if (saved?.privateKey?.type !== "private" || saved.privateKey.extractable)
    throw new Error("This browser cannot store the key.");
  return saved.publicKey;
}
