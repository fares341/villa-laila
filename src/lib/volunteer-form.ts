export type SuperpowerKey =
  | 'social_butterfly'
  | 'content_creator'
  | 'artist'
  | 'reception'
  | 'clean'
  | 'garden';

export type ActivityKey =
  | 'city_tours'
  | 'social_nights'
  | 'daytime_workshops';

export const SUPERPOWERS: { key: SuperpowerKey; emoji: string; en: string; ar: string }[] = [
  { key: 'social_butterfly', emoji: '🦋', en: 'Social Butterfly (hosting events, chatting, welcoming)', ar: 'اجتماعي وودود (استضافة الإيفنتات، الدردشة، الترحيب)' },
  { key: 'content_creator', emoji: '📸', en: 'Content Creator (photos, TikTok, IG Reels)', ar: 'صانع محتوى (تصوير، تيك توك، ريلز إنستجرام)' },
  { key: 'artist', emoji: '🎨', en: 'The Artist (murals, decorating, crafts)', ar: 'فنان ومبدع (جداريات، ديكور، أعمال يدوية)' },
  { key: 'reception', emoji: '🔑', en: 'Reception (welcoming guests, check-ins, inquiries)', ar: 'ريسبشن (استقبال الضيوف، تسجيل الدخول، الاستفسارات)' },
  { key: 'clean', emoji: '🧹', en: 'Clean (keeping rooms tidy and fresh)', ar: 'ترتيب ونظافة (الحفاظ على الغرف منظمة ومرتبة)' },
  { key: 'garden', emoji: '🌿', en: 'Garden (watering plants, green space care)', ar: 'الحديقة (ريّ الزرع والاهتمام بالمساحات الخضراء)' },
];

export const ACTIVITIES: { key: ActivityKey; en: string; ar: string; shortEn: string }[] = [
  {
    key: 'city_tours',
    en: 'City & Walking Tours (Downtown walks, Cairo street food crawls, Nile felucca coordinators)',
    ar: 'جولات المدينة والمشي (وسط البلد، أكل الشارع، تنسيق رحلات الفلوكة في النيل)',
    shortEn: 'City & Walking Tours',
  },
  {
    key: 'social_nights',
    en: 'Social Night Events (karaoke, open mic nights, BBQs, and group cooking)',
    ar: 'السهرات والأنشطة الاجتماعية (كاريوكي، أوبن مايك، شواء، طبخ جماعي)',
    shortEn: 'Social Night Events',
  },
  {
    key: 'daytime_workshops',
    en: 'Daytime Workshops (yoga sessions, painting workshops)',
    ar: 'ورش العمل النهارية (جلسات يوجا، ورش رسم)',
    shortEn: 'Daytime Workshops',
  },
];

export const SUPERPOWER_KEYS = SUPERPOWERS.map((s) => s.key);
export const ACTIVITY_KEYS = ACTIVITIES.map((a) => a.key);

export function superpowerLabel(key: string, lang: 'en' | 'ar' = 'en') {
  const f = SUPERPOWERS.find((s) => s.key === key);
  if (!f) return key;
  return `${f.emoji} ${lang === 'ar' ? f.ar : f.en}`;
}

export function activityShortLabel(key: string) {
  return ACTIVITIES.find((a) => a.key === key)?.shortEn ?? key;
}

export function safeSocialHref(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^@[\w.]+$/.test(s)) return `https://instagram.com/${s.slice(1)}`;
  if (/^(www\.)?(instagram\.com|linkedin\.com|tiktok\.com)\//i.test(s)) return `https://${s}`;
  return null;
}
