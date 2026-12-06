import { Card, Btn, BtnGhost } from '@/components/dash';
import { CopyButton } from '@/components/copy-button';
import { ConfirmButton } from '@/components/ConfirmButton';
import { connectorInfo } from '@/services/chatgpt-events';
import { chatgptConnectAction, chatgptDisconnectAction } from './actions';

/** Events ↔ ChatGPT (like Luma's ChatGPT app): the connection link and how to add it in ChatGPT. */
export async function ChatgptCard({ base }: { base: string }) {
  const c = await connectorInfo();
  const url = c ? `${base}/api/mcp/${c.token}` : '';
  const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet');
  return (
    <Card title="ChatGPT · ربط الفعاليات بشات جي بي تي" className="xl:col-span-2">
      <div id="chatgpt" className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-3 text-sm">
          <p className="text-slate-700">Talk to ChatGPT and it fills the events for you: «اعمل ايفنت سينما على الروف الجمعة الجاية ٧ بالليل ب٢٠٠ واعمله صورة ووصف». It writes the texts in English and Arabic, makes the photo, puts it on the event, and changes dates and prices.</p>
          <ul className="list-disc space-y-1 ps-5 text-xs text-slate-600">
            <li>New events from ChatGPT start <b>hidden</b>; it gives you the preview link, and puts them on the website only when you tell it to.</li>
            <li>It can’t delete events, can’t see guests’ names or phones (only booking numbers), and can’t touch payments.</li>
            <li>Everything it does is in the log as «chatgpt». Partners, InstaPay, questions and the rest stay in the dashboard.</li>
          </ul>
          {c ? (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="font-semibold text-emerald-900">● Connection link ready · last used by ChatGPT: {when(c.lastUsedAt)}</p>
              <div className="flex gap-2"><input readOnly value={url} dir="ltr" className="min-w-0 flex-1 rounded-lg border border-emerald-300 bg-white px-2 py-2 font-mono text-xs" aria-label="ChatGPT connection link" />
                <CopyButton text={url} label="Copy" done="Copied" className={Btn} /></div>
              <p className="text-xs text-emerald-900">Keep this link private: whoever has it can change the events. If it leaks, make a new one.</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <form action={chatgptConnectAction}><ConfirmButton message="Make a new link? The current one stops working (update it in ChatGPT)." className={BtnGhost}>New link</ConfirmButton></form>
                <form action={chatgptDisconnectAction}><ConfirmButton message="Disconnect ChatGPT from the events?" className={BtnGhost + ' text-red-700'}>Disconnect</ConfirmButton></form>
              </div>
            </div>
          ) : (
            <form action={chatgptConnectAction}><button className={Btn}>Connect ChatGPT · اعمل لينك الربط</button></form>
          )}
        </div>
        <ol className="list-decimal space-y-2 rounded-xl bg-slate-50 p-4 ps-8 text-sm text-slate-700">
          <li>ChatGPT on the web (Plus, Pro or Business): <b>Settings → Security and login</b> → turn on <b>Developer mode</b>. <span className="text-xs text-slate-500">(Older menus: Settings → Apps → Advanced settings.)</span></li>
          <li>Open <a className="font-semibold underline" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">chatgpt.com/plugins</a> → <b>+</b> → <b>Create MCP App</b> <span className="text-xs text-slate-500">(older menus: Settings → Apps → Create app)</span>. Name: <i>Villa Layla Events</i>. Server URL: paste the link. Authentication: <b>No Authentication</b> → Create.</li>
          <li>In a new chat press <b>+</b> → choose <b>Villa Layla Events</b> (under Developer mode), and ask, e.g.: «شوف الايفنتات عندنا» or «اعمل ايفنت جديد…».</li>
          <li>ChatGPT asks before each change; press <b>Confirm</b>. When the event is ready say «انشره» and it goes on the website.</li>
        </ol>
      </div>
    </Card>
  );
}
