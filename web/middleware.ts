import { next } from '@vercel/edge';

// Gate every route behind HTTP Basic Auth for the 4 team members.
// BUAYA_USERS env var is a JSON map: {"buaya":"pw","megan":"pw","stephane":"pw","kuan":"pw"}
// On success we set a readable cookie `buaya_user` so the page knows who is recording.
export const config = { matcher: '/(.*)' };

function parseUsers(): Record<string, string> {
  try {
    return JSON.parse(process.env.BUAYA_USERS || '{}');
  } catch {
    return {};
  }
}

export default function middleware(request: Request) {
  const users = parseUsers();
  if (!Object.keys(users).length) {
    return new Response('Auth not configured: set BUAYA_USERS env var.', { status: 503 });
  }

  const header = request.headers.get('authorization') || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const [u, p] = atob(encoded).split(':');
    if (u && users[u] && users[u] === p) {
      return next({
        headers: { 'Set-Cookie': `buaya_user=${encodeURIComponent(u)}; Path=/; SameSite=Lax; Max-Age=86400` },
      });
    }
  }

  return new Response('Authentication required.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Relevnt", charset="UTF-8"' },
  });
}
