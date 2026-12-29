import type { Network } from "@aayo/transit";
import { asset, base, preview } from "../site";
import { type Download, manifestFiles, type OfflineFile, savedDownload } from "./files";

const record = preview ? "aayo-pages-v1" : "aayo-offline-v1";
const prefix = `${record}-`;
const manifest = asset("/offline.json");
const worker = asset("/offline-worker.js");
const catalogue = preview ? asset("/network.json") : "/api/network";
const entry = asset(preview ? "/app.html" : "/index.html");

async function previousDownload() {
  const result = await caches.match(manifest, { cacheName: record });
  return savedDownload(await result?.json().catch(() => undefined), prefix, entry, catalogue);
}

export function supported() {
  try {
    return !!(
      import.meta.env.PROD &&
      isSecureContext &&
      navigator.serviceWorker &&
      navigator.locks &&
      window.caches &&
      crypto.subtle
    );
  } catch {
    return false;
  }
}

function ownWorker(registration?: ServiceWorkerRegistration) {
  return registration?.active?.scriptURL === new URL(worker, location.origin).href;
}

export async function inspect() {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const free =
    estimate?.quota && estimate.usage !== undefined
      ? Math.max(0, estimate.quota - estimate.usage)
      : undefined;
  const saved = await previousDownload();
  const names = await caches.keys();
  const present = names.some((name) => name === record || name.startsWith(prefix));
  if (
    saved &&
    names.includes(saved.cache) &&
    ownWorker(await navigator.serviceWorker.getRegistration(base))
  ) {
    const entries = await (await caches.open(saved.cache)).keys();
    const keys = new Set(entries.map((entry) => new URL(entry.url).pathname));
    if (saved.paths.every((path) => keys.has(path))) return { free, present, saved };
  }
  return { free, present };
}

async function read(path: string, signal: AbortSignal) {
  const request = {
    mode: "same-origin",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    redirect: "error",
    headers: { "X-Aayo-Download": "1" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
  } satisfies RequestInit;
  let response = await fetch(path, request);
  // A single unavailable tile would otherwise discard the entire download.
  // Retry only that GET, within its original deadline and with the same privacy settings.
  if (
    [502, 503, 504].includes(response.status) &&
    !response.headers.has("Retry-After") &&
    !response.headers.has("X-Aayo-Offline")
  ) {
    await response.body?.cancel();
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
    request.signal.throwIfAborted();
    response = await fetch(path, request);
  }
  if (response.status !== 200 || response.headers.has("X-Aayo-Offline"))
    throw new Error("Download failed");
  return response;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

export function currentBuild(paths: string[]) {
  return Array.from(
    document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'),
  ).every((script) => paths.includes(new URL(script.src).pathname));
}

export async function plan(network: Network, signal: AbortSignal) {
  const response = await read(manifest, signal);
  const files = manifestFiles(await response.json());
  const paths = files.map((file) => file.path);
  const asset = /^\/assets\/[\w-]+\.(css|js|woff2|json)$/;
  if (
    !paths.includes(entry) ||
    !currentBuild(paths) ||
    !paths.every(
      (path) =>
        path === entry ||
        path === `${base}aayo.svg` ||
        (path.startsWith(base) && asset.test(path.slice(base.length - 1))),
    )
  )
    throw new Error("Build changed");
  // Pin the download to exactly the public catalogue already shown to this
  // rider. A restart with different routes during a download must fail closed.
  const { routes, stops, demo, source, version, simulation, pairingOnly } = network;
  const body = new TextEncoder().encode(
    JSON.stringify({ routes, stops, demo, source, version, simulation, pairingOnly }),
  );
  files.push({ path: catalogue, bytes: body.length, hash: await sha256(body) });
  return { files, bytes: files.reduce((total, file) => total + file.bytes, 0), version };
}

async function copy(cache: Cache, file: OfflineFile, signal: AbortSignal) {
  const response = await read(file.path, signal);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== file.bytes || (await sha256(bytes)) !== file.hash)
    throw new Error("Content changed");
  // Fetch decoded the body. Do not retain compression headers, cookies,
  // redirects or any request metadata. Preserve the shell's security policy.
  const headers = new Headers();
  for (const key of [
    "Content-Type",
    "Content-Security-Policy",
    "Permissions-Policy",
    "Referrer-Policy",
    "X-Content-Type-Options",
  ]) {
    const value = response.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (file.path === catalogue) headers.set("X-Aayo-Offline", "1");
  await cache.put(file.path, new Response(bytes, { headers }));
}

async function discardExcept(keep?: string) {
  for (const name of await caches.keys())
    if (name.startsWith(prefix) && name !== keep) await caches.delete(name);
}

async function activate(signal: AbortSignal) {
  const registration = await navigator.serviceWorker.register(worker, { updateViaCache: "none" });
  const waiting = registration.active ?? registration.installing ?? registration.waiting;
  if (!waiting || waiting.scriptURL !== new URL(worker, location.origin).href)
    throw new Error("Worker unavailable");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (!deadline.aborted && waiting.state !== "activated" && waiting.state !== "redundant")
        return;
      waiting.removeEventListener("statechange", check);
      deadline.removeEventListener("abort", check);
      if (!deadline.aborted && waiting.state === "activated") resolve();
      else reject(new Error("Worker did not activate"));
    };
    waiting.addEventListener("statechange", check);
    deadline.addEventListener("abort", check);
    check();
  });
}

async function unregister() {
  const registration = await navigator.serviceWorker.getRegistration(base);
  if (registration && ownWorker(registration)) await registration.unregister();
}

export function download(
  network: Network,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  return navigator.locks.request(record, { signal }, async () => {
    const { files, bytes, version } = await plan(network, signal);
    const previous = await previousDownload();
    await discardExcept(previous?.cache);
    const name = prefix + crypto.randomUUID();
    const cache = await caches.open(name);
    try {
      let completed = 0;
      const pending = [...files];
      const stop = new AbortController();
      const combined = AbortSignal.any([signal, stop.signal]);
      async function next() {
        for (let file = pending.shift(); file; file = pending.shift()) {
          combined.throwIfAborted();
          await copy(cache, file, combined);
          completed += file.bytes;
          progress(Math.floor((completed / bytes) * 100));
        }
      }
      const readers = Array.from({ length: 4 }, next);
      try {
        await Promise.all(readers);
      } catch (error) {
        stop.abort();
        // Cache.put isn't abortable. Finish in-flight writes and progress
        // callbacks before deleting the staging cache or allowing a retry.
        await Promise.allSettled(readers);
        throw error;
      }
      signal.throwIfAborted();
      await activate(signal);
      const saved: Download = {
        cache: name,
        version,
        savedAt: Date.now(),
        bytes,
        paths: files.map((file) => file.path),
      };
      const pointer = await caches.open(record);
      signal.throwIfAborted();
      // One atomic Cache.put publishes the complete set. Before this point
      // the worker can only see the previous download, even across tabs.
      await pointer.put(manifest, Response.json(saved));
    } catch (error) {
      await caches.delete(name);
      if (!previous) await unregister().catch(() => {});
      throw error;
    }
    await discardExcept(name).catch(() => {});
  });
}

export function remove() {
  return navigator.locks.request(record, async () => {
    await caches.delete(record);
    await discardExcept();
    await unregister();
  });
}
