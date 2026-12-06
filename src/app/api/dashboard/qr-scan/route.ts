import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { codeFromScan, scanLookup } from '@/services/qr-scan';
import { checkInTicket } from '@/services/events';

export const dynamic = 'force-dynamic';

async function staff() {
  const u = await currentUser().catch(() => null);
  return u && can(u.role, 'events.bookings') ? u : null;
}

/** GET ?code=… (a scanned QR or a typed code): the ticket for the door. */
export async function GET(req: Request) {
  if (!(await staff())) return NextResponse.json({ ok: false, error: 'login' }, { status: 401 });
  const raw = new URL(req.url).searchParams.get('code') ?? '';
  const code = codeFromScan(raw);
  if (!code) return NextResponse.json({ ok: false, error: 'not_ticket' });
  const t = await scanLookup(code);
  return t ? NextResponse.json({ ok: true, ticket: t }) : NextResponse.json({ ok: false, error: 'not_found', code });
}

/** POST {id}: let the guest in (only a paid ticket, once). */
export async function POST(req: Request) {
  const u = await staff();
  if (!u) return NextResponse.json({ ok: false, error: 'login' }, { status: 401 });
  const { id } = await req.json().catch(() => ({ id: '' }));
  try {
    await checkInTicket(String(id), u.email);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message || 'Not valid' }, { status: 400 });
  }
}
