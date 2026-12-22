// The public preview runs under a project directory without an API server.
export const preview = import.meta.env.MODE === "pages";
export const base = import.meta.env.BASE_URL;
export const asset = (path: string) => base + path.slice(1);
export function pageLink(path: string) {
  if (!preview) return path;
  if (path === "/about" || path === "/ne") return base + (path === "/ne" ? "ne.html" : "");
  return `${base}app.html#${path}`;
}
