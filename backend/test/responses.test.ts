import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { mountWeb } from "../src/responses";

test("the web service refuses incomplete or inconsistent sets of compiled roads", async () => {
  const parent = `.artifacts/transit/${new Date().toISOString().slice(0, 10)}`;
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "web-"));
  function layer(name: string, data: unknown) {
    const body = JSON.stringify(data);
    const hash = Bun.SHA256.hash(body, "hex").slice(0, 16);
    const path = `/assets/${name}-${hash}.json`;
    writeFileSync(join(root, path), body);
    return path;
  }
  try {
    mkdirSync(join(root, "assets"));
    for (const file of [
      "index.html",
      "aayo.svg",
      "valley-ride.svg",
      "licenses.txt",
      "valley.json",
      "streets.json",
    ])
      writeFileSync(join(root, file), "fixture");
    const local = layer("local", [[1, 2]]);
    const detail = layer("detail", [[3, 4]]);
    layer("valley", { tiles: [{ url: local }] });
    await expect(mountWeb(new Hono(), root)).rejects.toThrow("Missing compiled map layers");
    layer("streets", { tiles: [{ url: detail }] });
    const app = new Hono();
    await mountWeb(app, root);
    expect(await (await app.request(local)).json()).toEqual([[1, 2]]);
    expect(await (await app.request(detail)).json()).toEqual([[3, 4]]);
    unlinkSync(join(root, detail));
    await expect(mountWeb(new Hono(), root)).rejects.toThrow(
      `Missing compiled road tile: ${detail}`,
    );
    writeFileSync(join(root, detail), "[]");
    await expect(mountWeb(new Hono(), root)).rejects.toThrow("Incorrect compiled map content");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
