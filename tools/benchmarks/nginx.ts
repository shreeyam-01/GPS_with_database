import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../live-server";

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
  return nginx(dir, site);
}

// Separate cache in front of the *paced* origin. Only the synthetic guest's
// fingerprinted assets take this path. Never forward cookies or credentials.
export type AssetMode = "bypass" | "default" | "25ms";
export function assetProxy(dir: string, port: number, origin: string, mode: AssetMode) {
  const upstream = new URL(origin);
  const bypass = mode === "bypass";
  check(
    upstream.hostname === "127.0.0.1" && upstream.protocol === "https:" && upstream.port,
    "Expected a loopback HTTPS origin.",
  );
  return nginx(
    dir,
    `access_log off;
    proxy_cache_path cache keys_zone=assets:1m max_size=16m use_temp_path=off;
    map $upstream_http_cache_control $skip {
        default 1;
        "public, max-age=31536000, immutable" 0;
    }
    upstream origin {
        server 127.0.0.1:${upstream.port};
        keepalive 96;
    }
    server {
        listen 127.0.0.1:${port} ssl;
        ssl_certificate direct.crt;
        ssl_certificate_key direct.key;
        location / { return 404; }
        location /assets/ {
            limit_except GET { deny all; }
            proxy_http_version 1.1;
            proxy_pass_request_headers off;
            proxy_set_header Host 127.0.0.1;
            proxy_set_header Connection "";
            proxy_set_header Accept-Encoding $http_accept_encoding;
            proxy_ssl_name localhost;
            proxy_ssl_trusted_certificate ../loopback.crt;
            proxy_ssl_verify on;
            proxy_cache assets;
            proxy_cache_lock on;
            ${mode === "25ms" ? "proxy_cache_lock_timeout 25ms;" : ""}
            proxy_cache_bypass ${bypass ? 1 : 0};
            proxy_no_cache $skip ${bypass ? 1 : 0};
            add_header X-Aayo-Cache $upstream_cache_status;
            proxy_pass https://origin;
        }
    }`,
  );
}

function nginx(dir: string, site: string) {
  const binary = process.env.AAYO_TEST_NGINX;
  check(binary, "The --nginx comparison requires nginx on PATH.");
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
