import { requireUser } from '@/lib/auth';
import { PageHeader, Card, Flash, Btn, BtnGhost, BtnDanger, Input, InputLg, Lbl, SubTabs } from '@/components/dash';
import { ImageInput } from '@/components/image-input';
import { Icon } from '@/components/icons';
import { ConfirmButton } from '@/components/ConfirmButton';
import { weeklyMenu, listMealsLibrary, getLibraryMeal, WEEKDAYS, BREAKFAST_SLOTS, mealDayStatus, dayKey } from '@/services/weekly-menu';
import { todayLocal, addDays } from '@/lib/dates';
import {
  menuSaveDayAction,
  menuClearDayAction,
  menuCopyAction,
  menuImportAction,
  menuAssignMealAction,
  menuSaveLibraryMealAction,
  menuDeleteLibraryMealAction,
  menuDayStatusAction,
} from '../actions';

export const dynamic = 'force-dynamic';

const EXAMPLE = `{
  "days": [
    {
      "day": "monday",
      "title_ar": "طاجن لحمة بالبصل", "title_en": "Beef & Onion Tagen",
      "dishes": [
        { "ar": "أرز بالشعرية", "en": "Vermicelli rice" },
        { "ar": "شوربة لسان عصفور", "en": "Orzo soup" },
        { "ar": "سلطة بلدي", "en": "Egyptian salad" }
      ],
      "image": "https://…/monday.jpg"
    }
  ]
}`;

