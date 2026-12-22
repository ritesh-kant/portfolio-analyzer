import { auth } from '../../auth';
import { authDisabled, isAllowedEmail } from './access';

export interface SiteUser {
  email: string;
  name?: string;
}

/**
 * The signed-in, still-allowed user, or null. Routes that hand out tokens or change something call this themselves
 * instead of trusting the middleware alone.
 */
export async function currentUser(): Promise<SiteUser | null> {
  if (authDisabled()) return { email: 'dev@local', name: 'Dev' };
  const user = (await auth())?.user;
  if (!user?.email || !isAllowedEmail(user.email)) return null;
  return { email: user.email, name: user.name ?? undefined };
}

/** For routes that change something: `const no = await refuseStranger(); if (no) return no;` */
export async function refuseStranger(): Promise<Response | null> {
  return (await currentUser()) ? null : Response.json({ error: 'Unauthorized' }, { status: 401 });
}
