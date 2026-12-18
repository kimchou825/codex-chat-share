import { env } from 'cloudflare:workers';
import { allowed, checkViewer, empty, headers, name } from '../../lib/share';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const denied = await checkViewer(req);
  if (denied) return denied;
  const object = await env.BUCKET.get('quota.bin');
  if (!object) return empty(204);
  return new Response(object.body, {headers:{...headers,'Content-Type':'application/octet-stream'}});
}

export async function PUT(req: Request) {
  if (!allowed(req,env.PUBLISH_TOKEN)) return empty(403);
  if (!await env.BUCKET.head(name)) return empty(410);
  await env.BUCKET.put('quota.bin',await req.arrayBuffer());
  return empty(204);
}