export default async function WeeklyMenuPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser('events.manage');
  const sp = await searchParams;
  const meal = sp.meal === 'breakfast' ? 'breakfast' : 'dinner';
  const view = sp.view || 'schedule'; // 'schedule' | 'library' | 'edit-meal'
  const editMealId = sp.editMeal || null;

  const [menu, library] = await Promise.all([
    weeklyMenu(meal),
    listMealsLibrary(meal),
  ]);

  const editingMeal = editMealId ? await getLibraryMeal(editMealId) : null;

  const tabs = [
    { href: '/dashboard/events', label: 'Bookings', icon: 'ticket' },
    { href: '/dashboard/events?tab=events', label: 'Events list', icon: 'calendar-days' },
    { href: '/dashboard/events/menu', label: 'Weekly menu', icon: 'utensils' },
    { href: '/dashboard/events?tab=settings', label: 'Payment accounts & bots', icon: 'settings' },
  ];

  const slots = meal === 'breakfast' ? BREAKFAST_SLOTS : WEEKDAYS;
  const empty = slots.filter((w) => !menu[w.d]);

  const mealParam = meal === 'breakfast' ? '&meal=breakfast' : '';
  const mealQuery = meal === 'breakfast' ? '?meal=breakfast' : '';

  return (
    <>
      <PageHeader
        title={meal === 'breakfast' ? 'Breakfast Menu & Library · قائمة الفطور ومكتبة الوجبات' : 'Weekly Dinner Menu & Library · قائمة العشاء ومكتبة الوجبات'}
        sub={meal === 'breakfast'
          ? 'إدارة وجبات الفطور والمكتبة. اختر الوجبة من المكتبة أو عدلها مباشرة.'
          : 'مكتبة وجبات العشاء وجدول الأسبوع. يمكنك حفظ كل الوجبات في المكتبة وتعيين أي وجبة لأي يوم بضغطة زر دون إعادة الكتابة.'}
      />
      <SubTabs tabs={tabs} current="/dashboard/events/menu" />

      {/* Top Controls: Meal type toggle + View switcher */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {/* Dinner vs Breakfast */}
        <div className="inline-flex rounded-xl border border-cocoa-200 bg-white p-1 text-sm shadow-sm">
          <a
            href={`/dashboard/events/menu${view !== 'schedule' ? `?view=${view}` : ''}`}
            className={`rounded-lg px-4 py-2 font-semibold transition ${meal === 'dinner' ? 'bg-cocoa-800 text-white' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            🍽️ عشاء (Dinner)
          </a>
          <a
            href={`/dashboard/events/menu?meal=breakfast${view !== 'schedule' ? `&view=${view}` : ''}`}
            className={`rounded-lg px-4 py-2 font-semibold transition ${meal === 'breakfast' ? 'bg-cocoa-800 text-white' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            🍳 فطور (Breakfast)
          </a>
        </div>

        {/* View Tabs */}
        <div className="inline-flex rounded-xl border border-cocoa-200 bg-white p-1 text-sm shadow-sm">
          <a
            href={`/dashboard/events/menu${mealQuery}`}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${view === 'schedule' ? 'bg-[#C5A880] text-cocoa-950 shadow-sm' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            <Icon name="calendar" size={15} />
            <span>جدول الأسبوع (Schedule)</span>
          </a>
          <a
            href={`/dashboard/events/menu?view=library${mealParam}`}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${view === 'library' ? 'bg-[#C5A880] text-cocoa-950 shadow-sm' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            <Icon name="book" size={15} />
            <span>مكتبة الوجبات ({library.length})</span>
          </a>
          <a
            href={`/dashboard/events/menu?view=new${mealParam}`}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${view === 'new' ? 'bg-[#C5A880] text-cocoa-950 shadow-sm' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            <Icon name="plus" size={15} />
            <span>➕ وجبة جديدة</span>
          </a>
          <a
            href="/dashboard/events/menu?view=days"
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition ${view === 'days' ? 'bg-[#C5A880] text-cocoa-950 shadow-sm' : 'text-cocoa-800 hover:bg-cocoa-50'}`}
          >
            <Icon name="calendar-days" size={15} />
            <span>يوم بيوم (Day by day)</span>
          </a>
        </div>
      </div>

      <Flash sp={sp} />

      {/* ─────────────────── VIEW 1: NEW / EDIT MEAL IN LIBRARY ─────────────────── */}
      {(view === 'new' || view === 'edit-meal') && (
        <Card title={editingMeal ? `تعديل وجبة في المكتبة: ${editingMeal.title.ar || editingMeal.title.en}` : '➕ إضافة وجبة جديدة لمكتبة الوجبات'}>
          <form action={menuSaveLibraryMealAction} className="grid gap-4">
            <input type="hidden" name="meal" value={meal} />
            {editingMeal && <input type="hidden" name="mealId" value={editingMeal.id} />}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Lbl htmlFor="t-ar">اسم الوجبة (عربي) *</Lbl>
                <input
                  id="t-ar"
                  name="titleAr"
                  dir="rtl"
                  defaultValue={editingMeal?.title.ar ?? ''}
                  maxLength={80}
                  className={InputLg}
                  placeholder="مثال: طاجن لحمة بالبصل / فراخ ومحشي"
                  required
                />
              </div>
              <div>
                <Lbl htmlFor="t-en">Meal Name (English)</Lbl>
                <input
                  id="t-en"
                  name="titleEn"
                  defaultValue={editingMeal?.title.en ?? ''}
                  maxLength={80}
                  className={InputLg}
                  placeholder="e.g. Beef & Onion Tagen / Chicken Mahshi"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Lbl htmlFor="d-ar">مكونات الطبق / الأصناف (عربي) · صنف في كل سطر</Lbl>
                <textarea
                  id="d-ar"
                  name="dishesAr"
                  dir="rtl"
                  rows={5}
                  defaultValue={(editingMeal?.dishes ?? []).map((x) => x.ar ?? '').join('\n')}
                  className={InputLg}
                  placeholder={'مثال:\nأرز بالشعرية\nشوربة لسان عصفور\nسلطة خضراء'}
                />
              </div>
              <div>
                <Lbl htmlFor="d-en">Dishes on plate (English) · one per line</Lbl>
                <textarea
                  id="d-en"
                  name="dishesEn"
                  rows={5}
                  defaultValue={(editingMeal?.dishes ?? []).map((x) => x.en ?? '').join('\n')}
                  className={InputLg}
                  placeholder={'e.g.\nVermicelli rice\nOrzo soup\nEgyptian green salad'}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Lbl htmlFor="x-ar">وصف الوجبة وتفاصيلها (عربي) · حتى 6 نقاط (نقطة في كل سطر)</Lbl>
                <textarea
                  id="x-ar"
                  name="descAr"
                  dir="rtl"
                  rows={5}
                  defaultValue={editingMeal?.description.ar ?? ''}
                  className={InputLg}
                  placeholder={'مثال:\nلحمة بلدي طازجة مطهية ٣ ساعات\nالصوص مكرمل بالبصل والتوابل الشرقية\nيقدم ساخناً من الفرن مباشرة'}
                />
              </div>
              <div>
                <Lbl htmlFor="x-en">About the meal (English) · up to 6 points</Lbl>
                <textarea
                  id="x-en"
                  name="descEn"
                  rows={5}
                  defaultValue={editingMeal?.description.en ?? ''}
                  className={InputLg}
                  placeholder={'e.g.\nFresh local beef slow-cooked for 3 hours\nCaramelized onion and Egyptian spices sauce\nServed oven-fresh'}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Lbl htmlFor="meal-photo">{editingMeal?.img ? 'تغيير صورة الوجبة (اختياري)' : 'صورة الوجبة (Photo)'}</Lbl>
                <ImageInput id="meal-photo" name="photo" className={Input} />
                {editingMeal?.img && (
                  <div className="mt-2 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={editingMeal.img} alt="" className="h-16 w-24 rounded-lg bg-cocoa-900 object-cover" />
                    <span className="text-xs text-slate-500">الصورة الحالية للوجبة</span>
                  </div>
                )}
              </div>

              <div>
                <Lbl htmlFor="assign-weekday">تعيين ليوم محدد فوراً (اختياري)</Lbl>
                <select id="assign-weekday" name="assignWeekday" className={InputLg}>
                  <option value="">-- حفظ في المكتبة فقط (دون تعيين ليوم الآن) --</option>
                  {slots.map((s) => (
                    <option key={s.d} value={s.d}>
                      {s.ar} ({s.en})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">إذا اخترت يوماً، سيتم تطبيق هذه الوجبة في جدول الأسبوع فور حفظها.</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-cocoa-100 pt-4">
              <button className={Btn}>
                <Icon name="check" size={16} />
                <span>{editingMeal ? 'حفظ التعديلات في المكتبة' : 'إضافة الوجبة إلى المكتبة'}</span>
              </button>
              <a href={`/dashboard/events/menu?view=library${mealParam}`} className={BtnGhost}>
                إلغاء
              </a>
            </div>
          </form>
        </Card>
      )}

      {/* ─────────────────── VIEW 2: MEALS LIBRARY CATALOG ─────────────────── */}
      {view === 'library' && (
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-cocoa-900">مكتبة وجبات {meal === 'dinner' ? 'العشاء' : 'الفطور'}</h2>
              <p className="text-xs text-slate-500">إجمالي الوجبات المسجلة: {library.length} وجبة. يمكنك تعيين أي وجبة لأي يوم أسبوعي في ثوانٍ.</p>
            </div>
            <a href={`/dashboard/events/menu?view=new${mealParam}`} className={Btn}>
              <Icon name="plus" size={16} />
              <span>إضافة وجبة جديدة</span>
            </a>
          </div>

          {library.length === 0 ? (
            <Card>
              <div className="py-8 text-center">
                <p className="text-base text-slate-600">لا توجد وجبات مسجلة في المكتبة حالياً.</p>
                <a href={`/dashboard/events/menu?view=new${mealParam}`} className={`${Btn} mt-3 inline-flex`}>
                  <Icon name="plus" size={16} /> إضافة أول وجبة للمكتبة
                </a>
              </div>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {library.map((item) => {
                const assignedSlotNames = item.assignedWeekdays
                  .map((d) => slots.find((s) => s.d === d)?.ar)
                  .filter(Boolean);

                return (
                  <div key={item.id} className="flex flex-col rounded-2xl border border-cocoa-200 bg-white p-4 shadow-sm transition hover:shadow-md">
                    {/* Meal Photo */}
                    <div className="relative mb-3 overflow-hidden rounded-xl bg-cocoa-900">
                      {item.img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.img} alt="" className="aspect-[4/3] w-full object-cover" />
                      ) : (
                        <div className="grid aspect-[4/3] w-full place-items-center text-xs text-slate-400">
                          لا توجد صورة
                        </div>
                      )}

                      {/* Assignment Badge */}
                      <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1">
                        {assignedSlotNames.length > 0 ? (
                          assignedSlotNames.map((dayName, idx) => (
                            <span key={idx} className="rounded-md bg-emerald-700/90 px-2 py-0.5 text-xs font-semibold text-white shadow">
                              يوم {dayName}
                            </span>
                          ))
                        ) : (
                          <span className="rounded-md bg-black/60 px-2 py-0.5 text-xs text-white/90 shadow">
                            غير معينة ليوم حالياً
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Meal Title */}
                    <h3 className="font-bold text-cocoa-900" dir="rtl">
                      {item.title.ar || item.title.en}
                    </h3>
                    {item.title.en && item.title.ar && (
                      <p className="text-xs text-slate-500" dir="ltr">
                        {item.title.en}
                      </p>
                    )}

                    {/* Dishes summary */}
                    {item.dishes.length > 0 && (
                      <div className="my-2 flex flex-wrap gap-1" dir="rtl">
                        {item.dishes.slice(0, 4).map((d, i) => (
                          <span key={i} className="rounded-md bg-cocoa-50 px-2 py-0.5 text-xs text-cocoa-800 border border-cocoa-100">
                            {d.ar || d.en}
                          </span>
                        ))}
                        {item.dishes.length > 4 && (
                          <span className="rounded-md bg-cocoa-50 px-1.5 py-0.5 text-xs text-slate-500">
                            +{item.dishes.length - 4}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Quick Assign Form */}
                    <div className="mt-auto border-t border-cocoa-100 pt-3">
                      <form action={menuAssignMealAction} className="flex items-center gap-1.5">
                        <input type="hidden" name="mealId" value={item.id} />
                        <input type="hidden" name="meal" value={meal} />
                        <select name="weekday" className="flex-1 rounded-lg border border-cocoa-200 bg-white px-2 py-1.5 text-xs font-medium text-cocoa-900">
                          {slots.map((s) => (
                            <option key={s.d} value={s.d}>
                              {s.ar} ({s.en})
                            </option>
                          ))}
                        </select>
                        <button className="rounded-lg bg-cocoa-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cocoa-900">
                          تعيين ليوم
                        </button>
                      </form>

                      {/* Card actions: Edit & Delete */}
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                        <a
                          href={`/dashboard/events/menu?view=edit-meal&editMeal=${item.id}${mealParam}`}
                          className="font-medium text-cocoa-700 hover:underline"
                        >
                          ✏️ تعديل الوجبة
                        </a>
                        <form action={menuDeleteLibraryMealAction}>
                          <input type="hidden" name="mealId" value={item.id} />
                          <input type="hidden" name="meal" value={meal} />
                          <ConfirmButton
                            className="text-red-600 hover:underline"
                            message={`هل أنت متأكد من حذف وجبة "${item.title.ar || item.title.en}" من المكتبة؟`}
                          >
                            🗑️ حذف
                          </ConfirmButton>
                        </form>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─────────────────── VIEW 3: WEEKLY SCHEDULE (7 DAYS) ─────────────────── */}
      {view === 'schedule' && (
        <>
          {empty.length > 0 && (
            <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              ⚠️ لا توجد وجبة معينة لأيام: <b>{empty.map((w) => w.ar).join('، ')}</b>. {meal === 'dinner' ? 'في هذه الأيام يظهر للنزيل على الموقع الصورة الافتراضية للعشاء.' : 'فقط وجبات الفطور المحددة هنا تظهر على الموقع.'}
            </p>
          )}

          <div className="grid gap-5">
            {slots.map((w) => {
              const m = menu[w.d];
              return (
                <Card key={w.d} title={`${w.ar} · ${w.en}`}>
                  {/* Top Bar: Quick assign from Meals Library */}
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cocoa-100 bg-cocoa-50/70 p-3">
                    <form action={menuAssignMealAction} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="weekday" value={w.d} />
                      <input type="hidden" name="meal" value={meal} />
                      <label htmlFor={`lib-select-${w.d}`} className="text-xs font-bold text-cocoa-900">
                        📚 اختيار وجبة من المكتبة:
                      </label>
                      <select
                        id={`lib-select-${w.d}`}
                        name="mealId"
                        defaultValue={m?.mealId ?? ''}
                        className="rounded-lg border border-cocoa-200 bg-white px-3 py-1.5 text-sm font-medium text-cocoa-900 shadow-sm"
                      >
                        <option value="">-- اختر وجبة جاهزة من المكتبة --</option>
                        {library.map((lib) => (
                          <option key={lib.id} value={lib.id}>
                            {lib.title.ar || lib.title.en} {lib.title.en && lib.title.ar ? `(${lib.title.en})` : ''}
                          </option>
                        ))}
                      </select>
                      <button className={Btn}>
                        <Icon name="check" size={14} /> تطبيق لهذا اليوم
                      </button>
                    </form>

                    {m?.mealId && (
                      <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        ✓ مربوطة بمكتبة الوجبات
                      </span>
                    )}
                  </div>

                  {/* Meal Details Form */}
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <div className="sm:w-48 sm:flex-shrink-0">
                      {m?.img
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={m.img} alt="" className="aspect-[4/3] w-full rounded-xl bg-cocoa-900 object-cover" />
                        : <div className="grid aspect-[4/3] w-full place-items-center rounded-xl bg-cocoa-50 text-xs text-slate-500">لا توجد صورة بعد</div>}
                    </div>

                    <form action={menuSaveDayAction} className="grid min-w-0 flex-1 gap-2">
                      <input type="hidden" name="weekday" value={w.d} />
                      <input type="hidden" name="meal" value={meal} />
                      {m?.mealId && <input type="hidden" name="mealId" value={m.mealId} />}

                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <Lbl htmlFor={`t-ar-${w.d}`}>اسم الوجبة (عربي)</Lbl>
                          <input id={`t-ar-${w.d}`} name="titleAr" dir="rtl" defaultValue={m?.title.ar ?? ''} maxLength={80} className={InputLg} placeholder="مثال: طاجن لحمة" />
                        </div>
                        <div>
                          <Lbl htmlFor={`t-en-${w.d}`}>Meal (English)</Lbl>
                          <input id={`t-en-${w.d}`} name="titleEn" defaultValue={m?.title.en ?? ''} maxLength={80} className={InputLg} placeholder="e.g. Beef tagine" />
                        </div>
                        <div>
                          <Lbl htmlFor={`d-ar-${w.d}`}>أصناف الطبق (عربي، سطر لكل صنف)</Lbl>
                          <textarea id={`d-ar-${w.d}`} name="dishesAr" dir="rtl" rows={4} defaultValue={(m?.dishes ?? []).map((x) => x.ar ?? '').join('\n')} className={InputLg} placeholder={'مثال:\nأرز بالشعرية\nسلطة'} />
                        </div>
                        <div>
                          <Lbl htmlFor={`d-en-${w.d}`}>Dishes on plate (English, one per line)</Lbl>
                          <textarea id={`d-en-${w.d}`} name="dishesEn" rows={4} defaultValue={(m?.dishes ?? []).map((x) => x.en ?? '').join('\n')} className={InputLg} placeholder={'e.g.\nVermicelli rice\nSalad'} />
                        </div>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <Lbl htmlFor={`x-ar-${w.d}`}>تفاصيل الوجبة (عربي) · حتى 6 نقاط</Lbl>
                          <textarea id={`x-ar-${w.d}`} name="descAr" dir="rtl" rows={4} defaultValue={m?.description.ar ?? ''} className={InputLg} placeholder={'مثال:\nلحمة بلدي مطهية ٣ ساعات\nالصوص بالبصل والطماطم'} />
                        </div>
                        <div>
                          <Lbl htmlFor={`x-en-${w.d}`}>About the meal (English) · up to 6 points</Lbl>
                          <textarea id={`x-en-${w.d}`} name="descEn" rows={4} defaultValue={m?.description.en ?? ''} className={InputLg} placeholder={'e.g.\nLocal beef slow-cooked for 3 hours\nOnion & tomato sauce'} />
                        </div>
                      </div>

                      <div>
                        <Lbl htmlFor={`p-${w.d}`}>{m?.img ? 'تغيير صورة الوجبة (اختياري)' : 'صورة الوجبة'}</Lbl>
                        <ImageInput id={`p-${w.d}`} name="photo" className={Input} />
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button className={Btn}>
                          <Icon name="check" size={16} /> {meal === 'dinner' ? `حفظ وجبة يوم ${w.ar}` : `حفظ ${w.ar}`}
                        </button>
                      </div>
                    </form>
                  </div>

                  {m && (
                    <div className="mt-3 flex flex-wrap items-start justify-between gap-2 border-t border-cocoa-100 pt-3">
                      {meal === 'dinner' ? (
                        <details>
                          <summary className="cursor-pointer text-xs font-semibold text-cocoa-700">نسخ وجبة يوم {w.ar} لأيام أخرى</summary>
                          <form action={menuCopyAction} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                            <input type="hidden" name="from" value={w.d} />
                            <input type="hidden" name="meal" value={meal} />
                            {WEEKDAYS.filter((o) => o.d !== w.d).map((o) => (
                              <label key={o.d} className="inline-flex items-center gap-1">
                                <input type="checkbox" name="to" value={o.d} /> {o.ar}
                              </label>
                            ))}
                            <ConfirmButton className={BtnGhost} message="الأيام المحددة ستأخذ نفس هذه الوجبة. هل تريد المتابعة؟">
                              نسخ
                            </ConfirmButton>
                          </form>
                        </details>
                      ) : (
                        <span />
                      )}

                      <form action={menuClearDayAction}>
                        <input type="hidden" name="weekday" value={w.d} />
                        <input type="hidden" name="meal" value={meal} />
                        <ConfirmButton className={BtnDanger} message={`مسح وجبة يوم ${w.ar}؟`}>
                          <Icon name="trash" size={14} /> {meal === 'dinner' ? 'مسح وجبة هذا اليوم' : 'مسح'}
                        </ConfirmButton>
                      </form>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {meal === 'dinner' && (
            <Card title="استيراد الأسبوع بالكامل (JSON)" className="mt-6">
              <p className="mb-3 text-sm text-slate-600">
                لتحميل كل الأيام دفعة واحدة عبر ملف JSON.
              </p>
              <form action={menuImportAction} className="grid gap-3">
                <input type="hidden" name="meal" value={meal} />
                <textarea name="json" rows={6} className={Input + ' font-mono text-xs'} dir="ltr" placeholder={EXAMPLE} />
                <div className="flex flex-wrap items-center gap-3">
                  <input name="file" type="file" accept="application/json,.json" className="text-sm" />
                  <button className={Btn}>
                    <Icon name="upload" size={16} /> استيراد
                  </button>
                </div>
              </form>
            </Card>
          )}
        </>
      )}
      {view === 'days' && <DayByDay start={sp.start} />}
    </>
  );
}

/**
 * Day by day: for each date of the coming weeks, each meal (dinner, Breakfast 1, Breakfast 2) is available, hidden
 * (not shown that day) or «not available» (shown with a badge, can't be chosen or booked).
 */
async function DayByDay({ start }: { start?: string }) {
  const today = todayLocal();
  const from = start && /^\d{4}-\d{2}-\d{2}$/.test(start) && start >= today ? start : today;
  const days = Array.from({ length: 28 }, (_, i) => addDays(from, i));
  const [dinner, breakfast, st] = await Promise.all([weeklyMenu('dinner'), weeklyMenu('breakfast'), mealDayStatus(days[0], days[days.length - 1])]);
  const wd = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();
  const name = (m: { title: { en?: string; ar?: string } } | null | undefined) => (m ? m.title.ar || m.title.en || '—' : '—');
  const cols: { meal: 'dinner' | 'breakfast'; slot: number; label: string; title: (d: string) => string }[] = [
    { meal: 'dinner', slot: 0, label: 'Dinner · العشا', title: (d) => name(dinner[wd(d)]) },
    { meal: 'breakfast', slot: 0, label: 'Breakfast 1 · الفطار الأول', title: () => name(breakfast[0]) },
    { meal: 'breakfast', slot: 1, label: 'Breakfast 2 · الفطار التاني', title: () => name(breakfast[1]) },
  ];
  const OPTS: [string, string][] = [['available', 'Available · متاحة'], ['unavailable', 'Not available · مش متاحة'], ['hidden', 'Hidden · مخفية']];
  const tone = (s: string) => (s === 'hidden' ? 'border-slate-400 bg-slate-100' : s === 'unavailable' ? 'border-amber-400 bg-amber-50' : 'border-cocoa-200 bg-white');
  return (
    <Card title="Meals day by day · الوجبات يوم بيوم">
      <p className="mb-3 text-sm text-slate-600">
        <b>Hidden</b>: the meal isn’t shown on the website that day. <b>Not available</b>: it is shown with a «not available» badge and can’t be chosen or booked (dinner add-on or breakfast choice). Everything else stays as the weekly menu.
      </p>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {from > today && <a className={BtnGhost} href={`/dashboard/events/menu?view=days&start=${addDays(from, -28) < today ? today : addDays(from, -28)}`}>← Earlier</a>}
        <a className={BtnGhost} href={`/dashboard/events/menu?view=days&start=${addDays(from, 28)}`}>Next 4 weeks →</a>
      </div>
      <form action={menuDayStatusAction}>
        <input type="hidden" name="start" value={from} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-start text-xs text-slate-500"><th className="py-2 text-start">Date</th>{cols.map((c) => <th key={c.label} className="py-2 text-start">{c.label}</th>)}</tr></thead>
            <tbody>
              {days.map((d) => (
                <tr key={d} className={`border-t border-slate-100 ${wd(d) === 5 ? 'bg-cocoa-50/40' : ''}`}>
                  <td className="whitespace-nowrap py-2 pe-3 font-semibold text-cocoa-800">{new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))}{d === today && <span className="ms-1.5 rounded bg-cocoa-800 px-1.5 text-[10px] text-white">Today</span>}</td>
                  {cols.map((c) => {
                    const cur = st[dayKey(d, c.meal, c.slot)] ?? 'available';
                    return (
                      <td key={c.label} className="py-1.5 pe-3">
                        <div className="text-[11px] text-slate-500" dir="auto">{c.title(d)}</div>
                        <input type="hidden" name={`was_${d}_${c.meal}_${c.slot}`} value={cur} />
                        <select name={`s_${d}_${c.meal}_${c.slot}`} defaultValue={cur} aria-label={`${c.label} ${d}`} className={`mt-0.5 h-9 w-full rounded-lg border px-2 text-sm ${tone(cur)}`}>
                          {OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className={Btn + ' mt-4'}><Icon name="check" size={16} /> Save · حفظ</button>
      </form>
    </Card>
  );
}
