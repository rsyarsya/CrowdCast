/**
 * Shared frontend configuration. Values are read on every call so tests can
 * override the environment.
 */

/** httpOnly cookie that holds the backend access token. */
export const TOKEN_COOKIE = "crowdcast_token";

/**
 * Backend origin. Server code prefers API_INTERNAL_URL (for example
 * http://api:8000 inside Docker Compose); the browser always uses the public
 * NEXT_PUBLIC_API_BASE_URL.
 */
export function apiBaseUrl(): string {
  const internal = typeof window === "undefined" ? process.env.API_INTERNAL_URL : undefined;
  const base = internal || process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
  return base.replace(/\/+$/, "");
}

/** Mock mode serves local simulation data and skips login. */
export function isMockSource(): boolean {
  return process.env.NEXT_PUBLIC_MONITORING_SOURCE === "mock";
}
