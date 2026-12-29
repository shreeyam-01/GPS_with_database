import assert from "node:assert/strict";

export const ink = "#152439",
  muted = "#465b60",
  forest = "#145942",
  teal = "#0b777b",
  amber = "#984c0b",
  stop = "#a03521";
const rail = "#dfe6e1";
// Keep half-pixel ties consistent with the original published SVG coordinates.
const pixels = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
  roundingMode: "halfEven",
});
export const date = "27 DEC 2026";
export const count = (n: number) => n.toLocaleString("en-US");
export const rendered = new Map<string, string>();

type Style = { bold?: boolean; anchor?: "end" | "middle"; serif?: boolean };
export const end = { anchor: "end" } as const;
export const bold = { bold: true };
export const last = { ...end, ...bold };

export class Figure {
  readonly shapes: string[] = [];
  readonly description: string[];

  constructor(
    topic: string,
    readonly title: string,
    subtitle: string,
    stamp = "26 DEC 2026",
  ) {
    this.description = [subtitle];
    this.rect(32, 26, 26, 5, forest);
    this.text(70, 34, `AAYO   /   ${topic.toUpperCase()}`, 16, forest, bold);
    this.text(848, 34, stamp, 16, muted, end);
    this.text(32, 80, title, 36, ink, { bold: true, serif: true });
    this.text(32, 113, subtitle, 19, muted);
    this.rect(32, 132, 816, 1, muted);
  }

  rect(x: number, y: number, width: number, height: number, fill: string) {
    this.shapes.push(
      `<rect x="${x}" y="${y}" width="${pixels.format(width)}" height="${height}" fill="${fill}"/>`,
    );
  }

  text(x: number, y: number, label: string | number, size = 19, color = ink, style: Style = {}) {
    const font = style.serif ? ' font-family="Georgia, Liberation Serif, serif"' : "";
    const weight = style.bold ? ' font-weight="bold"' : "";
    const align = style.anchor ? ` text-anchor="${style.anchor}"` : "";
    this.shapes.push(
      `<text x="${x}" y="${y}" fill="${color}" font-size="${size}"${font}${weight}${align}>${Bun.escapeHTML(String(label))}</text>`,
    );
  }

  headings(xs: number[], labels: string[], y = 164) {
    assert.equal(xs.length, labels.length);
    labels.forEach((label, i) => this.text(xs[i], y, label, 17, muted, last));
  }

  bar(
    x: number,
    y: number,
    width: number,
    value: number,
    maximum: number,
    color: string,
    track = false,
  ) {
    assert(value >= 0 && value <= maximum && maximum > 0, `${value} outside 0–${maximum}`);
    if (track) this.rect(x, y - 12, width, 12, rail);
    this.rect(x, y - 12, (width * value) / maximum, 12, color);
  }

  section(y: number, caption: string) {
    this.rect(22, y - 23, 836, 34, "#e9f1ea");
    this.text(32, y, caption, 18, forest, bold);
    this.description.push(caption);
  }

  save(name: string, y: number, note: string) {
    assert(!rendered.has(name), `Duplicate figure: ${name}`);
    this.rect(32, y, 816, 1, rail);
    this.text(32, y + 30, note, 18, muted);
    this.description.push(note);
    const height = y + 54;
    rendered.set(
      name,
      [
        `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="title desc" width="880" height="${height}" viewBox="0 0 880 ${height}">`,
        `<title id="title">${Bun.escapeHTML(this.title)}</title>`,
        `<desc id="desc">${Bun.escapeHTML(this.description.join(". "))}</desc>`,
        `<rect width="880" height="${height}" fill="#fcfbf6"/>`,
        '<g font-family="Arial, Liberation Sans, sans-serif" style="font-variant-numeric:tabular-nums">',
        ...this.shapes,
        "</g>",
        "</svg>",
        "",
      ].join("\n"),
    );
  }
}

export type Bar = [label: string, ...values: number[]];
export type Group = [caption: string, rows: Bar[]];
type Column = [heading: string, maximum: number, decimals: number];

