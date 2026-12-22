import { NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { currentUser } from '../../../lib/auth/user';

export const dynamic = 'force-dynamic';

export async function GET() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  }

  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const key = new TextEncoder().encode(secret);
  const token = await new SignJWT({ email: user.email, name: user.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);

  return NextResponse.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
}
