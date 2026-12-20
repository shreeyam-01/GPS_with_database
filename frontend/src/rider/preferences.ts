import { type Account, MAX_SAVED, type Preferences } from "@aayo/transit";

export type Edit = { before: Preferences; changes: Partial<Preferences> };
export const capacityMessage = `You can save up to ${MAX_SAVED} stops and lines. Remove a bookmark before adding more.`;
const conflict = "Preferences changed elsewhere. Review the latest settings and try again.";

export function exceedsCapacity(previous: string[], saved: string[]) {
  // A guest may already have more than the limit from an older version.
  return saved.length > MAX_SAVED && saved.length >= previous.length;
}

// Only remove keys the rider actually saw. This also preserves additions made
// elsewhere while a clear or an import was pending.
export function applyEdit(current: Preferences, { before, changes }: Edit): Preferences {
  const next = { ...current, ...changes };
  const requested = changes.saved;
  if (requested) {
    const removed = new Set(before.saved.filter((key) => !requested.includes(key)));
    const saved = new Set(current.saved.filter((key) => !removed.has(key)));
    for (const key of requested) if (!before.saved.includes(key)) saved.add(key);
    next.saved = [...saved];
  }
  if (changes.recent) {
    const [visited] = changes.recent;
    next.recent = visited
      ? [visited, ...current.recent.filter((id) => id !== visited)].slice(0, 8)
      : current.recent.filter((id) => !before.recent.includes(id));
  }
  return next;
}

type Result = { current: Account } | Pick<Account, "preferences" | "preferenceRevision">;

export async function savePreferences(
  user: Account,
  edit: Edit,
  put: (preferences: Preferences, revision: string) => Promise<Result>,
) {
  let latest = user;
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = latest.preferences;
    for (const field of ["mode", "language", "homeStop"] as const) {
      const requested = edit.changes[field];
      if (
        requested !== undefined &&
        current[field] !== edit.before[field] &&
        current[field] !== requested
      )
        throw new Error(conflict);
    }
    const next = applyEdit(current, edit);
    if (next.saved.length > MAX_SAVED) throw new Error(capacityMessage);
    const result = await put(next, latest.preferenceRevision);
    if (!("current" in result)) return result;
    if (result.current.username !== user.username) break;
    latest = result.current;
  }
  throw new Error(conflict);
}
