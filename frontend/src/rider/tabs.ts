export const riderTabs = { map: "/", routes: "/routes", plan: "/plan", saved: "/saved" } as const;
export type Tab = (typeof riderTabs)[keyof typeof riderTabs];

export function isRiderTab(path: string): path is Tab {
  return Object.values(riderTabs).some((tab) => tab === path);
}
