import { env } from 'cloudflare:workers';
import { gt } from 'drizzle-orm';
import { getDb } from '../../db';
import { replies } from '../../db/schema';
import { checkViewer, empty, headers } from '../../lib/share';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const denied = await checkViewer(req);
  if (denied) return denied;
  const after = Number(new URL(req.url).searchParams.get('after') || 0);
  if (!Number.isSafeInteger(after) || after < 0) return empty(400);
  const rows = await getDb().select().from(replies)
    .where(gt(replies.id, after)).orderBy(replies.id).limit(100);
  return Response.json(rows, {headers});
}

export async function POST(req: Request) {
  const denied = await checkViewer(req);
  if (denied) return denied;
  const invite = req.headers.get('X-Invite-Token');
  if (invite !== null && (!env.INVITE_TOKEN || invite !== env.INVITE_TOKEN)) return empty(403);
  const sealed = await req.text();
  if (sealed.length < 40 || sealed.length > 32768 || !/^[A-Za-z0-9+/]+=*$/.test(sealed)) return empty(400);
  const [row] = await getDb().insert(replies).values({time:new Date().toISOString(), sealed, question:invite !== null}).returning();
  return Response.json(row, {status:201, headers});
}
