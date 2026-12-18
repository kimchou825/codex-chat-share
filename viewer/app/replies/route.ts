import { env } from 'cloudflare:workers';
import { gt, count, lte, inArray } from 'drizzle-orm';
import { getDb } from '../../db';
import { replies } from '../../db/schema';
import { allowed, checkViewer, empty, headers } from '../../lib/share';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const denied = await checkViewer(req);
  if (denied) return denied;
  const after = Number(new URL(req.url).searchParams.get('after') || 0);
  if (!Number.isSafeInteger(after) || after < 0) return empty(400);
  const seen = new URL(req.url).searchParams.get('seen');
  if (after && seen !== null) {
    const [previous] = await getDb().select({n:count()}).from(replies).where(lte(replies.id,after));
    if (previous.n !== Number(seen)) return empty(409);
  }
  const rows = await getDb().select().from(replies)
    .where(gt(replies.id, after)).orderBy(replies.id).limit(100);
  return Response.json(rows, {headers});
}

export async function POST(req: Request) {
  const denied = await checkViewer(req);
  if (denied) return denied;
  // 已打开的旧提问页用 question 作为 AES-GCM 附加数据。
  const question = req.headers.has('X-Invite-Token');
  const sealed = await req.text();
  if (sealed.length < 40 || sealed.length > 32768 || !/^[A-Za-z0-9+/]+=*$/.test(sealed)) return empty(400);
  const [row] = await getDb().insert(replies).values({time:new Date().toISOString(), sealed, question}).returning();
  return Response.json(row, {status:201, headers});
}

export async function DELETE(req: Request) {
  if (!allowed(req,env.PUBLISH_TOKEN)) return empty(403);
  const ids = await req.json();
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(Number.isSafeInteger)) return empty(400);
  await getDb().delete(replies).where(inArray(replies.id,ids));
  return empty(204);
}
