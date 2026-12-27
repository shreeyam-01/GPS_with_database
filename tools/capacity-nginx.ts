import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "./live-server";

// Only the local diagnostic fixture counts connections. Each first request
// writes "1\n" to a disposable file, including readiness and pool preparation.
const count = Boolean(process.env.AAYO_NGINX_POOL);
export function riderConnections(dir: string) {
  if (!count) return;
  const total = statSync(join(dir, "connections.log")).size / 2;
  check(total > 0 && Number.isInteger(total), "Missing nginx connection count.");
  return total;
}

// Single-process test fixture so /proc accounts for all proxy work. Keep
// certificate, PID, temp files and logs local to this disposable trial.
export function riderProxy(dir: string, origin: string, upstream: string) {
  const binary = process.env.AAYO_TEST_NGINX;
  check(binary, "The --nginx comparison requires nginx on PATH.");
  const address = new URL(origin);
  const target = new URL(upstream);
  check(
    address.hostname === "127.0.0.1" &&
      target.hostname === "127.0.0.1" &&
      address.port &&
      target.port,
    "Expected two loopback ports.",
  );
  let site = readFileSync("deploy/nginx.conf", "utf8")
    .replace("listen 443 ssl", `listen ${address.host} ssl`)
    .replaceAll("transit.example.org", address.hostname)
    .replace("127.0.0.1:3000", target.host)
    .replace("/etc/nginx/aayo/fullchain.pem", "loopback.crt")
    .replace("/etc/nginx/aayo/privkey.pem", "loopback.key")
    .replace("/var/log/nginx/aayo.log", "/dev/null");
  check(
    site.match(/\blisten\s/g)?.length === 1 &&
      site.includes(`listen ${address.host} ssl`) &&
      site.includes(`server ${target.host};`) &&
      !site.includes("example.org") &&
      !site.includes("/etc/nginx/") &&
      !site.includes("/var/log/"),
    "Expected the loopback nginx template.",
  );
  if (count) {
    const log = "access_log /dev/null aayo_timing;";
    check(site.includes(log), "Missing nginx timing log.");
    site = [
      "map $connection_requests $aayo_first { 1 1; default 0; }",
      "log_format aayo_count '1';",
      site.replace(log, `${log}\n    access_log connections.log aayo_count if=$aayo_first;`),
    ].join("\n");
  }
  writeFileSync(
    join(dir, "nginx.conf"),
    `daemon off;
master_process off;
pid nginx.pid;
error_log stderr;
events { worker_connections 1024; }
http {
  client_body_temp_path body;
  proxy_temp_path proxy;
  fastcgi_temp_path fastcgi;
  scgi_temp_path scgi;
  uwsgi_temp_path uwsgi;
${site}
}`,
  );
  return Bun.spawn([binary, "-p", dir, "-c", "nginx.conf", "-e", "stderr"], {
    cwd: dir,
    env: { HOME: dir },
    stdout: "ignore",
    stderr: "ignore",
  });
}
