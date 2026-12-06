import { NextResponse } from 'next/server';
import { TOOLS, callTool, checkToken } from '@/services/chatgpt-events';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The MCP server ChatGPT talks to (Streamable HTTP, JSON responses). The secret in the URL is the connection
 * (made in Dashboard → Events → ChatGPT; a new link replaces the old one).
 */
const INSTRUCTIONS = `You manage events for Villa Layla Hostel (Cairo, El Sayeda Zeinab: rooftop, garden pool, home-cooked food).
Write every text in English AND Egyptian Arabic (colloquial, warm, short). Prices are in EGP. Dates are Cairo time.
New events start as hidden drafts: show the user the preview link, and publish only when they say so.
For a photo, generate or take the user's image and call set_event_image (outside = card photo, wide 16:9).`;

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(m: any) {
  const id = m?.id ?? null;
  switch (m?.method) {
    case 'initialize':
      return rpc(id, { protocolVersion: typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : '2025-06-18',
        capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'villa-layla-events', title: 'Villa Layla Events', version: '1.0.0' }, instructions: INSTRUCTIONS });
    case 'ping': return rpc(id, {});
    case 'tools/list': return rpc(id, { tools: TOOLS });
    case 'tools/call': {
      const name = String(m.params?.name ?? ''), args = m.params?.arguments ?? {};
      if (!TOOLS.some((t) => t.name === name)) return rpcErr(id, -32602, `Unknown tool ${name}`);
      try {
        const r = await callTool(name, typeof args === 'object' && args ? args : {});
        return rpc(id, { content: [{ type: 'text', text: r.text }], ...(r.data ? { structuredContent: r.data } : {}) });
      } catch (e) {
        return rpc(id, { content: [{ type: 'text', text: (e as Error).message }], isError: true });
      }
    }
    case 'resources/list': return rpc(id, { resources: [] });
    case 'prompts/list': return rpc(id, { prompts: [] });
    default:
      if (typeof m?.method === 'string' && m.method.startsWith('notifications/')) return null;
      return rpcErr(id, -32601, `Method not found: ${m?.method}`);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await checkToken(token))) return NextResponse.json(rpcErr(null, -32001, 'This connection link is not valid any more. Make a new one in the dashboard.'), { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json(rpcErr(null, -32700, 'Parse error'), { status: 400 });
  const out = Array.isArray(body) ? (await Promise.all(body.map(handle))).filter(Boolean) : await handle(body);
  if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202 });
  return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
}

export async function GET() {
  return new Response('Villa Layla Events MCP: use POST (Streamable HTTP).', { status: 405, headers: { allow: 'POST' } });
}
export async function DELETE() { return new Response(null, { status: 204 }); }
