import { expect, test } from "bun:test";
import { type Account, MAX_SAVED, type Preferences } from "@aayo/transit";
import { applyEdit, capacityMessage, exceedsCapacity, savePreferences } from "./preferences";

const before: Preferences = {
  saved: ["line:B1", "line:B2"],
  recent: ["one", "two"],
  mode: "all",
  language: "en",
  homeStop: null,
};
const user: Account = {
  username: "rider",
  role: "user",
  preferenceRevision: "original",
  preferences: before,
};
const current: Account = {
  ...user,
  preferenceRevision: "fresh",
  preferences: {
    ...before,
    language: "ne",
    saved: ["line:B1", "line:B3"],
    recent: ["three", "one", "two"],
  },
};

test("a stale save rebases additions, removals and a visit without reviving deleted bookmarks", async () => {
  const changes: Partial<Preferences> = {
    saved: ["line:B2", "line:B4"],
    recent: ["two", "one"],
    mode: "bus",
  };
  const revisions: string[] = [];
  const saved = await savePreferences(user, { before, changes }, async (preferences, revision) => {
    revisions.push(revision);
    if (revision === "original") return { current };
    return { preferences, preferenceRevision: "saved" };
  });
  expect(revisions).toEqual(["original", "fresh"]);
  expect(saved).toEqual({
    preferenceRevision: "saved",
    preferences: {
      ...current.preferences,
      saved: ["line:B3", "line:B4"],
      recent: ["two", "three", "one"],
      mode: "bus",
    },
  });
});

test("clearing only removes items present in the original view", () => {
  const next = applyEdit(current.preferences, { before, changes: { saved: [], recent: [] } });
  expect(next.saved).toEqual(["line:B3"]);
  expect(next.recent).toEqual(["three"]);
});

test("a queued edit does not replay a failed optimistic addition", () => {
  const optimistic = applyEdit(before, { before, changes: { saved: [...before.saved, "failed"] } });
  const next = applyEdit(before, {
    before: optimistic,
    changes: { saved: [...optimistic.saved, "ok"] },
  });
  expect(next.saved).toEqual([...before.saved, "ok"]);
});

test("conflicting scalar edits and repeated conflicts stop and ask for review", async () => {
  const edit = { before, changes: { homeStop: "one" } };
  let attempts = 0;
  const save = (latest: Account) =>
    savePreferences(user, edit, async () => {
      attempts++;
      return { current: latest };
    });
  await expect(save({ ...current, preferences: { ...before, homeStop: "two" } })).rejects.toThrow(
    "Review",
  );
  expect(attempts).toBe(1);
  attempts = 0;
  await expect(save(current)).rejects.toThrow("Review");
  expect(attempts).toBe(2);
});

test("guest capacity permits removals; concurrent additions cannot push a retry past the limit", async () => {
  const saved = Array.from({ length: MAX_SAVED }, (_, i) => `stop:${i}`);
  const over = [...saved, "extra"];
  expect(exceedsCapacity([], saved)).toBe(false);
  expect(exceedsCapacity(saved, over)).toBe(true);
  expect(exceedsCapacity([...over, "old"], over)).toBe(false);
  const edit = { before, changes: { saved: [...before.saved, "new"] } };
  let attempts = 0;
  await expect(
    savePreferences(user, edit, async () => {
      attempts++;
      return { current: { ...current, preferences: { ...before, saved } } };
    }),
  ).rejects.toThrow(capacityMessage);
  expect(attempts).toBe(1);
});
