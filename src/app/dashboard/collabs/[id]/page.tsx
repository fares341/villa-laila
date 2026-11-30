import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { eventTabs } from '../../events/tabs';
import { PageHeader, SubTabs, Card, Flash, Btn, BtnGhost, BtnDanger, Input, Lbl, Empty, Pill, dt, InputLg } from '@/components/dash';
import { Icon } from '@/components/icons';
import { CopyButton } from '@/components/copy-button';
import { ConfirmButton } from '@/components/ConfirmButton';
import { RichTextarea } from '@/components/rich-textarea';
import { getCollab, listRsvps, answerText, ticketMoney, partnerNames, type Collab, type CollabQuestion } from '@/services/collabs';
import { siteBase } from '@/lib/base-url';
import { weeklyMenu, WEEKDAYS, BREAKFAST_SLOTS } from '@/services/weekly-menu';
import { MealSlot, type MenuChoice } from './meal-slot';
import { QuestionsEditor } from './questions-editor';
import { VideoCover } from './video-cover';
import { RegularVideo } from './regular-video';
import { MapPicker } from '../../events/edit/[id]/map-picker';
import { ImageInput, UploadGuard } from '@/components/image-input';
import { OptionsEditor } from '../../events/edit/[id]/options-editor';
import { q } from '@/lib/db';
import { tr } from '@/services/events';
import { collabSaveAction, collabDeleteAction, collabRsvpAction, collabCloneAction, collabCancelAction, collabUncancelAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function EditCollab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser('events.bookings');
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === 'new';
  const money = (x?: number | null) => (x == null ? '' : String(x / 100));
  const others = await q<any>(`SELECT id, title, price_cents FROM events WHERE active ORDER BY sort_order, slug LIMIT 40`).catch(() => []);
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const canEdit = can(u.role, 'events.manage');
  if (isNew && !canEdit) notFound();
  const c: Partial<Collab> = isNew ? { active: true, accent: '#D29A45', photos: [], meals: [], title: {}, description: {}, place: { ar: 'فيلا ليلى، السيدة زينب', en: 'Villa Layla, El Sayeda Zeinab' }, price_note: {} } : (await getCollab(id)) ?? notFound();
  const rsvps = isNew ? [] : await listRsvps(id);
  const going = rsvps.filter((r) => r.status === 'going');
  const people = going.reduce((s, r) => s + Number(r.people), 0);
  const link = isNew ? '' : `${await siteBase().catch(() => '')}/c/${c.slug}`;
  const meals = [...(c.meals ?? []), { title: {}, points: {}, img: null }, { title: {}, points: {}, img: null }].slice(0, 8);
  // The villa's weekly menu (dinner and breakfast), to pick a meal from instead of uploading one.
  const choices: MenuChoice[] = [];
  for (const meal of ['dinner', 'breakfast'] as const) {
    const wk = await weeklyMenu(meal);
    for (const d of meal === 'breakfast' ? BREAKFAST_SLOTS : WEEKDAYS) {
      const m = wk[d.d];
      if (!m || !(m.title.en || m.title.ar)) continue;
      choices.push({ key: `${meal}:${d.d}`, group: meal === 'dinner' ? 'Dinner menu' : 'Breakfast menu', label: `${d.en} · ${m.title.en || m.title.ar}`,
        titleAr: m.title.ar ?? '', titleEn: m.title.en ?? '', points: (m.description.en || m.description.ar || m.dishes.map((x) => x.en || x.ar).filter(Boolean).join('\n')) ?? '', img: m.img });
    }
  }

  return (
    <>
      <PageHeader title={isNew ? 'New collab event' : `${c.title?.en || c.title?.ar} & ${partnerNames(c as Collab)}`} sub="Our logo & the partner’s logo, the description, photos, the meals, then the sign-up form. Share the link on Instagram stories.">
        <Link href="/dashboard/collabs" className={BtnGhost}><Icon name="chevron-left" size={16} /> Collab events</Link>
        {!isNew && <a href={`/c/${c.slug}`} target="_blank" rel="noopener" className={BtnGhost}><Icon name="external-link" size={16} /> Open the page</a>}
        {!isNew && canEdit && <Link href={`/dashboard/collabs/${c.id}/invite`} className={Btn}><Icon name="message-square" size={16} /> Invite people</Link>}
      </PageHeader>
      <SubTabs tabs={eventTabs(canEdit)} current="/dashboard/collabs" />
      <Flash sp={sp} />
      {!isNew && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-cocoa-200 bg-white px-4 py-3 text-sm">
          <b>Link for stories:</b> <code className="rounded bg-cocoa-50 px-2 py-1" dir="ltr">{link}</code>
          <CopyButton text={link} label="Copy link" done="Copied" className={BtnGhost} />
          <span className="ms-auto"><b className="text-lg tabular-nums">{people}</b> tickets booked{c.capacity ? ` of ${c.capacity}` : ''}</span>
        </div>
      )}

      {canEdit && (
        <form action={collabSaveAction} encType="multipart/form-data" className="grid gap-5 xl:grid-cols-3">
          {!isNew && <input type="hidden" name="id" value={c.id} />}
          <div className="space-y-5 xl:col-span-2">
            <Card title="Partner">
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Lbl htmlFor="c-pn">Partner name</Lbl><input id="c-pn" name="partnerName" required defaultValue={c.partner_name ?? ''} className={Input} placeholder="e.g. Cairo Jazz Club" /></div>
                <div><Lbl htmlFor="c-pl">Their Instagram (@name or link, optional)</Lbl><input id="c-pl" name="partnerLink" defaultValue={c.partner_link ?? ''} dir="ltr" className={Input} placeholder="@partner" /></div>
                <div className="sm:col-span-2 flex items-center gap-4">
                  {c.partner_logo
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={c.partner_logo} alt="" className="h-16 w-16 rounded-full border border-cocoa-200 object-cover" />
                    : <span className="grid h-16 w-16 place-items-center rounded-full bg-cocoa-50 text-xs text-slate-500">Logo</span>}
                  <div className="flex-1"><Lbl htmlFor="c-lg">{c.partner_logo ? 'Change their logo' : 'Their logo'} (square PNG/JPG looks best)</Lbl><ImageInput id="c-lg" name="logo" max={800} className={Input} /></div>
                </div>
              </div>
              <input type="hidden" name="mp_present" value="1" />
              <details className="mt-4 rounded-xl border border-cocoa-200 p-3" open={(c.partners ?? []).length > 0}>
                <summary className="cursor-pointer text-sm font-semibold text-cocoa-800">More partners {(c.partners ?? []).length ? `(${(c.partners ?? []).length})` : '(optional)'}</summary>
                <p className="mt-1 text-xs text-slate-500">For an event made with more than one partner. Their logos and names show next to ours on the page and on the events list. Tickets paid to a partner go to the first one above.</p>
                <div className="mt-3 grid gap-3">
                  {Array.from({ length: Math.min(8, (c.partners ?? []).length + 2) }, (_, i) => {
                    const p = (c.partners ?? [])[i];
                    return (
                      <div key={i} className="grid items-end gap-2 rounded-lg bg-cocoa-50/50 p-2.5 sm:grid-cols-[auto_1fr_1fr_1fr_auto]">
                        {p?.logo
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={p.logo} alt="" className="h-12 w-12 rounded-full border border-cocoa-200 object-cover" />
                          : <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[11px] text-slate-500">{i + 2}</span>}
                        <input type="hidden" name={`mp${i}_keep`} value={p?.logo ?? ''} />
                        <div><Lbl htmlFor={`mp${i}n`}>Partner {i + 2} name</Lbl><input id={`mp${i}n`} name={`mp${i}_name`} defaultValue={p?.name ?? ''} className={Input} /></div>
                        <div><Lbl htmlFor={`mp${i}l`}>Instagram (optional)</Lbl><input id={`mp${i}l`} name={`mp${i}_link`} defaultValue={p?.link ?? ''} dir="ltr" className={Input} placeholder="@partner" /></div>
                        <div><Lbl htmlFor={`mp${i}g`}>{p?.logo ? 'Change logo' : 'Logo'}</Lbl><ImageInput id={`mp${i}g`} name={`mp${i}_logo`} max={800} className={Input} /></div>
                        {p ? <label className="flex items-center gap-1 pb-2 text-xs text-red-700"><input type="checkbox" name={`mp${i}_remove`} /> Remove</label> : <span />}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-500">Need more rows? Save, and two new empty rows appear.</p>
              </details>
            </Card>
            <Card title="The event">
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Lbl htmlFor="c-ta">Title (Arabic)</Lbl><input id="c-ta" name="titleAr" dir="rtl" defaultValue={c.title?.ar ?? ''} className={Input} /></div>
                <div><Lbl htmlFor="c-te">Title (English)</Lbl><input id="c-te" name="titleEn" defaultValue={c.title?.en ?? ''} className={Input} /></div>
                <div className="sm:col-span-2"><Lbl htmlFor="c-da">Description (Arabic)</Lbl><RichTextarea id="c-da" name="descAr" dir="rtl" rows={9} defaultValue={c.description?.ar ?? ''} /></div>
                <div className="sm:col-span-2"><Lbl htmlFor="c-de">Description (English)</Lbl><RichTextarea id="c-de" name="descEn" rows={9} defaultValue={c.description?.en ?? ''} /></div>
              </div>
            </Card>
            <Card title="Covers">
              <div className="grid gap-5 md:grid-cols-2">
                {([
                  ['cover', 'removeCover', c.cover, 'Outside cover', 'The photo on the card in the events list and in shared links (WhatsApp, Instagram, e-mails). Wide (16:9) looks best.'],
                  ['innerCover', 'removeInnerCover', c.inner_cover, 'Inside cover', 'The big photo at the top of the event page, behind the logos and the title. Empty = the outside cover is used.'],
                ] as const).map(([name, rm, img, title, hint]) => (
                  <div key={name} className="grid content-start gap-2">
                    <p className="text-sm font-semibold text-cocoa-800">{title}</p>
                    {img
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={img} alt="" className="aspect-video w-full rounded-lg border border-cocoa-200 object-cover" />
                      : <span className="grid aspect-video w-full place-items-center rounded-lg bg-cocoa-50 px-3 text-center text-xs text-slate-500">{name === 'cover' ? 'No outside cover · the first photo below is used' : 'No inside cover · the outside cover is used'}</span>}
                    <ImageInput id={`c-${name}`} name={name} max={2400} className={Input} label={title} />
                    <p className="text-xs text-slate-500">{hint}</p>
                    {img && <label className="flex items-center gap-2 text-sm text-red-700"><input type="checkbox" name={rm} /> Remove</label>}
                  </div>
                ))}
                <div className="md:col-span-2"><VideoCover current={c.cover_video ?? null} /></div>
                <div className="md:col-span-2 border-t border-cocoa-100 pt-4"><RegularVideo current={c.regular_video ?? null} /></div>
              </div>
            </Card>
            <Card title="Photos">
              {(c.photos ?? []).length > 0 && (
                <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {(c.photos ?? []).map((p) => (
                    <label key={p} className="relative block overflow-hidden rounded-lg border border-cocoa-200">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p} alt="" className="aspect-square w-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-white/90 px-2 py-1 text-xs"><input type="checkbox" name="keepPhoto" value={p} defaultChecked /> keep</span>
                    </label>
                  ))}
                </div>
              )}
              <Lbl htmlFor="c-ph">Add photos (you can pick several)</Lbl><ImageInput id="c-ph" name="photos" multiple className={Input} />
              <p className="mt-1 text-xs text-slate-500">Untick «keep» to remove a photo. Big phone photos are made lighter before saving, so you can add many at once. Without a cover, the first photo is the big one at the top.</p>
            </Card>
            <Card title="Meals of the night (optional)">
              <p className="mb-3 text-xs text-slate-500">Pick one of Villa Layla’s weekly menu meals, or add a meal of its own (photo, name, up to 6 points). Shown like our menu, in a gold frame. Empty slots are skipped.</p>
              <div className="space-y-4">
                {meals.map((m, i) => <MealSlot key={i} i={i} m={m as any} choices={choices} />)}
              </div>
            </Card>
            <Card title="Extra questions on the ticket form (optional)">
              <p className="mb-3 text-xs text-slate-500">Asked after name, phone{c.ask_email ? ', e-mail' : ''} and tickets. Type: a written answer, one choice, or several choices (checkboxes). Choices one per line; Arabic and English lines in the same order. «Add a question» for one more; an empty question is skipped.</p>
              <QuestionsEditor initial={c.questions ?? []} />
            </Card>
          </div>
          <div className="space-y-5">
            <Card title="When & where">
              <div className="grid gap-3">
                <div><Lbl htmlFor="c-d">Date</Lbl><input id="c-d" name="date" type="date" defaultValue={c.event_date ?? ''} className={Input} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Lbl htmlFor="c-s">Starts</Lbl><input id="c-s" name="startTime" type="time" defaultValue={c.start_time ?? ''} className={Input} /></div>
                  <div><Lbl htmlFor="c-e">Ends</Lbl><input id="c-e" name="endTime" type="time" defaultValue={c.end_time ?? ''} className={Input} /></div>
                </div>
                <div className="rounded-lg border border-cocoa-200 p-3">
                  <p className="mb-2 text-sm font-semibold text-cocoa-800">Place</p>
                  <MapPicker names={{ ar: 'placeAr', en: 'placeEn' }} addressAr={c.place?.ar ?? ''} addressEn={c.place?.en ?? ''} mapUrl={c.map_url ?? ''} villaAr="فيلا ليلى، السيدة زينب" villaEn="Villa Layla, El Sayeda Zeinab" />
                  <p className="mt-1 text-xs text-slate-500">At the partner’s place or anywhere else: paste its Google Maps link. Empty = at Villa Layla.</p>
                </div>
                <div><Lbl htmlFor="c-pra">Price / entry note (Arabic, optional)</Lbl><input id="c-pra" name="priceAr" dir="rtl" defaultValue={c.price_note?.ar ?? ''} placeholder="مثال: الدخول مجاني · العشا 300 ج.م" className={Input} /></div>
                <div><Lbl htmlFor="c-pre">Price / entry note (English, optional)</Lbl><input id="c-pre" name="priceEn" defaultValue={c.price_note?.en ?? ''} placeholder="e.g. Free entry · dinner EGP 300" className={Input} /></div>
              </div>
            </Card>
            <Card title="Ticket price & Payment">
              <div className="grid gap-3 text-sm">
                <div>
                  <Lbl>Price mode</Lbl>
                  <div className="mt-1 flex flex-wrap gap-4">
                    <label className="flex items-center gap-2"><input type="radio" name="priceMode" value="free" defaultChecked={(c.price_mode ?? 'free') === 'free'} /> Free</label>
                    <label className="flex items-center gap-2"><input type="radio" name="priceMode" value="pwyw" defaultChecked={c.price_mode === 'pwyw'} /> Pay what you want (the guest writes the amount)</label>
                    <label className="flex items-center gap-2"><input type="radio" name="priceMode" value="fixed" defaultChecked={c.price_mode === 'fixed'} /> Fixed price</label>
                  </div>
                </div>
                <div>
                  <Lbl htmlFor="c-pr">Price per ticket, EGP (fixed price; for pay what you want it is the suggested amount)</Lbl>
                  <input id="c-pr" name="price" type="number" min={0} step="any" defaultValue={c.price_cents ? c.price_cents / 100 : ''} className={Input} dir="ltr" />
                </div>

                <div className="border-t border-cocoa-100 pt-3">
                  <Lbl>Payment methods shown to guests</Lbl>
                  <div className="mt-1 space-y-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="payMethods" value="cash" defaultChecked={(c.pay_methods ?? ['cash']).includes('cash')} />
                      <span><b>Pay cash at event / reception</b> (كاش عند الحضور في الفعالية أو الاستقبال)</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="payMethods" value="instapay" defaultChecked={(c.pay_methods ?? []).includes('instapay')} />
                      <span><b>InstaPay</b> (تحويل إنستاباي وإرفاق إيصال الدفع)</span>
                    </label>
                  </div>
                </div>

                <div className="rounded-xl border border-cocoa-200 bg-cocoa-50/70 p-3 space-y-3">
                  <p className="font-semibold text-cocoa-900 flex items-center gap-2">
                    <span>📱 Partner InstaPay details (بيانات إنستاباي للشريك)</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    If this event is on the roof or with an external partner (e.g. Solo Travel), write their InstaPay details here so guests transfer directly to them! Empty = Villa Layla’s default account.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Lbl htmlFor="c-ipa">InstaPay username / IPA (عنوان الدفع)</Lbl>
                      <input id="c-ipa" name="partnerInstapayAddress" dir="ltr" defaultValue={c.partner_instapay?.address ?? ''} placeholder="e.g. solotravel@instapay" className={Input} />
                    </div>
                    <div>
                      <Lbl htmlFor="c-ipn">Account holder name (اسم صاحب الحساب)</Lbl>
                      <input id="c-ipn" name="partnerInstapayName" defaultValue={c.partner_instapay?.name ?? ''} placeholder="e.g. Solo Travel / أحمد محمد" className={Input} />
                    </div>
                    <div>
                      <Lbl htmlFor="c-ipp">Phone number (رقم الموبايل)</Lbl>
                      <input id="c-ipp" name="partnerInstapayPhone" dir="ltr" defaultValue={c.partner_instapay?.phone ?? ''} placeholder="+20 1xx xxx xxxx" className={Input} />
                    </div>
                    <div>
                      <Lbl htmlFor="c-ipl">Direct InstaPay link (رابط الدفع إن وُجد)</Lbl>
                      <input id="c-ipl" name="partnerInstapayLink" dir="ltr" defaultValue={c.partner_instapay?.link ?? ''} placeholder="https://ipn.eg/..." className={Input} />
                    </div>
                  </div>
                </div>
              </div>
            </Card>
            <input type="hidden" name="ef_present" value="1" />
            <Card title="Cost & villa guests (like a normal event)">
              <div><Lbl htmlFor="c-cost">Our cost per attendee (EGP, only seen here)</Lbl><input id="c-cost" name="cost" type="number" min={0} step="0.01" defaultValue={money(c.cost_cents)} className={Input} /></div>
              {c.price_mode === 'fixed' && c.price_cents ? <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Profit per ticket: <b>EGP {((c.price_cents - (c.cost_cents ?? 0)) / 100).toLocaleString('en-US')}</b>{c.capacity ? <> · full house: <b>EGP {(((c.price_cents - (c.cost_cents ?? 0)) * c.capacity) / 100).toLocaleString('en-US')}</b></> : null}</p> : null}
              <fieldset className="mt-4 rounded-xl border border-cocoa-200 p-3">
                <legend className="px-1 text-sm font-semibold text-cocoa-800">Villa guests (staying at the hostel)</legend>
                <div className="space-y-2 text-sm">
                  <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="none" defaultChecked={(c.guest_mode ?? 'none') === 'none'} className="mt-1" /> <span><b>No villa-guest option</b> · everyone pays the ticket price</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="fixed" defaultChecked={c.guest_mode === 'fixed'} className="mt-1" /> <span><b>A fixed price</b> for villa guests:</span></label>
                  <div className="ps-6"><input name="guestPrice" type="number" min={0} step="0.01" placeholder="Price per villa guest (EGP)" defaultValue={money(c.guest_price_cents)} className={Input} /></div>
                  <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="percent" defaultChecked={c.guest_mode === 'percent'} className="mt-1" /> <span><b>A discount</b> off the ticket price, in % (fixed-price tickets):</span></label>
                  <div className="ps-6"><input name="guestPct" type="number" min={1} max={100} step="1" placeholder="e.g. 30 (%)" defaultValue={c.guest_discount_pct ?? ''} className={Input} /></div>
                  <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="free" defaultChecked={c.guest_mode === 'free'} className="mt-1" /> <span><b>Free</b> for villa guests</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="pwyw" defaultChecked={c.guest_mode === 'pwyw'} className="mt-1" /> <span><b>Pay what you want</b> for villa guests</span></label>
                </div>
                <p className="mt-2 text-xs text-slate-500">The ticket form then shows «I’m staying at Villa Layla».</p>
              </fieldset>
              <fieldset className="mt-4 rounded-xl border border-cocoa-200 p-3">
                <legend className="px-1 text-sm font-semibold text-cocoa-800">Partner / Community discount (Others)</legend>
                <div>
                  <Lbl htmlFor="c-comm-name">Community / Group name</Lbl>
                  <input id="c-comm-name" name="communityName" type="text" placeholder="e.g. Solo Travels Community, Casa Laila Hostel..." defaultValue={c.community_name ?? ''} className={Input} />
                  <p className="mt-1 text-xs text-slate-500">The ticket form will show «I’m with &lt;Community Name&gt;».</p>
                </div>
                <div className="mt-3 space-y-2 text-sm">
                  <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="none" defaultChecked={(c.community_mode ?? 'none') === 'none'} className="mt-1" /> <span><b>No community discount</b> · everyone pays the ticket price</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="fixed" defaultChecked={c.community_mode === 'fixed'} className="mt-1" /> <span><b>A fixed price</b> for community members:</span></label>
                  <div className="ps-6"><input name="communityPrice" type="number" min={0} step="0.01" placeholder="Price for community members (EGP)" defaultValue={money(c.community_price_cents)} className={Input} /></div>
                  <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="percent" defaultChecked={c.community_mode === 'percent'} className="mt-1" /> <span><b>A discount</b> off the ticket price, in % (fixed-price tickets):</span></label>
                  <div className="ps-6"><input name="communityPct" type="number" min={1} max={100} step="1" placeholder="e.g. 20 (%)" defaultValue={c.community_discount_pct ?? ''} className={Input} /></div>
                  <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="free" defaultChecked={c.community_mode === 'free'} className="mt-1" /> <span><b>Free</b> for community members</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="pwyw" defaultChecked={c.community_mode === 'pwyw'} className="mt-1" /> <span><b>Pay what you want</b> for community members</span></label>
                </div>
              </fieldset>
            </Card>
            <Card title="Dinner add-on">
              <Lbl htmlFor="c-din">Dinner price per person (EGP), empty = no dinner add-on</Lbl>
              <input id="c-din" name="dinner" type="number" min={1} step="0.01" defaultValue={money(c.dinner_cents)} className={Input} />
              <p className="mt-1 text-xs text-slate-500">The guest ticks «Home-cooked dinner by the pool»: total = (ticket + dinner) × people. It follows the weekly menu (a day switched off there can’t be booked).</p>
            </Card>
            <Card title="Add another event the same day">
              {others.length === 0 ? <p className="text-sm text-slate-500">No events yet.</p> : (
                <div className="space-y-2 text-sm">
                  <p className="text-xs text-slate-500">Ticked events that also happen on this collab’s date are offered on the ticket form; their seats are booked too.</p>
                  {others.map((o: any) => (
                    <label key={o.id} className="flex items-center gap-2"><input type="checkbox" name="addonEvents" value={o.id} defaultChecked={(c.addon_event_ids ?? []).includes(o.id)} /> {tr(o.title, 'en')} <span className="text-xs text-slate-500">· EGP {Number(o.price_cents) / 100}</span></label>
                  ))}
                </div>
              )}
            </Card>
            <Card title="Choices on the ticket form (meals / ticket types)">
              <OptionsEditor initial={(c.options ?? []) as any} />
              <p className="mt-2 text-xs text-slate-500">The guest must pick one of the shown choices; it shows on the tickets list, the Excel and the e-mail.</p>
            </Card>
            <Card title="Meal shown on the page & what’s included">
              <select name="menuKind" defaultValue={c.menu_kind ?? ''} className={Input}>
                <option value="">Automatic (dinner menu when there is a dinner add-on)</option>
                <option value="dinner">Weekly dinner menu</option>
                <option value="breakfast">Weekly breakfast menu</option>
                <option value="none">No menu</option>
              </select>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div><Lbl htmlFor="c-inen">What’s included (English, one per line)</Lbl><textarea id="c-inen" name="includesEn" rows={4} defaultValue={(c.includes?.en ?? []).join('\n')} className={Input} /></div>
                <div><Lbl htmlFor="c-inar">ما يتضمنه الحجز (عربي، سطر لكل بند)</Lbl><textarea id="c-inar" name="includesAr" rows={4} dir="rtl" defaultValue={(c.includes?.ar ?? []).join('\n')} className={Input} /></div>
              </div>
            </Card>
            <Card title="Where people get tickets">
              <div className="grid gap-2 text-sm">
                <label className="flex items-start gap-2"><input type="radio" name="signupMode" value="here" className="mt-1" defaultChecked={(c.signup_mode ?? 'here') === 'here'} /> <span><b>On our page</b> · the ticket form below; the list is here in the dashboard</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="signupMode" value="link" className="mt-1" defaultChecked={c.signup_mode === 'link'} /> <span><b>On another link</b> · e.g. the partner’s own form or ticket site. The page shows a «Get your ticket» button to it instead of our form</span></label>
                <div><Lbl htmlFor="c-su">Ticket link (for «On another link»)</Lbl><input id="c-su" name="signupUrl" dir="ltr" defaultValue={c.signup_url ?? ''} placeholder="https://forms.gle/… or https://tickets…" className={Input} /></div>
              </div>
            </Card>
            <Card title="WhatsApp group">
              <Lbl htmlFor="c-wg">Group invite link (optional)</Lbl>
              <input id="c-wg" name="waGroup" dir="ltr" defaultValue={c.whatsapp_group ?? ''} placeholder="https://chat.whatsapp.com/…" className={Input} />
              <p className="mt-1 text-xs text-slate-500">Shown on the page as «Join the event’s WhatsApp group». Empty = the Villa Layla community is shown instead.</p>
            </Card>
            <Card title="Ticket form">
              <div className="grid gap-3 text-sm">
                <div><Lbl htmlFor="c-cap">Places (people), empty = no limit</Lbl><input id="c-cap" name="capacity" type="number" min={1} defaultValue={c.capacity ?? ''} className={Input} /></div>
                <label className="flex items-center gap-2"><input type="checkbox" name="askEmail" defaultChecked={!!c.ask_email} /> Ask for e-mail too</label>
                <p className="text-xs text-slate-500">The form always asks name, phone and how many people (up to 10). The same phone twice updates the first sign-up.</p>
                <div>
                  <Lbl htmlFor="c-ne">Send every sign-up to these e-mails</Lbl>
                  <textarea id="c-ne" name="notifyEmails" rows={3} dir="ltr" defaultValue={(c.notify_emails ?? []).join('\n')} className={Input} placeholder={'you@villalaylahostel.com\npartner@example.com'} />
                  <p className="mt-1 text-xs text-slate-500">One per line (yours and the partner’s). Each new or changed sign-up is e-mailed to all of them. Leave empty for none.</p>
                </div>
              </div>
            </Card>
            <Card title="Look">
              <div className="grid gap-3 text-sm">
                <div className="flex items-center gap-3"><Lbl htmlFor="c-ac">Colour of the page</Lbl><input id="c-ac" name="accent" type="color" defaultValue={c.accent ?? '#D29A45'} className="h-10 w-16 rounded border border-cocoa-200" /></div>
                <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={c.active !== false} /> Page is live (people can see it and sign up)</label>
              </div>
            </Card>
            <button className={Btn + ' w-full py-3 text-base'}><Icon name="check" size={18} /> {isNew ? 'Create the page' : 'Save changes'}</button>
            <UploadGuard />
          </div>
        </form>
      )}

      {!isNew && (
        <Card title={`Tickets · ${people} booked`} className="mt-6" id="list">
          <div className="mb-3 flex flex-wrap gap-2">
            <a href={`/api/dashboard/collab-csv?id=${c.id}`} className={BtnGhost}><Icon name="download" size={16} /> Download the list (Excel / CSV)</a>
          </div>
          {rsvps.length === 0 ? <Empty>{c.signup_mode === 'link' ? 'Tickets for this event are taken on the other link, so the list is there.' : 'Nobody signed up yet. Share the link on your stories.'}</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-slate-600"><tr><th className="py-2">Name</th><th>Phone</th><th>Tickets</th>{c.price_mode !== 'free' && <th>To pay</th>}<th>Payment</th><th>Answers / note</th><th>Booked</th><th /></tr></thead>
              <tbody>{rsvps.map((r) => (
                <tr key={r.id} className={`border-t border-slate-100 ${r.status !== 'going' ? 'opacity-50' : ''}`}>
                  <td className="py-2"><b>{r.full_name}</b>{r.instagram && <div className="text-xs text-slate-500">@{r.instagram}</div>}{r.email && <div className="text-xs text-slate-500">{r.email}</div>}</td>
                  <td><a className="underline" href={`https://wa.me/${String(r.phone).replace(/\D/g, '')}`} target="_blank" rel="noopener" dir="ltr">{r.phone}</a>
                    {c.cancelled_at && r.status === 'cancelled' && c.cancel_message && (String(r.cancel_notified ?? '').includes('wa')
                      ? <div className="text-[11px] font-semibold text-emerald-700">Told on WhatsApp ✓</div>
                      : <div><a className="mt-1 inline-block rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white" target="_blank" rel="noopener" href={`https://wa.me/${String(r.phone).replace(/\D/g, '')}?text=${encodeURIComponent(c.cancel_message.replace(/\{name\}/g, String(r.full_name).split(/\s+/)[0]))}`}>Send cancellation</a>{String(r.cancel_notified ?? '').includes('email') && <span className="ms-1 text-[11px] text-slate-500">e-mailed ✓</span>}</div>)}
                  </td>
                  <td className="tabular-nums">{r.people}{r.option_key && <div className="text-[11px] text-slate-500">{(c.options ?? []).find((o) => o.key === r.option_key)?.en ?? r.option_key}</div>}{r.dinner && <div className="text-[11px] text-amber-700">+ dinner</div>}{r.is_hotel_guest && <div className="text-[11px] text-sky-700">villa guest</div>}{r.is_community_guest && <div className="text-[11px] text-purple-700">{c.community_name || 'community'}</div>}</td>
                  {c.price_mode !== 'free' && <td className="text-xs">{ticketMoney(r, c as Collab)}</td>}
                  <td className="text-xs whitespace-nowrap">
                    {r.pay_method === 'instapay' ? (
                      <div className="space-y-1">
                        <Pill tone="blue">InstaPay</Pill>
                        {r.proof_url ? (
                          <a href={r.proof_url} target="_blank" rel="noopener noreferrer" className="block text-cocoa-800 underline font-semibold hover:text-cocoa-900">
                            View receipt ↗
                          </a>
                        ) : (
                          <span className="block text-[11px] text-slate-400">No receipt</span>
                        )}
                      </div>
                    ) : (
                      <Pill tone="amber">Cash</Pill>
                    )}
                  </td>
                  <td className="max-w-xs text-xs text-slate-600">
                    {(c.questions ?? []).filter((qn) => answerText(r, qn)).map((qn) => <div key={qn.id}><b>{qn.label.en || qn.label.ar}:</b> {answerText(r, qn)}</div>)}
                    {r.note && <div>{r.note}</div>}
                  </td>
                  <td className="text-xs text-slate-500">{dt(r.created_at)}</td>
                  <td className="whitespace-nowrap py-2 text-right">
                    {r.checked_in_at ? <Pill tone="green">Arrived</Pill> : null}
                    <form action={collabRsvpAction} className="inline"><input type="hidden" name="id" value={r.id} />
                      {r.status === 'going' && !r.checked_in_at && <button name="op" value="checkin" className={BtnGhost + ' ms-1 px-2 py-1 text-xs'}>Arrived</button>}
                      {r.status === 'going' && <button name="op" value="cancel" className={BtnGhost + ' ms-1 px-2 py-1 text-xs text-red-700'}>Cancel</button>}
                      {r.status !== 'going' && <button name="op" value="restore" className={BtnGhost + ' ms-1 px-2 py-1 text-xs'}>Restore</button>}
                    </form>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {!isNew && canEdit && (c.cancelled_at ? (
        <Card title="This event is cancelled" className="mt-6">
          <form action={collabUncancelAction} className="flex flex-wrap items-center gap-3 text-sm">
            <input type="hidden" name="id" value={c.id} />
            <p className="text-slate-700">The page says it is cancelled and takes no tickets. Message sent: <i>{c.cancel_message}</i></p>
            <button className={BtnGhost}>Put the event back on</button>
          </form>
        </Card>
      ) : (
        <Card title="Cancel this event" className="mt-6">
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-red-800">Cancel the event and message everyone who booked ({rsvps.filter((r) => r.status === 'going').length} ticket(s))</summary>
            <form action={collabCancelAction} className="mt-3 grid gap-3">
              <input type="hidden" name="id" value={c.id} />
              <p className="text-xs text-slate-600"><b>{'{name}'}</b> = each person’s first name. Sent on WhatsApp (when the WhatsApp API is set up) and by e-mail to those who gave one; for the rest a green «Send cancellation» button with this message appears in the list. The page shows «Cancelled» and leaves the events list.</p>
              <textarea name="message" rows={5} className={InputLg} defaultValue={`Hi {name}, we are sorry: ${c.title?.en || c.title?.ar || 'the event'}${c.event_date ? ` on ${c.event_date}` : ''} is cancelled. If you paid, you will get your money back. Reply here with any question.\nVilla Layla & ${c.partner_name ?? ''}`} />
              <button className="justify-self-start rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">Cancel the event and send</button>
            </form>
          </details>
        </Card>
      ))}

      {!isNew && canEdit && (
        <Card title="Make a copy for another date" className="mt-6">
          <form action={collabCloneAction} className="flex flex-wrap items-end gap-3 text-sm">
            <input type="hidden" name="id" value={c.id} />
            <div><Lbl htmlFor="cl-d">New date</Lbl><input id="cl-d" name="date" type="date" required className={Input} /></div>
            <button className={Btn}><Icon name="plus" size={16} /> Copy this event</button>
            <p className="basis-full text-xs text-slate-500">Everything is copied (partner, text, photos, meals, questions, price, e-mails) except the tickets. The copy is saved hidden, so you can check it and then tick «Page is live».</p>
          </form>
        </Card>
      )}

      {!isNew && canEdit && (
        <form action={collabDeleteAction} className="mt-6"><input type="hidden" name="id" value={c.id} />
          <ConfirmButton className={BtnDanger} message="Delete this collab event and its sign-up list? This can’t be undone.">Delete this collab event</ConfirmButton></form>
      )}
    </>
  );
}
