/** Request header set by src/proxy.ts with the original path + query of page requests. */
export const PATHNAME_HEADER = "x-h2h-pathname";

// Same rules as Better Auth's isSafeRelativeURL (better-auth/dist/auth/trusted-origins).
// Browsers strip tab/newline while parsing, so "/\t/evil.com" would become "//evil.com".
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;
const ENCODED_PATH_SEPARATOR = /%2f|%5c/i;
const PARSER_ORIGIN = "http://relative.invalid";

/**
 * A same-origin relative path to return to after sign-in, or `fallback`.
 * Rejects absolute and protocol-relative URLs, backslashes, control characters,
 * encoded separators in the path, and anything that resolves to another origin.
 */
export function safeNextPath(next: unknown, fallback: string): string {
  if (typeof next !== "string") return fallback;
  if (
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.includes("\\") ||
    CONTROL_CHARACTERS.test(next)
  ) {
    return fallback;
  }
  const pathEnd = next.search(/[?#]/);
  const path = pathEnd === -1 ? next : next.slice(0, pathEnd);
  if (ENCODED_PATH_SEPARATOR.test(path)) return fallback;
  try {
    return new URL(next, PARSER_ORIGIN).origin === PARSER_ORIGIN ? next : fallback;
  } catch {
    return fallback;
  }
}
