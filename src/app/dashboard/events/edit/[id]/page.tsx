import { EventFormEnhancer } from './form-enhancer';
import { ConfirmButton } from '@/components/ConfirmButton';
import { deleteEventAction, cancelEventDayAction } from '../../actions';
import { MealsEditor } from '../../../collabs/[id]/meal-slot';
import { VideoCover } from '../../../collabs/[id]/video-cover';
import { RegularVideo } from '../../../collabs/[id]/regular-video';
import { menuChoices } from '@/services/weekly-menu';
import { upcomingDates } from '@/lib/event-dates';
import { getWallets, walletOn } from '@/services/wallets';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { PageHeader, Card, Flash, fmt, Btn, BtnGhost, Input, Lbl } from '@/components/dash';
import { Icon } from '@/components/icons';
import { EVENT_COLS, tr, hiddenReason, eventMedia } from '@/services/events';
import { eventSave, eventCloneAction } from '../../../pms-actions';
import { QuestionsEditor } from '../../../collabs/[id]/questions-editor';
import { EventMediaManager } from '@/components/event-media-manager';
import { PartnersEditor } from './partners-editor';
import { RichTextarea } from '@/components/rich-textarea';

import { MapPicker } from './map-picker';
import { ImageInput, UploadGuard } from '@/components/image-input';
import { OptionsEditor } from './options-editor';

