/**
 * True when `email` is listed in `adminEmailsEnv` (the ADMIN_EMAILS env var):
 * comma-separated, surrounding whitespace ignored, case-insensitive.
 */
export function isAdminEmail(email: string, adminEmailsEnv: string | undefined): boolean {
  if (!adminEmailsEnv) return false;
  const needle = email.trim().toLowerCase();
  if (!needle) return false;
  return adminEmailsEnv
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .some((e) => e !== "" && e === needle);
}
