import {
  NOTE_LIMIT,
  type SuggestionBox,
  type SuggestionKey,
  type SuggestionNote,
} from "@aayo/transit";
import { CompactEncrypt, compactDecrypt, exportJWK, generateKeyPair, importJWK } from "jose";

const alg = "RSA-OAEP-256";
const enc = "A256GCM";
export async function newKeys() {
  const pair = await generateKeyPair(alg, { modulusLength: 3072, extractable: false });
  const { n, e, kty } = await exportJWK(pair.publicKey);
  if (kty !== "RSA" || !n || e !== "AQAB" || pair.privateKey.extractable)
    throw new Error("Could not create a private inbox.");
  const publicKey: SuggestionKey = { kty: "RSA", n, e };
  return { publicKey, privateKey: pair.privateKey };
}

export function validNote(value: string) {
  // Allow line breaks and Devanagari joiners. Do not render directional controls.
  return (
    value.length <= NOTE_LIMIT &&
    /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(value) &&
    /^(?:[^\p{Cc}\p{Cf}\p{Cs}]|[\n\u200C\u200D])+$/u.test(value)
  );
}

export async function seal(box: SuggestionBox, text: string) {
  if (!validNote(text)) throw new Error("Invalid suggestion.");
  const key = await importJWK(box.publicKey, alg);
  // Use a fixed-size field so message length isn't visible in storage.
  const field = new Uint8Array(NOTE_LIMIT * 3).fill(32);
  field.set(new TextEncoder().encode(text.trim()));
  const envelope = await new CompactEncrypt(field)
    .setProtectedHeader({
      alg,
      enc,
      kid: box.id,
      jti: crypto.randomUUID(),
      vid: box.vehicle.id,
      rid: box.vehicle.routeId,
    })
    .encrypt(key);
  return { vehicle: box.vehicle, envelope };
}

export async function unseal(note: SuggestionNote, key: CryptoKey) {
  const { plaintext, protectedHeader: h } = await compactDecrypt(note.envelope, key, {
    keyManagementAlgorithms: [alg],
    contentEncryptionAlgorithms: [enc],
  });
  const text = new TextDecoder("utf-8", { fatal: true }).decode(plaintext).trim();
  if (
    h.kid !== note.boxId ||
    h.jti !== note.id ||
    h.vid !== note.vehicleId ||
    h.rid !== note.routeId ||
    !validNote(text)
  )
    throw new Error("Unreadable suggestion.");
  return text;
}
