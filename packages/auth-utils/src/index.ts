import { jwtVerify, type JWTPayload } from 'jose';

export interface AuthPayload extends JWTPayload {
  email: string;
  name?: string;
}

/** The local fallback in the serverless.yml files. The repo is public, so anyone could sign tokens with it. */
const PUBLIC_DEV_SECRET = 'local-dev-secret-change-in-prod';

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET env var not set');
  // serverless-offline sets IS_OFFLINE; a deployed Lambda never does.
  if (secret === PUBLIC_DEV_SECRET && process.env.AWS_LAMBDA_FUNCTION_NAME && !process.env.IS_OFFLINE) {
    throw new Error('AUTH_SECRET is the public dev default: refusing every token');
  }
  return secret;
}

export async function verifySessionToken(token: string): Promise<AuthPayload> {
  const secret = authSecret();
  const key = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
  if (!payload['email']) throw new Error('Token missing email claim');
  return payload as AuthPayload;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith('Bearer ')) return null;
  return authHeader.slice(7);
}
