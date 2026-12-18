import { env } from 'cloudflare:workers';

import { getDb } from '../../db';
import { replies } from '../../db/schema';
import { allowed, empty, headers, name } from '../../lib/share';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!allowed(req, env.VIEW_TOKEN)) return empty(403);
  const revision = req.headers.get('X-Revision');
  const object = await env.BUCKET.get(name, revision ? {onlyIf:{etagDoesNotMatch:revision}} : {});
  if (!object) return empty(410);
  if (!('body' in object)) return empty(204);
  return new Response(object.body, {
    headers: {...headers, 'Content-Type':'application/octet-stream', 'X-Revision':object.etag}
  });
}

export async function PUT(req: Request) {
  if (!allowed(req, env.PUBLISH_TOKEN)) return empty(403);
  const data = await req.arrayBuffer();
  if (data.byteLength < 28) return empty(400);
  await env.BUCKET.put(name, data);
  return empty(204);
}

export async function DELETE(req: Request) {
  if (!allowed(req, env.PUBLISH_TOKEN)) return empty(403);
  await env.BUCKET.delete([name, 'quota.bin']);
  await getDb().delete(replies);
  return empty(204);
}
