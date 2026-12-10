/**
 * Parses the ADMIN_EMAILS env var: comma-separated, surrounding whitespace ignored,
 * lowercased, empty entries dropped. The single parser for admin emails.
 */
export function parseAdminEmails(adminEmailsEnv: string | undefined): string[] {
  if (!adminEmailsEnv) return [];
  return adminEmailsEnv
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e !== "");
}

/**
 * True when `email` is listed in `adminEmailsEnv` (the ADMIN_EMAILS env var):
 * comma-separated, surrounding whitespace ignored, case-insensitive.
 */
export function isAdminEmail(email: string, adminEmailsEnv: string | undefined): boolean {
  const needle = email.trim().toLowerCase();
  if (!needle) return false;
  return parseAdminEmails(adminEmailsEnv).includes(needle);
}
