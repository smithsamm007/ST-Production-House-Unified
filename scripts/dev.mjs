/**
 * Unified single-origin development launcher for ST Production House.
 *
 * Builds the React Owner Console bundle (`dist/`) so it stays current, parses
 * `--port` / `--host` flags forwarded by process supervisors (default 3000 /
 * 0.0.0.0), probes whether a real PostgreSQL server is actually reachable
 * (falling back to the explicitly labeled `STPH_DEMO_STORAGE=1` adapter when
 * dev env variables are placeholders or no DB is listening), and starts
 * `server.js` serving both the UI and `/api/*` routes on the same origin.
 */

import { execFileSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--port" && args[i + 1]) {
    process.env.PORT = args[i + 1];
    i += 1;
  } else if (arg.startsWith("--port=")) {
    process.env.PORT = arg.slice("--port=".length);
  } else if (arg === "--host" && args[i + 1]) {
    process.env.HOST = args[i + 1];
    i += 1;
  } else if (arg.startsWith("--host=")) {
    process.env.HOST = arg.slice("--host=".length);
  }
}

if (!process.env.PORT) process.env.PORT = "3000";
if (!process.env.HOST) process.env.HOST = "0.0.0.0";

function canConnectTcp(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

if (process.env.NODE_ENV !== "production" && process.env.STPH_STRICT_POSTGRES !== "1") {
  const pgHost = process.env.PGHOST || "localhost";
  const pgPort = Number.parseInt(process.env.PGPORT || "5432", 10);
  const isPlaceholder = process.env.PGDATABASE === "placeholder";
  const pgReachable = !isPlaceholder && (await canConnectTcp(pgHost, pgPort));
  if (!pgReachable) {
    process.env.STPH_DEMO_STORAGE = "1";
  }
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const viteBin = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");

execFileSync(process.execPath, [viteBin, "build"], {
  cwd: rootDir,
  stdio: "inherit",
});

await import("../server.js");