export function compare(
  name: string,
  topic: string,
  title: string,
  subtitle: string,
  columns: Column[],
  groups: Group[],
  note: string,
  stamp?: string,
) {
  const fig = new Figure(topic, title, subtitle, stamp);
  const width = 600 / columns.length;
  columns.forEach(([heading], i) => fig.text(248 + i * width, 164, heading, 18, muted, bold));
  let y = 201;
  for (const [caption, rows] of groups) {
    fig.section(y, caption);
    for (const [label, ...values] of rows) {
      y += 40;
      fig.text(32, y, label);
      assert.equal(values.length, columns.length, label);
      columns.forEach(([heading, maximum, decimals], i) => {
        const x = 248 + i * width;
        fig.bar(x, y, width - 96, values[i], maximum, [forest, teal, amber][i]);
        const value = decimals ? values[i].toFixed(decimals) : count(Math.round(values[i]));
        fig.text(x + width - 16, y, value, 19, ink, last);
        fig.description.push(`${label}, ${heading}: ${value}`);
      });
    }
    y += 50;
  }
  fig.save(name, y - 22, note);
}

type Ramp = [number, number, number, number, number] | [number, number, number];

export function ramp(
  name: string,
  title: string,
  subtitle: string,
  population: string,
  method: string,
  interval: number,
  server: string,
  groups: [string, Ramp[]][],
) {
  const fig = new Figure(`${population} · load test`, title, subtitle);
  fig.headings(
    [109, 214, 417, 512, 622, 848],
    [population, method, "Bodies · Mbit/s", "CPU %", "Peak MiB", "Startup peak / 512"],
  );
  let y = 201;
  for (const [caption, rows] of groups) {
    fig.section(y, caption);
    for (const row of rows) {
      y += 34;
      const n = row[0];
      const jobs = row.length === 3 ? row[1] : row[4];
      fig.text(109, y, count(n), 19, ink, last);
      if (row.length === 3) {
        const status = `Stopped during warmup · ${row[2]} missed slots`;
        fig.text(155, y, status, 18, stop, bold);
        fig.description.push(`${count(n)} ${population}: ${status}, ${jobs} startup jobs`);
      } else {
        assert.equal(n % interval, 0);
        const values = [count(n / interval), ...row.slice(1, 4).map((v) => v.toFixed(2))];
        values.forEach((v, i) => fig.text([214, 417, 512, 622][i], y, v, 18, ink, end));
        fig.bar(240, y, 104, row[1], 700, teal);
        fig.description.push(
          `${count(n)} ${population}: ${values[0]} ${method}, ${values[1]} Mbit/s, ${values[2]}% CPU, ${values[3]} MiB peak, ${jobs} of 512 jobs at startup`,
        );
      }
      const color = jobs === 512 ? stop : jobs >= 500 ? amber : forest;
      fig.bar(650, y, 145, jobs, 512, color, true);
      fig.text(848, y, jobs, 18, color, last);
    }
    y += 46;
  }
  fig.save(
    name,
    y - 22,
    `CPU: ${server} (100% = one core). Peak memory includes the load generator.`,
  );
}

export function latency(
  name: string,
  title: string,
  subtitle: string,
  label: string,
  rows: [string, number, number][],
  step: number,
  decimals: number,
  note: string,
  stamp?: string,
) {
  const fig = new Figure("GPS · upload p95", title, subtitle, stamp);
  fig.text(32, 169, label, 18, muted, bold);
  fig.text(302, 169, "Reused", 18, forest, last);
  fig.text(848, 169, "Reopened", 18, amber, last);
  for (let i = 0; i < 6; i++) {
    const x = 340 + i * 72;
    fig.text(x, 169, `${i * step}${i === 5 ? " ms" : ""}`, 16, muted, { anchor: "middle" });
    fig.rect(x, 184, 1, rows.length * 46, rail);
  }
  rows.forEach(([client, reused, reopened], i) => {
    const y = 213 + i * 46;
    const [a, b] = [reused, reopened].map((v) => 340 + (v / step) * 72);
    fig.text(32, y, client);
    fig.text(302, y, reused.toFixed(decimals), 19, forest, last);
    fig.text(848, y, reopened.toFixed(decimals), 19, amber, last);
    fig.rect(Number(Math.min(a, b).toPrecision(6)), y - 8, Math.abs(a - b), 3, muted);
    fig.shapes.push(`<circle cx="${a.toFixed(3)}" cy="${y - 6}" r="7" fill="${forest}"/>`);
    fig.rect(Number((b - 7).toPrecision(6)), y - 13, 14, 14, amber);
    fig.description.push(`${client}: reused p95 ${reused} ms, reopened p95 ${reopened} ms`);
  });
  fig.save(name, 198 + rows.length * 46, note);
}
