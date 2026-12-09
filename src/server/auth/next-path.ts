/** Request header set by src/proxy.ts with the original path + query of page requests. */
export const PATHNAME_HEADER = "x-h2h-pathname";

/**
 * A same-origin relative path to return to after sign-in, or `fallback`.
 * Rejects absolute URLs, protocol-relative ("//host") and backslash tricks.
 */
export function safeNextPath(next: unknown, fallback: string): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
