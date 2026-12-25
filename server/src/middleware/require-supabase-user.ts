import { createClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      authUser?: { id: string; email?: string };
    }
  }
}

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseAnonKey = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY
)?.trim();

const authClient = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

/** Verify the Supabase access token with Supabase Auth; never trust a client-supplied user id. */
export async function requireSupabaseUser(req: Request, res: Response, next: NextFunction) {
  if (!authClient) {
    return res.status(503).json({
      error: 'Private document storage requires SUPABASE_URL and SUPABASE_ANON_KEY to be configured.',
      code: 'AUTH_NOT_CONFIGURED',
    });
  }

  const authorization = req.header('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Sign in to access private legal documents.', code: 'AUTH_REQUIRED' });

  try {
    const { data, error } = await authClient.auth.getUser(match[1]);
    if (error || !data.user) {
      return res.status(401).json({ error: 'Your session is invalid or expired. Please sign in again.', code: 'AUTH_INVALID' });
    }
    req.authUser = { id: data.user.id, email: data.user.email || undefined };
    return next();
  } catch {
    return res.status(401).json({ error: 'Unable to verify your sign-in session.', code: 'AUTH_INVALID' });
  }
}
