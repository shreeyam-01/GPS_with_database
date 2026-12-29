export type OfflineFile = { path: string; hash: string; bytes: number };
export type Download = {
  cache: string;
  version: string;
  savedAt: number;
  bytes: number;
  paths: string[];
};

function uniquePaths(paths: unknown): paths is string[] {
  return (
    Array.isArray(paths) &&
    paths.length > 0 &&
    paths.every((p: unknown) => typeof p === "string" && p.startsWith("/")) &&
    new Set(paths).size === paths.length
  );
}

export function manifestFiles(value: unknown): OfflineFile[] {
  if (!Array.isArray(value)) throw new Error("Invalid offline manifest");
  const files = value.map((file: Partial<OfflineFile> | null) => {
    if (
      !file ||
      typeof file.path !== "string" ||
      typeof file.hash !== "string" ||
      !/^[0-9a-f]{64}$/.test(file.hash) ||
      typeof file.bytes !== "number" ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes <= 0
    )
      throw new Error("Invalid offline file");
    return { path: file.path, hash: file.hash, bytes: file.bytes };
  });
  if (!uniquePaths(files.map((f) => f.path))) throw new Error("Invalid offline paths");
  return files;
}

/** A damaged pointer must not mark an incomplete download as ready. */
export function savedDownload(
  value: unknown,
  prefix: string,
  entry: string,
  catalogue: string,
): Download | undefined {
  if (!value || typeof value !== "object") return;
  const { cache, version, bytes, savedAt, paths } = value as Partial<Download>;
  if (
    typeof cache === "string" &&
    cache.startsWith(prefix) &&
    typeof version === "string" &&
    version &&
    typeof bytes === "number" &&
    Number.isSafeInteger(bytes) &&
    bytes > 0 &&
    typeof savedAt === "number" &&
    Number.isSafeInteger(savedAt) &&
    savedAt > 0 &&
    uniquePaths(paths) &&
    paths.includes(entry) &&
    paths.includes(catalogue)
  ) {
    return { cache, version, bytes, savedAt, paths };
  }
}
