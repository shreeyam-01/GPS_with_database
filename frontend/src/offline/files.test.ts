import { expect, test } from "bun:test";
import { manifestFiles, savedDownload } from "./files";

test("download manifests reject ambiguous paths and malformed sizes or checksums", () => {
  const shell = { path: "/index.html", hash: "a".repeat(64), bytes: 127 };
  expect(manifestFiles([shell])).toEqual([shell]);
  for (const invalid of [
    null,
    [],
    [null],
    [shell, shell],
    [{ ...shell, path: "index.html" }],
    [{ ...shell, bytes: "127" }],
    [{ ...shell, bytes: 0.5 }],
    [{ ...shell, hash: "x".repeat(64) }],
  ]) {
    expect(() => manifestFiles(invalid)).toThrow();
  }
});

test("a broken pointer cannot claim a missing catalogue, empty cache or a different site", () => {
  const read = (value: unknown) =>
    savedDownload(value, "aayo-pages-v1-", "/aayo/app.html", "/aayo/network.json");
  const saved = {
    cache: "aayo-pages-v1-local",
    version: "v1",
    savedAt: 123,
    bytes: 512,
    paths: ["/aayo/app.html", "/aayo/network.json"],
  };
  expect(read(saved)).toEqual(saved);
  for (const change of [
    { cache: "aayo-offline-v1-local" },
    { paths: [] },
    { paths: ["/aayo/app.html"] },
    { bytes: -1 },
    { savedAt: null },
    { version: "" },
  ]) {
    expect(read({ ...saved, ...change })).toBeUndefined();
  }
});
