'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SUPERPOWERS, ACTIVITIES } from '@/lib/volunteer-form';

const ERR: Record<string, [string, string]> = {
  'invalid_input:name': ['Write your full name.', 'اكتب اسمك بالكامل.'],
  'invalid_input:origin': ['Tell us where you are from.', 'قولّنا إنت منين.'],
  'invalid_input:birth': ['Write your date of birth.', 'اكتب تاريخ ميلادك.'],
  'invalid_input:phone': ['Write a WhatsApp number we can reach.', 'اكتب رقم واتساب نقدر نكلمك عليه.'],
  'invalid_input:email': ['Write a valid e-mail, or leave it empty.', 'اكتب إيميل صحيح أو سيبه فاضي.'],
  'invalid_input:vol_start': ['Pick when you want to start volunteering.', 'اختار تاريخ بداية التطوع.'],
  'invalid_input:vol_end': ['Pick when you want to finish volunteering.', 'اختار تاريخ نهاية التطوع.'],
  'invalid_input:vol_dates_order': ['Finish date must be after the start date.', 'تاريخ النهاية لازم يكون بعد تاريخ البداية.'],
  'invalid_input:languages': ['Tell us which languages you speak.', 'قولّنا بتتكلم لغات إيه.'],
  'invalid_input:social': ['Share your Instagram or LinkedIn.', 'اكتب رابط إنستجرام أو لينكدإن.'],
  'invalid_input:activity_fit': ['Please answer Yes or No for all 3 hostel activities.', 'من فضلك جاوب بنعم أو لا على كل أنشطة الهوستل الـ 3.'],
  'invalid_input:experience': ['Tell us about your experience (or write “none”).', 'احكيلنا عن خبرتك (أو اكتب «مفيش»).'],
  'invalid_input:why': ['Tell us why you would like to join Villa Layla.', 'قولّنا ليه حابب تنضم لفيلا ليلى.'],
  'invalid_input:availability': ['Choose full-time and/or part-time.', 'اختار دوام كامل أو جزئي.'],
  'invalid_input:shifts': ['Answer the question about rotating shifts.', 'جاوب على سؤال الشيفتات.'],
  'invalid_input:start': ['Tell us when you can start.', 'قولّنا تقدر تبدأ إمتى.'],
  rate_limit: ['Too many tries. Please wait a while.', 'محاولات كتير. استنى شوية وجرب تاني.'],
};

/**
 * Native "Join the team" application form (no Google Form).
 * Job (receptionist) and Volunteer both save directly to PostgreSQL and appear in the dashboard
 * for both Admin and Events manager accounts.
 */
