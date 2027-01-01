import { isIP, isIPv6 } from "node:net";
import os from "node:os";
import type { Context } from "hono";
import type { AppConfig } from "../core/config.js";

const LOOPBACK_HOSTNAMES = ["127.0.0.1", "localhost", "::1"];
const WILDCARD_BINDS = new Set(["0.0.0.0", "::"]);

/** Lower-case, unbracketed, canonical form, so "[FE80::1]" and "fe80:0::1" compare equal. */
export function normalizeHostname(raw: string): string {
  const bare = raw.trim().toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/%.*$/, "");
  return isIPv6(bare) ? new URL(`http://[${bare}]`).hostname.slice(1, -1) : bare;
}

/** Strict `host[:port]` parser for the Host header. Returns null for anything malformed. */
export function parseHostHeader(header: string): string | null {
  const match = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?))(?::(\d{1,5}))?$/i.exec(header);
  if (!match) return null;
  const [, v6, name, port] = match;
  if (port !== undefined && Number(port) > 65535) return null;
  if (v6 !== undefined && !isIPv6(v6)) return null;
  return normalizeHostname(v6 ?? name);
}

function parseOrigin(origin: string): URL | null {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Guards the local port against web pages the user happens to have open.
 *
 * - isHostAllowed: DNS rebinding. The attacker's page reaches us under its own
 *   domain name, so the Host header must name this gateway.
 * - isBrowserOriginAllowed: drive-by requests. CORS stops a page from reading a
 *   response, not from sending the request.
 */
export function createLocalAccessPolicy(config: Pick<AppConfig, "host" | "corsOrigin">) {
  const bindHost = normalizeHostname(config.host);
  const isWildcardBind = WILDCARD_BINDS.has(bindHost);
  const corsOrigin = config.corsOrigin === "*" ? null : parseOrigin(config.corsOrigin);

  const allowedHostnames = new Set([...LOOPBACK_HOSTNAMES, bindHost]);
  // A reverse proxy may forward its public name; CORS_ORIGIN is how that name is declared.
  if (corsOrigin) allowedHostnames.add(normalizeHostname(corsOrigin.hostname));
  if (isWildcardBind) {
    const machine = os.hostname().toLowerCase();
    allowedHostnames.add(machine);
    allowedHostnames.add(`${machine.replace(/\.local$/, "")}.local`);
  }

  function isHostAllowed(header: string | undefined): boolean {
    // HTTP/1.1 clients always send Host. Only in-process callers (tests) omit it.
    if (header === undefined) return true;
    const hostname = parseHostHeader(header);
    if (hostname === null) return false;
    if (allowedHostnames.has(hostname)) return true;
    // LAN mode: clients use whichever interface address reaches us. Rebinding needs
    // a DNS name, so accepting IP literals here does not reopen that hole.
    return isWildcardBind && isIP(hostname) !== 0;
  }

  function isBrowserOriginAllowed(headers: {
    origin?: string;
    host?: string;
    secFetchSite?: string;
  }): boolean {
    if (headers.origin !== undefined) {
      const origin = parseOrigin(headers.origin); // null for opaque ("null") origins
      if (!origin) return false;
      if (corsOrigin && origin.origin === corsOrigin.origin) return true;
      if (LOOPBACK_HOSTNAMES.includes(normalizeHostname(origin.hostname))) return true;
      // Same origin: the dashboard opened through a LAN address or the configured HOST.
      const self = headers.host ? parseOrigin(`${origin.protocol}//${headers.host}`) : null;
      return self !== null && self.host === origin.host;
    }
    // Browsers omit Origin on some GETs. CLI, SDK and curl send neither header.
    const site = headers.secFetchSite;
    return site === undefined || site === "same-origin" || site === "none";
  }

  return { isHostAllowed, isBrowserOriginAllowed };
}

export function forbidden(c: Context, message: string): Response {
  return c.json({ error: { message, type: "forbidden" } }, 403);
}