export const dynamic = 'force-dynamic';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default async function EditEvent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser('events.manage');
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === 'new';
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const e: any = isNew ? { kind: sp.kind === 'day_use' ? 'day_use' : 'event', recurrence: 'once', weekdays: [], pay_methods: ['paymob', 'instapay', 'cash'], active: true, start_time: '19:00', end_time: '22:00', includes: [] }
    : (await q<any>(`SELECT ${EVENT_COLS} FROM events WHERE id=$1`, [id]))[0];
  if (!e) notFound();
  const v = (n: number | null | undefined) => (n == null ? '' : Number(n) / 100);
  const media = isNew ? [] : await eventMedia(e.id);
  const others = await q<any>(`SELECT id, title, price_cents, recurrence, weekdays, once_date FROM events WHERE active AND ($1::uuid IS NULL OR id <> $1::uuid) ORDER BY sort_order, slug LIMIT 40`, [isNew ? null : e.id]);
  const why = isNew ? null : hiddenReason(e);
  const profitPer = Number(e.price_cents ?? 0) - Number(e.cost_per_attendee_cents ?? 0);
  const choices = await menuChoices();
  const wallets = await getWallets();
  const meals = (e.meals ?? []).map((m: any) => ({ ...m, title: m.title ?? {}, points: m.points ?? {}, img: m.img ?? null, from: m.from ?? null, price_cents: m.price_cents ?? null }));
  const nextDates = isNew ? [] : upcomingDates(e, 30, new Date()).filter((d) => !(e.closed_dates ?? []).includes(d));

  return (
    <>
      <PageHeader title={isNew ? (e.kind === 'day_use' ? 'New day-use package' : 'New event') : tr(e.title, 'en')} sub="Saving publishes it on the website right away (if active). Bookings stop automatically when capacity is reached.">
        <Link href="/dashboard/events" className={BtnGhost}><Icon name="chevron-left" size={16} /> Events</Link>
        {!isNew && <Link href={`/dashboard/events/edit/${e.id}/invite`} className={BtnGhost}><Icon name="message-square" size={16} /> Invite people · دعوة بالإيميل</Link>}
        {!isNew && <a href={`/ar/events/${e.slug}${e.active ? '' : '?preview=1'}`} target="_blank" rel="noopener" className={Btn}><Icon name="external-link" size={16} /> {e.active ? 'View page · شوف الصفحة' : 'Preview (hidden) · معاينة'}</a>}
      </PageHeader>
      <Flash sp={sp} />
      <EventFormEnhancer eventId={id} isNew={isNew} />
      {why && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950"><b>Not on the website right now:</b> {why}.</p>}
      <form action={eventSave} className="grid gap-5 xl:grid-cols-3">
        {!isNew && <input type="hidden" name="id" value={e.id} />}
        <input type="hidden" name="co_present" value="1" />
        <div className="space-y-5 xl:col-span-2">
          <Card title="Details · تفاصيل الفعالية">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Lbl htmlFor="e-k">Type · النوع</Lbl>
                <select id="e-k" name="kind" defaultValue={e.kind} className={Input}><option value="event">Event (party, night, workshop)</option><option value="day_use">Day-use (pool day, day pass)</option></select></div>
              <div><Lbl htmlFor="e-act">Website visibility · حالة الظهور على الموقع</Lbl>
                <select id="e-act" name="activeSelect" defaultValue={!e.active ? '0' : e.coming_soon ? 'soon' : '1'} className={Input}>
                  <option value="1">🟢 Publish · ظاهر على الموقع</option>
                  <option value="soon">⏳ Coming Soon · قريبًا (الكفر من برا وكلمة «قريبًا» بس)</option>
                  <option value="0">🟡 Hide · مخفي كمسودة</option>
                </select>
                <p className="mt-1 text-xs text-slate-500">Coming Soon: the website shows only the outside cover, the date and a «Coming Soon» badge. No price or details, the page can’t be opened and nobody can book. You can still open it with Preview.</p></div>
              <div><Lbl htmlFor="e-te">Title (English) · اسم الفعالية بالإنجليزي <span className="text-red-600">*</span></Lbl><input id="e-te" name="titleEn" required defaultValue={e.title?.en ?? ''} className={Input} /></div>
              <div><Lbl htmlFor="e-ta">Title (Arabic) · اسم الفعالية بالعربي</Lbl><input id="e-ta" name="titleAr" dir="rtl" defaultValue={e.title?.ar ?? ''} className={Input} /></div>
              <div><Lbl htmlFor="e-se">Short summary (English) · نبذة قصيرة بالإنجليزي</Lbl><input id="e-se" name="summaryEn" defaultValue={e.summary?.en ?? ''} className={Input} /></div>
              <div><Lbl htmlFor="e-sa">Short summary (Arabic) · نبذة قصيرة بالعربي</Lbl><input id="e-sa" name="summaryAr" dir="rtl" defaultValue={e.summary?.ar ?? ''} className={Input} /></div>
              <div className="sm:col-span-2"><Lbl htmlFor="e-de">Description (English) · تفاصيل الفعالية بالإنجليزي</Lbl><RichTextarea id="e-de" name="descriptionEn" defaultValue={e.description?.en ?? ''} placeholder="What the event is, what happens, what to bring…" /></div>
              <div className="sm:col-span-2"><Lbl htmlFor="e-da">Description (Arabic) · تفاصيل الفعالية بالعربي</Lbl><RichTextarea id="e-da" name="descriptionAr" dir="rtl" defaultValue={e.description?.ar ?? ''} placeholder="الإيفنت عن إيه، هيحصل فيه إيه، تجيب معاك إيه…" /></div>
            </div>
          </Card>

          <Card title="Covers & videos · الكفرات والفيديوهات" className="border-2 border-cocoa-200">
            <input type="hidden" name="covers_present" value="1" />
            <div className="grid gap-5 md:grid-cols-2">
              <div className="grid content-start gap-2">
                <p className="text-sm font-semibold text-cocoa-800">Outside cover · الكفر من برا</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.image ? <img src={e.image} alt="" className="aspect-video w-full rounded-lg border border-cocoa-200 object-cover" /> : <span className="grid aspect-video w-full place-items-center rounded-lg bg-cocoa-50 text-xs text-slate-500">No outside cover yet</span>}
                <ImageInput name="image" max={2400} className="block w-full text-sm" label="Upload image" />
                <p className="text-xs text-slate-500">The photo on the event card (home page, events list, calendar) and in shared links (WhatsApp, Instagram, e-mails). Wide (16:9) looks best.</p>
                <div><Lbl htmlFor="e-iu">Or image URL</Lbl><input id="e-iu" name="imageUrl" dir="ltr" defaultValue={e.has_upload ? '' : e.image ?? ''} className={Input} /></div>
              </div>
              <div className="grid content-start gap-2">
                <p className="text-sm font-semibold text-cocoa-800">Inside cover · الكفر من جوا</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.inner_cover ? <img src={e.inner_cover} alt="" className="aspect-video w-full rounded-lg border border-cocoa-200 object-cover" /> : <span className="grid aspect-video w-full place-items-center rounded-lg bg-cocoa-50 px-3 text-center text-xs text-slate-500">No inside cover · the page uses its top photos, else the outside cover</span>}
                <ImageInput name="innerCover" max={2400} className="block w-full text-sm" label="Upload inside cover" />
                <p className="text-xs text-slate-500">The big photo at the top of the event page, behind the title.</p>
                {e.inner_cover && <label className="flex items-center gap-2 text-sm text-red-700"><input type="checkbox" name="removeInnerCover" /> Remove</label>}
              </div>
              <div className="md:col-span-2"><VideoCover current={e.cover_video ?? null} /></div>
              <div className="md:col-span-2 border-t border-cocoa-100 pt-4"><RegularVideo current={e.regular_video ?? null} /></div>
              <div className="md:col-span-2 border-t border-cocoa-100 pt-4">
                <p className="mb-2 text-sm font-semibold text-cocoa-800">Photos · صور من أجواء الفعالية</p>
                {(e.photos ?? []).length > 0 && (
                  <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {(e.photos as string[]).map((p) => (
                      <label key={p} className="relative block overflow-hidden rounded-lg border border-cocoa-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p} alt="" className="aspect-square w-full object-cover" />
                        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-white/90 px-2 py-1 text-xs"><input type="checkbox" name="keepPhoto" value={p} defaultChecked /> keep</span>
                      </label>
                    ))}
                  </div>
                )}
                <ImageInput name="photos" multiple className={Input} label="Add photos" />
                <p className="mt-1 text-xs text-slate-500">Shown on the page as swipeable cards under the description. Untick «keep» to remove one. You can pick several at once.</p>
              </div>
            </div>
          </Card>

          <Card title="Partners · الشركاء (collab event)" className="border-2 border-violet-200">
            <p className="mb-3 text-xs text-slate-500">A collab event is a normal event with partners. Their logos and names show next to ours on the event page, and the event gets a «Collaboration» badge on the website and in the calendar.</p>
            <PartnersEditor initial={(e.partners ?? []) as any} />
          </Card>

          <Card title="What’s included · السعر بيشمل" className="border-2 border-cocoa-200">
            <p className="mb-3 text-xs text-slate-500">One thing per line (e.g. Pool access · Towel · Welcome drink). Shown on the event page under «Your ticket includes» with a ✓. Leave Arabic empty to use the English.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Lbl htmlFor="e-in">Included (English)</Lbl><textarea id="e-in" name="includes" rows={5} defaultValue={(e.includes ?? []).map((x: any) => x.en).join('\n')} placeholder={'Pool access\nTowel\nWelcome drink'} className={Input} /></div>
              <div><Lbl htmlFor="e-ina">السعر بيشمل (عربي)</Lbl><textarea id="e-ina" name="includesAr" rows={5} dir="rtl" defaultValue={(e.includes ?? []).map((x: any) => x.ar ?? '').join('\n')} placeholder={'دخول البيسين\nفوطة\nمشروب ترحيب'} className={Input} /></div>
            </div>
          </Card>

          <Card title="Date & time · الموعد والتاريخ" className="border-2 border-cocoa-200">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><Lbl htmlFor="e-r">Repeats · نظام التكرار</Lbl>
                <select id="e-r" name="recurrence" defaultValue={e.recurrence} className={Input}>
                  <option value="once">One date (تاريخ محدد لمرة واحدة)</option>
                  <option value="weekly">Weekly (يتكرر أسبوعياً في أيام محددة)</option>
                  <option value="daily">Every day (يتكرر يومياً)</option>
                </select></div>
              <div id="date-once-container" className="sm:col-span-2 rounded-xl bg-amber-50/70 p-3 border border-amber-200">
                <Lbl htmlFor="e-od">
                  Event date · تاريخ الفعالية <span className="text-red-600 font-extrabold text-base">*</span>
                </Lbl>
                <input id="e-od" name="onceDate" type="date" defaultValue={e.once_date ?? ''} className={Input + ' font-semibold bg-white'} />
                <p className="mt-1 text-xs text-amber-800">مطلوب: حدد اليوم الذي ستقام فيه هذه الفعالية</p>
              </div>
              <div><Lbl htmlFor="e-st">Starts · وقت البداية <span className="text-red-600">*</span></Lbl><input id="e-st" name="startTime" type="time" required defaultValue={e.start_time} className={Input} /></div>
              <div><Lbl htmlFor="e-et">Ends · وقت الانتهاء <span className="text-red-600">*</span></Lbl><input id="e-et" name="endTime" type="time" required defaultValue={e.end_time} className={Input} /></div>
              <div><Lbl htmlFor="e-end">Repeat until (optional) · يستمر حتى تاريخ</Lbl><input id="e-end" name="endsOn" type="date" defaultValue={e.ends_on ?? ''} className={Input} /></div>
            </div>
            <fieldset id="date-weekdays-container" className="mt-3 rounded-xl bg-slate-50 p-3 border border-slate-200">
              <legend className="mb-1 text-sm font-semibold text-slate-800">Weekdays (weekly) · اختر أيام الأسبوع <span className="text-red-600">*</span></legend>
              <div className="flex flex-wrap gap-2">{WD.map((d, i) => (
                <label key={d} className="flex items-center gap-1.5 rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm has-[:checked]:border-cocoa-800 has-[:checked]:bg-cocoa-800 has-[:checked]:text-white cursor-pointer">
                  <input type="checkbox" name="weekdays" value={i} defaultChecked={(e.weekdays ?? []).includes(i)} className="sr-only" />{d}</label>))}</div>
            </fieldset>
          </Card>

          <Card title="Meals of the night (optional) · وجبات الليلة">
            <input type="hidden" name="meals_present" value="1" />
            <p className="mb-3 text-xs text-slate-500">Pick a meal from Villa Layla’s weekly menu, or add a meal of its own (photo, name, up to 6 points, optional price). Shown on the event page under «On the menu». Empty slots are skipped.</p>
            <MealsEditor initial={meals} choices={choices} />
          </Card>

          <Card title="Extra questions on the booking form (optional) · أسئلة زيادة">
            <p className="mb-3 text-xs text-slate-500">Asked after name, phone and e-mail. Type: a written answer, one choice, or several choices. Choices one per line; Arabic and English lines in the same order. The answers show on each booking, in Excel and in the e-mails.</p>
            <QuestionsEditor initial={e.questions ?? []} />
          </Card>

          <Card title="Event page look, videos & meal photos · مظهر الصفحة وصور الوجبات والفيديوهات" className="scroll-mt-6" id="media">
            <EventMediaManager eventId={isNew ? null : e.id} items={media.map((m) => ({ id: m.id, kind: m.kind, src: m.src, external: m.external, orientation: m.orientation, size: m.size, mime: m.mime }))} />
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Cost & capacity · التكلفة والأماكن">
            <div className="grid grid-cols-2 gap-3">
              <div><Lbl htmlFor="e-c">Cost per attendee (EGP)</Lbl><input id="e-c" name="cost" type="number" min={0} step="0.01" defaultValue={v(e.cost_per_attendee_cents)} className={Input} /></div>
              <div><Lbl htmlFor="e-cap">Capacity per date</Lbl><input id="e-cap" name="capacity" type="number" min={1} placeholder="Unlimited" defaultValue={e.capacity ?? ''} className={Input} /></div>
            </div>
            <fieldset className="mt-4 rounded-xl border border-cocoa-200 p-3">
              <legend className="px-1 text-sm font-semibold text-cocoa-800">Villa guests (staying at the hostel)</legend>
              <p className="mb-2 text-xs text-slate-500">Shown in the price on the event page and card, next to the visitor price.</p>
              <div className="space-y-2 text-sm">
                <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="pwyw" defaultChecked={(e.guest_mode ?? 'pwyw') === 'pwyw'} className="mt-1" /> <span><b>Pay what you want</b> · the booking form shows «I’m staying at Villa Layla» and they write what they’ll pay, at the villa</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="fixed" defaultChecked={e.guest_mode === 'fixed'} className="mt-1" /> <span><b>A fixed price</b> for villa guests, paid at the villa:</span></label>
                <div className="ps-6"><input name="guestPrice" type="number" min={0} step="0.01" placeholder="Price per villa guest (EGP)" defaultValue={v(e.guest_price_cents)} className={Input} /></div>
                <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="free" defaultChecked={e.guest_mode === 'free'} className="mt-1" /> <span><b>Free</b> for villa guests</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="percent" defaultChecked={e.guest_mode === 'percent'} className="mt-1" /> <span><b>A discount</b> off the visitor price, in %:</span></label>
                <div className="ps-6"><input name="guestPct" type="number" min={1} max={100} step="1" placeholder="e.g. 30 (%)" defaultValue={e.guest_discount_pct ?? ''} className={Input} /></div>
                <label className="flex items-start gap-2"><input type="radio" name="guestMode" value="none" defaultChecked={e.guest_mode === 'none'} className="mt-1" /> <span><b>No villa-guest option</b> · everyone books at the normal price</span></label>
              </div>
            </fieldset>
            <fieldset className="mt-4 rounded-xl border border-cocoa-200 p-3">
              <legend className="px-1 text-sm font-semibold text-cocoa-800">Partner / Community discount (Others)</legend>
              <div>
                <Lbl htmlFor="e-comm-name">Community / Group name</Lbl>
                <input id="e-comm-name" name="communityName" type="text" placeholder="e.g. Solo Travels Community, Casa Laila Hostel..." defaultValue={e.community_name ?? ''} className={Input} />
                <p className="mt-1 text-xs text-slate-500">The booking form will show «I’m with &lt;Community Name&gt;».</p>
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="none" defaultChecked={(e.community_mode ?? 'none') === 'none'} className="mt-1" /> <span><b>No community discount</b> · everyone pays the regular ticket price</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="fixed" defaultChecked={e.community_mode === 'fixed'} className="mt-1" /> <span><b>A fixed price</b> for community members:</span></label>
                <div className="ps-6"><input name="communityPrice" type="number" min={0} step="0.01" placeholder="Price for community members (EGP)" defaultValue={v(e.community_price_cents)} className={Input} /></div>
                <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="percent" defaultChecked={e.community_mode === 'percent'} className="mt-1" /> <span><b>A discount</b> off the visitor price, in %:</span></label>
                <div className="ps-6"><input name="communityPct" type="number" min={1} max={100} step="1" placeholder="e.g. 20 (%)" defaultValue={e.community_discount_pct ?? ''} className={Input} /></div>
                <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="free" defaultChecked={e.community_mode === 'free'} className="mt-1" /> <span><b>Free</b> for community members</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="communityMode" value="pwyw" defaultChecked={e.community_mode === 'pwyw'} className="mt-1" /> <span><b>Pay what you want</b> for community members</span></label>
              </div>
            </fieldset>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div><Lbl htmlFor="e-pna">Price / entry note (Arabic, optional)</Lbl><input id="e-pna" name="priceNoteAr" dir="rtl" defaultValue={e.price_note?.ar ?? ''} placeholder="مثال: الدخول مجاني · العشا 300 ج.م" className={Input} /></div>
              <div><Lbl htmlFor="e-pne">Price / entry note (English, optional)</Lbl><input id="e-pne" name="priceNoteEn" defaultValue={e.price_note?.en ?? ''} placeholder="e.g. Free entry · dinner EGP 300" className={Input} /></div>
            </div>
            {!isNew && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Profit per ticket: <b>{fmt(profitPer)}</b>{e.capacity ? <> · full house: <b>{fmt(profitPer * e.capacity)}</b></> : null}</p>}
          </Card>
          <Card title="Dinner add-on">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="dinnerOn" defaultChecked={isNew ? e.kind !== 'day_use' : e.dinner_cents != null} /> Offer «Home-cooked dinner by the pool» when booking</label>
            <div className="mt-2"><Lbl htmlFor="e-dinner">Dinner price per person (EGP)</Lbl>
              <input id="e-dinner" name="dinner" type="number" min={1} step="0.01" defaultValue={isNew ? 300 : e.dinner_cents != null ? v(e.dinner_cents) : 300} className={Input} />
              <p className="mt-1 text-xs text-slate-500">The guest ticks it on the booking form: total = (ticket + dinner) × people. It shows on the booking, the ticket, Telegram and the POS so the kitchen knows how many dinners.</p></div>
          </Card>
          <Card title="Add another event the same day">
            {others.length === 0 ? <p className="text-sm text-slate-500">No other events yet.</p> : (
              <div className="space-y-2 text-sm">
                <p className="text-xs text-slate-500">Ticked events are offered on this event’s booking form when they also happen on the chosen day (e.g. Pool Day + Poolside Dinner). The guest pays both together; seats are held in both.</p>
                {others.map((o: any) => (
                  <label key={o.id} className="flex items-center gap-2"><input type="checkbox" name="addonEvents" value={o.id} defaultChecked={(e.addon_event_ids ?? []).includes(o.id)} /> {tr(o.title, 'en')} <span className="text-xs text-slate-500">· {fmt(Number(o.price_cents))} · {o.recurrence === 'once' ? o.once_date : o.recurrence === 'daily' ? 'daily' : (o.weekdays as number[]).map((d) => WD[d]).join(', ')}</span></label>
                ))}
              </div>
            )}
          </Card>
          <Card title="Address & map">
            <MapPicker addressAr={e.address?.ar ?? ''} addressEn={e.address?.en ?? ''} mapUrl={e.map_url ?? ''} />
          </Card>
          <Card title="WhatsApp group of this event">
            <Lbl htmlFor="e-wg">Group invite link (optional)</Lbl>
            <input id="e-wg" name="waGroup" dir="ltr" defaultValue={e.whatsapp_group ?? ''} placeholder="https://chat.whatsapp.com/…" className={Input} />
            <p className="mt-1 text-xs text-slate-500">Shown on the event page as «Join the event’s WhatsApp group». Empty = the page shows the Villa Layla community instead. In WhatsApp: group → Invite via link → Copy link.</p>
          </Card>
          <Card title="Choices on the booking form (meals / ticket types)">
            <OptionsEditor initial={(e.options ?? []) as any} />
            <p className="mt-2 text-xs text-slate-500">The guest must pick one of the shown choices; it appears on the ticket, the booking list and the POS. Breakfast events: the 1st choice is «Breakfast 1» of the weekly menu and the 2nd is «Breakfast 2»; hiding one here also hides its photo card on the event page.</p>
          </Card>
          <Card title="Where people book · مكان الحجز">
            <div className="grid gap-2 text-sm">
              <label className="flex items-start gap-2"><input type="radio" name="signupMode" value="here" className="mt-1" defaultChecked={(e.signup_mode ?? 'here') === 'here'} /> <span><b>On our page</b> · the booking form; bookings are in the dashboard.</span></label>
              <label className="flex items-start gap-2"><input type="radio" name="signupMode" value="link" className="mt-1" defaultChecked={e.signup_mode === 'link'} /> <span><b>On another link</b> · e.g. the partner’s form or ticket site. The page shows a «Get tickets» button to it instead of the form.</span></label>
              <div><Lbl htmlFor="e-su">Ticket link (for «On another link»)</Lbl><input id="e-su" name="signupUrl" dir="ltr" defaultValue={e.signup_url ?? ''} placeholder="https://forms.gle/… or https://tickets…" className={Input} /></div>
              <div className="pt-2">
                <Lbl htmlFor="e-ne">Send every booking to these e-mails</Lbl>
                <textarea id="e-ne" name="notifyEmails" rows={3} dir="ltr" defaultValue={(e.notify_emails ?? []).join('\n')} className={Input} placeholder={'you@villalaylahostel.com\npartner@example.com'} />
                <p className="mt-1 text-xs text-slate-500">One per line (yours and the partner’s). Empty = none.</p>
              </div>
            </div>
          </Card>
          <Card title="Look · لون الصفحة">
            <div className="flex items-center gap-3 text-sm"><Lbl htmlFor="e-ac">Colour of the event page</Lbl><input id="e-ac" name="accent" type="color" defaultValue={e.accent ?? '#D29A45'} className="h-10 w-16 rounded border border-cocoa-200" /></div>
            <p className="mt-1 text-xs text-slate-500">Gold (#D29A45) = the usual Villa Layla look.</p>
          </Card>
          <Card title="Where it shows on the website">
            <input type="hidden" name="daily_present" value="1" />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="daily" defaultChecked={e.daily ?? (e.recurrence === 'daily' || (e.recurrence === 'weekly' && (e.weekdays ?? []).length >= 5))} className="mt-1" />
              <span><b>Daily Experiences</b> (the fixed row at the top, like Pool Day, Breakfast, Dinner)<span className="block text-xs text-slate-500">Off = it shows on the Events Calendar, on each of its dates.</span></span></label>
          </Card>
          <Card title="Meal shown on the page">
            <select name="menuKind" defaultValue={e.menu_kind ?? ''} className={Input}>
              <option value="">Automatic (dinner menu when there is a dinner add-on or meal photos)</option>
              <option value="dinner">Weekly dinner menu</option>
              <option value="breakfast">Weekly breakfast menu</option>
              <option value="none">No menu</option>
            </select>
            <p className="mt-1 text-xs text-slate-500">The menus are in <Link className="underline" href="/dashboard/events/menu">Events → Weekly menu</Link>.</p>
          </Card>
          <Card title="Ticket price & Payment · طرق الدفع">
            <div className="space-y-3 text-sm">
              {/* Same order as the collab editor: price mode → price → payment methods → InstaPay details. */}
              <div className="space-y-2">
                <p className="font-semibold text-slate-700">Price mode · نوع السعر</p>
                <label className="flex items-center gap-2"><input type="radio" name="priceMode" value="free" defaultChecked={e.price_mode === 'free'} /> Free</label>
                <label className="flex items-start gap-2"><input type="radio" name="priceMode" value="pwyw" defaultChecked={e.price_mode === 'pwyw'} className="mt-1" /> <span>Pay what you want (the guest writes the amount)</span></label>
                <label className="flex items-center gap-2"><input type="radio" name="priceMode" value="fixed" defaultChecked={(e.price_mode ?? 'fixed') === 'fixed'} /> Fixed price</label>
              </div>
              <div><Lbl htmlFor="e-p">Price per ticket, EGP (fixed price; for pay what you want it is the suggested amount)</Lbl><input id="e-p" name="price" type="number" min={0} step="0.01" required defaultValue={v(e.price_cents)} className={Input} /></div>
              <hr className="border-cocoa-100" />
              <p className="font-semibold text-slate-700">Payment methods shown to guests</p>
              {!isNew && (() => {
                // Visitors (and paid community tickets) can only book with InstaPay: say so when it can't be offered.
                const own = !!(e.partner_instapay?.address || e.partner_instapay?.phone || e.partner_instapay?.link);
                const main = walletOn(wallets, 'instapay');
                const ticked = (e.pay_methods ?? []).includes('instapay');
                const msg = !ticked ? 'InstaPay is not ticked: visitors can’t pay online, so the booking form sends them to WhatsApp instead.'
                  : !own && !main ? 'InstaPay is ticked but there is no InstaPay account: write this event’s account below, or switch on the main one in Events → Payment accounts. Until then visitors are sent to WhatsApp to book.' : null;
                return msg ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">⚠ {msg}</p> : null;
              })()}
              <label className="flex items-center gap-2"><input type="checkbox" name="payMethods" value="cash" defaultChecked={(e.pay_methods ?? []).includes('cash')} /> <span><b>Pay cash at the villa / event</b> (كاش عند الحضور)</span></label>
              <label className="flex items-center gap-2"><input type="checkbox" name="payMethods" value="instapay" defaultChecked={(e.pay_methods ?? []).includes('instapay')} /> <span><b>InstaPay</b> (تحويل إنستاباي وإرفاق إيصال الدفع)</span></label>
              <label className="flex items-center gap-2"><input type="checkbox" name="payMethods" value="paymob" defaultChecked={(e.pay_methods ?? []).includes('paymob')} /> <span><b>Paymob</b> (card / wallet, ticket issued instantly)</span></label>
              {process.env.EVENT_PAYMOB !== '1' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Paymob is switched off on the server for now (EVENT_PAYMOB), so guests don’t see it even when ticked.</p>}

              <div className="space-y-3 rounded-xl border border-cocoa-200 bg-cocoa-50/70 p-3">
                <p className="flex items-center gap-2 font-semibold text-cocoa-900">📱 InstaPay details for this event (بيانات إنستاباي للفعالية دي)</p>
                <p className="text-xs text-slate-500">Any account for this event only: a partner (e.g. Solo Travel), a teacher, another account of ours… Guests who pick InstaPay transfer here. Empty = Villa Layla’s main account (<Link className="underline" href="/dashboard/events?tab=settings">Events → Payment accounts</Link>).</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><Lbl htmlFor="e-ipa">InstaPay username / IPA (عنوان الدفع)</Lbl><input id="e-ipa" name="partnerInstapayAddress" dir="ltr" defaultValue={e.partner_instapay?.address ?? ''} placeholder="e.g. solotravel@instapay" className={Input} /></div>
                  <div><Lbl htmlFor="e-ipn">Account holder name (اسم صاحب الحساب)</Lbl><input id="e-ipn" name="partnerInstapayName" defaultValue={e.partner_instapay?.name ?? ''} placeholder="e.g. Solo Travel / أحمد محمد" className={Input} /></div>
                  <div><Lbl htmlFor="e-ipp">Phone number (رقم الموبايل)</Lbl><input id="e-ipp" name="partnerInstapayPhone" dir="ltr" inputMode="tel" defaultValue={e.partner_instapay?.phone ?? ''} placeholder="+20 1xx xxx xxxx" className={Input} /></div>
                  <div><Lbl htmlFor="e-ipl">Direct InstaPay link (رابط الدفع إن وُجد)</Lbl><input id="e-ipl" name="partnerInstapayLink" dir="ltr" defaultValue={e.partner_instapay?.link ?? ''} placeholder="https://ipn.eg/..." className={Input} /></div>
                </div>
                {(e.partner_instapay?.address || e.partner_instapay?.phone || e.partner_instapay?.link) ? <p className="text-xs font-semibold text-emerald-800">✓ InstaPay for this event goes to {e.partner_instapay?.name || 'this account'}. Empty the fields to use the main account.</p> : null}
              </div>

              <div><Lbl htmlFor="e-dep">Deposit per ticket for InstaPay (EGP, optional)</Lbl>
                <input id="e-dep" name="deposit" type="number" min={1} step="0.01" placeholder="Empty = pay the full price online" defaultValue={v(e.deposit_cents)} className={Input} />
                <p className="mt-1 text-xs text-slate-500">The guest sends only the deposit online; the rest is taken at the villa on the POS.</p></div>
            </div>
          </Card>
          <button className={Btn + ' w-full py-3 text-base'}><Icon name="check" size={18} /> {isNew ? 'Create and publish' : 'Save changes'}</button>
          <UploadGuard />
        </div>
      </form>

      {!isNew && nextDates.length > 0 && (
        <Card title="Cancel a date and message everyone · إلغاء يوم" className="mt-6">
          <form action={cancelEventDayAction} className="grid gap-3">
            <input type="hidden" name="eventId" value={e.id} /><input type="hidden" name="back" value={`/dashboard/events/edit/${e.id}`} />
            <div className="max-w-xs"><Lbl htmlFor="cx-d">Date</Lbl><select id="cx-d" name="date" className={Input}>{nextDates.map((d) => <option key={d} value={d}>{d}</option>)}</select></div>
            <p className="text-xs text-slate-600">Every booking of that day is cancelled (they stay on the list as cancelled) and each guest gets the message in their language. <b>{'{name}'}</b> = first name, <b>{'{event}'}</b> = the event, <b>{'{date}'}</b> = the day. Sent on WhatsApp (when set up) and by e-mail.</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Message in English</span>
                <textarea name="msgEn" rows={4} className={Input} defaultValue={'Hi {name}, we are sorry: {event} on {date} is cancelled. If you paid, we will refund you in full. Reply here with any question.\nVilla Layla'} /></label>
              <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">الرسالة بالعربي</span>
                <textarea name="msgAr" dir="rtl" rows={4} className={Input} defaultValue={'أهلاً {name}، بنعتذر جدًا: {event} يوم {date} اتلغى. لو كنت دفعت هنرجعلك فلوسك كاملة. ابعتلنا هنا لو عندك أي سؤال.\nفيلا ليلى'} /></label>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="keepOpen" /> Keep the day open for new bookings (normally it closes)</label>
            <ConfirmButton message="Cancel this date and send the message to everyone who booked it?" className="justify-self-start rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">Cancel the date and send</ConfirmButton>
          </form>
        </Card>
      )}
      {!isNew && (
        <Card title="Make a copy for another date · نسخة لتاريخ تاني" className="mt-6">
          <form action={eventCloneAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={e.id} />
            <div><Lbl htmlFor="cl-d">New date (empty = same dates as this one)</Lbl><input id="cl-d" name="date" type="date" className={Input} /></div>
            <button className={BtnGhost}><Icon name="plus" size={16} /> Make the copy</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">Copies everything: texts, prices, partners, photos and videos, questions. The copy starts hidden so you can check it first. Bookings are not copied.</p>
        </Card>
      )}
      {!isNew && (
        <div className="mt-8 rounded-2xl border border-red-200 bg-red-50/60 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-red-950 flex items-center gap-2">
                <Icon name="trash" size={18} className="text-red-700" />
                Delete event · حذف الإيفنت نهائياً
              </h3>
              <p className="mt-1 text-sm text-red-800">
                Only for an event nobody booked. Once anyone books (paid or not, cancelled too), it can’t be deleted, so their bookings stay; hide it instead.
              </p>
            </div>
            <form action={deleteEventAction}>
              <input type="hidden" name="id" value={e.id} />
              <ConfirmButton
                message={`Are you sure you want to permanently delete «${tr(e.title, 'en')}»? This cannot be undone.`}
                className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-red-800"
              >
                <Icon name="trash" size={16} /> Delete event / حذف الإيفنت
              </ConfirmButton>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
