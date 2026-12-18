import { env } from 'cloudflare:workers';

export const name = 'conversation.bin';
export const headers = {'Cache-Control': 'private, no-store'};

export function allowed(req: Request, token: string) {
  return Boolean(token) && req.headers.get('X-Share-Token') === token;
}

export function empty(status: number) {
  return new Response(null, {status, headers});
}

export async function checkViewer(req: Request) {
  if (!allowed(req, env.VIEW_TOKEN)) return empty(403);
  if (!await env.BUCKET.head(name)) return empty(410);
}
