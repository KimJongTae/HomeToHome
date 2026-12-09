/**
 * Shared guard for every suite that migrates or truncates a database
 * (vitest DB suite and Playwright e2e).
 * Throws unless the URL differs from DATABASE_URL and names a database containing "test".
 */
export function assertTestDatabase(url: string, mainUrl: string | undefined): void {
  if (url === mainUrl) throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!name.includes("test")) {
    throw new Error(`TEST_DATABASE_URL database name "${name}" must contain "test"`);
  }
}
