/**
 * Who may use this site. Every gate (Google sign-in, the middleware, /api/token, the broker and trader routes) asks
 * this file, so there is one answer. No Next.js imports: it runs in the edge middleware and in plain node tests.
 */

/** ALLOWED_EMAILS, comma separated. Empty or missing means nobody. */
export function allowedEmails(raw = process.env.ALLOWED_EMAILS): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAllowedEmail(email: unknown, raw = process.env.ALLOWED_EMAILS): boolean {
  return typeof email === 'string' && email !== '' && allowedEmails(raw).has(email.trim().toLowerCase());
}

/** A Google sign-in counts only if Google itself says the address is verified and it is on the list. */
export function maySignIn(
  provider: string | undefined,
  profile: { email?: unknown; email_verified?: unknown } | undefined,
  raw = process.env.ALLOWED_EMAILS,
): boolean {
  return provider === 'google' && profile?.email_verified === true && isAllowedEmail(profile.email, raw);
}

/**
 * DISABLE_AUTH is for `next dev` only. A production build ignores it, so setting it on the host by mistake cannot
 * open the site.
 */
export function authDisabled(
  flag = process.env.DISABLE_AUTH,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return flag === 'true' && nodeEnv === 'development';
}

/**
 * True when another website made the browser send this request. Browsers always put Origin on a cross-site write, so a
 * request without one is not from a web page (curl, the node scripts) and carries no borrowed cookies.
 */
export function isCrossSiteWrite(method: string, headers: Headers): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  const origin = headers.get('origin');
  if (origin === null) return headers.get('sec-fetch-site') === 'cross-site';
  try {
    return new URL(origin).host !== headers.get('host');
  } catch {
    return true; // "null" (sandboxed page) or garbage
  }
}