export function JoinForm({ ar, initialKind }: { ar: boolean; initialKind: 'job' | 'volunteer' }) {
  const L = (en: string, a: string) => (ar ? a : en);
  const router = useRouter();
  const pathname = usePathname();
  const [kind, setKind] = useState<'job' | 'volunteer'>(initialKind);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; kind: 'job' | 'volunteer' } | null>(null);

  useEffect(() => {
    setKind(initialKind);
    setErr(null);
  }, [initialKind]);

  const pickKind = (k: 'job' | 'volunteer') => {
    setKind(k);
    setErr(null);
    router.replace(`${pathname}?as=${k}#apply`, { scroll: false });
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);

    let body: Record<string, any>;
    if (kind === 'volunteer') {
      const volStartDate = String(f.get('volStartDate') || '').trim();
      const volEndDate = String(f.get('volEndDate') || '').trim();
      if (!volStartDate || !volEndDate) {
        setErr(L('Pick both start and finish dates for volunteering.', 'اختار تاريخ بداية ونهاية التطوع.'));
        return;
      }
      if (volEndDate < volStartDate) {
        setErr(L('Finish date must be after the start date.', 'تاريخ النهاية لازم يكون بعد تاريخ البداية.'));
        return;
      }
      const activityFit: Record<string, string> = {};
      for (const act of ACTIVITIES) {
        const val = String(f.get(`fit_${act.key}`) || '');
        if (val !== 'yes' && val !== 'no') {
          setErr(L('Please answer Yes or No for all 3 hostel activities.', 'من فضلك جاوب بنعم أو لا على كل أنشطة الهوستل الـ 3.'));
          return;
        }
        activityFit[act.key] = val;
      }
      const superpowers = f.getAll('superpowers').map(String);
      body = {
        kind: 'volunteer',
        lang: ar ? 'ar' : 'en',
        website: String(f.get('website') || ''),
        fullName: String(f.get('fullName') || ''),
        originCountry: String(f.get('originCountry') || ''),
        phone: String(f.get('phone') || ''),
        volStartDate,
        volEndDate,
        languages: String(f.get('languages') || ''),
        superpowers,
        socialLink: String(f.get('socialLink') || ''),
        activityFit,
        experience: String(f.get('experience') || ''),
        why: String(f.get('why') || ''),
        note: String(f.get('note') || ''),
      };
    } else {
      const availability = f.getAll('availability').map(String);
      if (!availability.length) {
        setErr(L('Choose full-time and/or part-time.', 'اختار دوام كامل أو جزئي.'));
        return;
      }
      body = {
        ...Object.fromEntries([...f.entries()].filter(([k]) => k !== 'availability')),
        availability,
        kind: 'job',
        lang: ar ? 'ar' : 'en',
      };
    }

    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => null);
      if (d?.ok) {
        setDone({ name: String(f.get('fullName') || '').trim().split(' ')[0], kind });
        document.getElementById('apply')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        const m = ERR[d?.error];
        setErr(m ? (ar ? m[1] : m[0]) : L('Something went wrong. Try again or message us on WhatsApp.', 'حصلت مشكلة. جرب تاني أو كلمنا على واتساب.'));
      }
    } catch {
      setErr(L('No connection. Try again.', 'مفيش اتصال. جرب تاني.'));
    }
    setBusy(false);
  };

  const kindPicker = (
    <div className="jn-kind" role="radiogroup" aria-label={L('I want to', 'عايز')}>
      {(['job', 'volunteer'] as const).map((k) => (
        <label key={k} className={`cbx-opt ${kind === k ? 'on' : ''}`}>
          <input type="radio" name="kindPick" checked={kind === k} onChange={() => pickKind(k)} />
          <span>{k === 'job' ? L('Apply for a job (receptionist)', 'أقدّم على شغل (ريسبشن)') : L('Volunteer with us', 'أتطوع معاكم')}</span>
        </label>
      ))}
    </div>
  );

  if (done) {
    return (
      <div className="jn-done">
        <div className="cbx-tick" aria-hidden><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></div>
        <h3>{L(`Thank you, ${done.name}!`, `شكرًا يا ${done.name}!`)}</h3>
        <p>
          {done.kind === 'volunteer'
            ? L('We received your volunteer application! Our team will review it and reach out on WhatsApp if it’s a great match.', 'طلب التطوع وصلنا بنجاح! فريقنا هيراجعه ويكلمك على واتساب لو مناسب.')
            : L('We got your application. If your profile is a good match, we’ll contact you on WhatsApp for the next step.', 'طلبك وصلنا. لو مناسب هنكلمك على واتساب للخطوة الجاية.')}
        </p>
      </div>
    );
  }

  const field = (id: string, label: string, el: React.ReactNode, req = false) => (
    <div className="evb-field">
      <label htmlFor={id}>
        {label} {req && <span className="jn-req" aria-hidden>*</span>}
      </label>
      {el}
    </div>
  );

  if (kind === 'volunteer') {
    const today = new Date().toISOString().slice(0, 10);
    return (
      <form className="evb jn-form jn-vol-form" onSubmit={submit}>
        {kindPicker}
        <div className="jn-vol-intro">
          <b>{L('Welcome to the Villa Layla Hostel! 🌟', 'أهلاً بيك في فيلا ليلى هوستل! 🌟')}</b>
          <p>
            {L(
              'We love that you want to share your energy with us and our guests in Cairo. Fill out this quick form so we can get to know you better. No corporate boring stuff here—just tell us who you really are!',
              'مبسوطين إنك حابب تشاركنا طاقتك معانا ومع ضيوفنا في القاهرة. املا الفورم السريع ده عشان نتعرف عليك أكتر — بدون رسميات مملة، احكيلنا عن نفسك على طبيعتك!'
            )}
          </p>
        </div>

        <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="cbx-hp" />

        {field(
          'vl-name',
          L('What is your full name?', 'اسمك بالكامل إيه؟'),
          <input id="vl-name" name="fullName" required minLength={2} maxLength={80} autoComplete="name" />,
          true
        )}
        {field(
          'vl-origin',
          L('Where are you from?', 'إنت منين (البلد / المدينة)؟'),
          <input id="vl-origin" name="originCountry" required minLength={2} maxLength={120} placeholder={L('e.g. Germany, Egypt, Brazil…', 'مثال: مصر، ألمانيا، البرازيل…')} />,
          true
        )}
        {field(
          'vl-phone',
          L('WhatsApp Number', 'رقم الواتساب'),
          <input id="vl-phone" name="phone" type="tel" required minLength={7} maxLength={30} autoComplete="tel" dir="ltr" placeholder="+20 1xx xxx xxxx" />,
          true
        )}

        <div className="jn-dates">
          {field(
            'vl-start',
            L('When do you want to start volunteering?', 'عايز تبدأ تطوع إمتى؟'),
            <input id="vl-start" name="volStartDate" type="date" required min={today} />,
            true
          )}
          {field(
            'vl-end',
            L('When do you want to finish volunteering?', 'عايز تخلص تطوع إمتى؟'),
            <input id="vl-end" name="volEndDate" type="date" required min={today} />,
            true
          )}
        </div>

        {field(
          'vl-lang',
          L('What languages do you speak fluently?', 'إيه اللغات اللي بتتكلمها بطلاقة؟'),
          <input id="vl-lang" name="languages" required maxLength={1000} placeholder={L('e.g. English, Arabic, Spanish…', 'مثال: عربي، إنجليزي، إسباني…')} />,
          true
        )}

        <fieldset className="cbx-q">
          <legend>
            {L('Select your superpower!', 'اختار مهاراتك!')}
            <small>{L(' · Select all that apply', ' · تقدر تختار أكتر من واحدة')}</small>
          </legend>
          <div className="jn-checks">
            {SUPERPOWERS.map((sp) => (
              <label key={sp.key} className="cbx-opt jn-super-opt">
                <input type="checkbox" name="superpowers" value={sp.key} />
                <span>{sp.emoji} {ar ? sp.ar : sp.en}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {field(
          'vl-social',
          L('Share your Instagram or LinkedIn.', 'اكتب حساب إنستجرام أو لينكدإن بتاعك.'),
          <input id="vl-social" name="socialLink" required maxLength={300} dir="ltr" placeholder="@username or https://instagram.com/..." />,
          true
        )}

        <div className="jn-sec-head">
          <h3>{L('Hostel Activities', 'أنشطة الهوستل')}</h3>
          <p>{L('Cairo is all about social vibe. Which of these can you organize or lead confidently?', 'القاهرة كلها حياة وأجواء اجتماعية. أي من الأنشطة دي تقدر تنظمه أو تقوده بثقة؟')}</p>
        </div>

        <div className="jn-fit-list" role="group" aria-label={L('Activity Fit Questionnaire', 'استبيان الأنشطة')}>
          <div className="jn-fit-title">{L('Activity Fit Questionnaire', 'استبيان الأنشطة')} <span className="jn-req" aria-hidden>*</span></div>
          {ACTIVITIES.map((act) => (
            <div key={act.key} className="jn-fit-row">
              <span className="jn-fit-q">{ar ? act.ar : act.en}</span>
              <div className="jn-fit-opts">
                <label className="jn-fit-pill">
                  <input type="radio" name={`fit_${act.key}`} value="yes" required />
                  <span>{L('Yes! 🚀', 'نعم! 🚀')}</span>
                </label>
                <label className="jn-fit-pill">
                  <input type="radio" name={`fit_${act.key}`} value="no" />
                  <span>{L('No ☕', 'لا ☕')}</span>
                </label>
              </div>
            </div>
          ))}
        </div>

        {field(
          'vl-exp',
          L('If you answered "Yes" to anything above, tell us about your experience or ideas!', 'لو جاوبت «نعم» على أي نشاط فوق، احكيلنا عن خبرتك أو أفكارك!'),
          <textarea id="vl-exp" name="experience" rows={3} maxLength={2000} />
        )}

        <div className="jn-sec-head">
          <h3>{L('Motivation & Expectations', 'الدافع والتوقعات')}</h3>
        </div>

        {field(
          'vl-why',
          L('Why Cairo? And why Villa Layla Hostel specifically?', 'ليه القاهرة؟ وليه فيلا ليلى هوستل بالتحديد؟'),
          <textarea id="vl-why" name="why" required rows={4} maxLength={2000} />,
          true
        )}

        {field(
          'vl-note',
          L("Is there anything you'd like to tell us or share with us?", 'في حاجة تانية حابب تقولها أو تشاركها معانا؟'),
          <textarea id="vl-note" name="note" rows={3} maxLength={2000} />
        )}

        {err && <p className="form-msg evb-err" role="alert">{err}</p>}
        <button type="submit" className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy} aria-busy={busy}>
          {busy ? L('Sending…', 'بنبعت…') : L('Send volunteer application', 'ابعت طلب التطوع')}
        </button>
      </form>
    );
  }

  return (
    <form className="evb jn-form" onSubmit={submit}>
      {kindPicker}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="cbx-hp" />
      {field('jn-name', L('Full name', 'الاسم بالكامل'), <input id="jn-name" name="fullName" required minLength={2} maxLength={80} autoComplete="name" />, true)}
      {field('jn-birth', L('Date of birth', 'تاريخ الميلاد'), <input id="jn-birth" name="birthDate" type="date" required max={new Date().toISOString().slice(0, 10)} />, true)}
      {field('jn-phone', L('Phone number (WhatsApp preferred)', 'رقم الموبايل (ويفضّل واتساب)'), <input id="jn-phone" name="phone" type="tel" required minLength={7} maxLength={30} autoComplete="tel" dir="ltr" placeholder="+20 1xx xxx xxxx" />, true)}
      {field('jn-email', L('E-mail (optional)', 'الإيميل (اختياري)'), <input id="jn-email" name="email" type="email" autoComplete="email" dir="ltr" />)}
      {field('jn-lang', L('Which languages do you speak, and how well?', 'بتتكلم لغات إيه ومستواك في كل واحدة؟'), <textarea id="jn-lang" name="languages" required rows={3} maxLength={1000} placeholder={L('e.g. Arabic native, English fluent, French basic', 'مثال: عربي لغة أم، إنجليزي ممتاز، فرنساوي مبتدئ')} />, true)}
      {field('jn-exp', L('Any experience in reception, customer service or hospitality? If yes, tell us briefly.', 'عندك خبرة في الريسبشن أو خدمة العملاء أو الفنادق؟ لو آه احكيلنا باختصار.'), <textarea id="jn-exp" name="experience" required rows={4} maxLength={2000} />, true)}
      {field('jn-why', L('Why would you like to join the Villa Layla team?', 'ليه حابب تنضم لفريق فيلا ليلى؟'), <textarea id="jn-why" name="why" required rows={4} maxLength={2000} />, true)}
      <fieldset className="cbx-q">
        <legend>{L('Are you available for', 'متاح لـ')} <small>{L(' · choose one or both', ' · اختار واحد أو الاتنين')}</small></legend>
        <label className="cbx-opt"><input type="checkbox" name="availability" value="full_time" /> <span>{L('Full-time', 'دوام كامل')}</span></label>
        <label className="cbx-opt"><input type="checkbox" name="availability" value="part_time" /> <span>{L('Part-time', 'دوام جزئي')}</span></label>
      </fieldset>
      <fieldset className="cbx-q">
        <legend>{L('Are you OK with rotating shifts?', 'معندكش مشكلة في الشيفتات المتغيرة؟')}</legend>
        <label className="cbx-opt"><input type="radio" name="rotatingShifts" value="yes" required /> <span>{L('Yes, that’s fine', 'آه، عادي')}</span></label>
        <label className="cbx-opt"><input type="radio" name="rotatingShifts" value="no" /> <span>{L('No', 'لأ')}</span></label>
      </fieldset>
      {field('jn-start', L('When can you start?', 'تقدر تبدأ إمتى؟'), <input id="jn-start" name="startWhen" required maxLength={120} placeholder={L('e.g. right away, 1 December', 'مثال: على طول، أول ديسمبر')} />, true)}
      {field('jn-note', L('Anything else you’d like us to know? (optional)', 'حاجة تانية حابب تقولها؟ (اختياري)'), <textarea id="jn-note" name="note" rows={3} maxLength={2000} />)}
      {err && <p className="form-msg evb-err" role="alert">{err}</p>}
      <button type="submit" className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy} aria-busy={busy}>{busy ? L('Sending…', 'بنبعت…') : L('Send my application', 'ابعت طلبي')}</button>
    </form>
  );
}
