// Real room catalogue of Villa Layla, taken from the hostel's own website data feed
// (https://www.villalaylahostel.com/api/rooms, read 2026-10-14): names, descriptions, bed types,
// bathrooms, views and photos. Translations of the descriptions are ours.
// Bed counts for dorms come from the dorm names. Prices: the feed published only ONE price
// (18 for "Spacious 8-Bed Male Dormitory", currency not shown) — all other prices must be entered by the owner.

const IMG = 'https://tbb-prod-emea.imgix.net/attachments/room_type_photos/images/';
const p = (...ids: string[]) => ids.map((x) => IMG + x);

export type FeatureKey = 'ac' | 'hairdryer' | 'linen' | 'pool_view' | 'courtyard_view' | 'private_bath' | 'shared_bath' | 'private_external_bath' | 'terrace' | 'pool_access';
export const FEATURES: Record<FeatureKey, Record<'en' | 'es' | 'fr' | 'ar', string>> = {
  ac: { en: 'Air conditioning', es: 'Aire acondicionado', fr: 'Climatisation', ar: 'تكييف' },
  hairdryer: { en: 'Hairdryer', es: 'Secador de pelo', fr: 'Sèche-cheveux', ar: 'مجفف شعر' },
  linen: { en: 'Linen and towels provided', es: 'Ropa de cama y toallas incluidas', fr: 'Draps et serviettes fournis', ar: 'مفارش ومناشف' },
  pool_view: { en: 'Pool view', es: 'Vista a la piscina', fr: 'Vue sur la piscine', ar: 'إطلالة على المسبح' },
  courtyard_view: { en: 'Courtyard view', es: 'Vista al patio', fr: 'Vue sur la cour', ar: 'إطلالة على الفناء' },
  private_bath: { en: 'Private bathroom', es: 'Baño privado', fr: 'Salle de bain privée', ar: 'حمام خاص' },
  shared_bath: { en: 'Shared bathroom', es: 'Baño compartido', fr: 'Salle de bain partagée', ar: 'حمام مشترك' },
  private_external_bath: { en: 'Private bathroom outside the room', es: 'Baño privado fuera de la habitación', fr: 'Salle de bain privée hors de la chambre', ar: 'حمام خاص خارج الغرفة' },
  terrace: { en: 'Terrace', es: 'Terraza', fr: 'Terrasse', ar: 'تراس' },
  pool_access: { en: 'Pool access', es: 'Acceso a la piscina', fr: 'Accès à la piscine', ar: 'وصول للمسبح' },
};

type L4 = Record<'en' | 'es' | 'fr' | 'ar', string>;
export type CatalogRoom = {
  ref: string; code: string; kind: 'dorm' | 'private'; gender: 'mixed' | 'female' | 'male';
  name: L4; description: L4; bed: L4; sleeps: number; beds?: number; features: FeatureKey[]; photos: string[]; publishedPrice?: number;
};

const king: L4 = { en: 'King bed', es: 'Cama king', fr: 'Lit king size', ar: 'سرير كينج' };
const dblShared: L4 = { en: 'King-size double room with shared bathroom.', es: 'Habitación doble con cama king y baño compartido.', fr: 'Chambre double avec lit king size et salle de bain partagée.', ar: 'غرفة مزدوجة بسرير كينج وحمام مشترك.' };
const dblPrivate: L4 = { en: 'King-size double room with private bathroom.', es: 'Habitación doble con cama king y baño privado.', fr: 'Chambre double avec lit king size et salle de bain privée.', ar: 'غرفة مزدوجة بسرير كينج وحمام خاص.' };
const bunk: L4 = { en: 'Bunk beds', es: 'Literas', fr: 'Lits superposés', ar: 'أسرّة بطابقين' };

export const CATALOG: CatalogRoom[] = [
  // ───────── private rooms ─────────
  { ref: '390366', code: 'sheherazade', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Sheherazade', es: 'Sheherazade', fr: 'Shéhérazade', ar: 'شهرزاد' }, description: dblPrivate,
    features: ['private_bath', 'ac', 'hairdryer', 'linen'],
    publishedPrice: 75, photos: ['/photos/rooms/private_Sheherazade/01_Sheherazade.jpg', '/photos/rooms/private_Sheherazade/02_Sheherazade.jpg', '/photos/rooms/private_Sheherazade/03_Sheherazade.jpg', '/photos/rooms/private_Sheherazade/04_Sheherazade.jpg', '/photos/rooms/private_Sheherazade/05_Sheherazade.jpg', '/photos/rooms/private_Sheherazade/06_Sheherazade.jpg'] },
  { ref: '428176', code: 'ibn-battuta', kind: 'private', gender: 'mixed', sleeps: 2, bed: { en: 'Queen bed', es: 'Cama queen', fr: 'Lit queen size', ar: 'سرير كوين' },
    name: { en: 'Ibn Battuta', es: 'Ibn Battuta', fr: 'Ibn Battûta', ar: 'ابن بطوطة' },
    description: { en: 'Queen-size double room with private bathroom.', es: 'Habitación doble con cama queen y baño privado.', fr: 'Chambre double avec lit queen size et salle de bain privée.', ar: 'غرفة مزدوجة بسرير كوين وحمام خاص.' },
    features: ['private_bath'],
    publishedPrice: 65, photos: ['/photos/rooms/private_Ibn_Battuta/01_Ibn_Battuta.jpg', '/photos/rooms/private_Ibn_Battuta/02_Ibn_Battuta.jpg', '/photos/rooms/private_Ibn_Battuta/03_Ibn_Battuta.jpg', '/photos/rooms/private_Ibn_Battuta/04_Ibn_Battuta.jpg', '/photos/rooms/private_Ibn_Battuta/05_Ibn_Battuta.jpg', '/photos/rooms/private_Ibn_Battuta/06_Ibn_Battuta.jpg'] },
  { ref: '428189', code: 'mamluk', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Mamluk', es: 'Mameluco', fr: 'Mamelouk', ar: 'مملوك' }, description: dblPrivate, features: ['private_bath'],
    publishedPrice: 64, photos: ['/photos/rooms/private_Mamluk/01_Mamluk.jpg', '/photos/rooms/private_Mamluk/02_Mamluk.jpg', '/photos/rooms/private_Mamluk/03_Mamluk.jpg', '/photos/rooms/private_Mamluk/04_Mamluk.jpg', '/photos/rooms/private_Mamluk/05_Mamluk.jpg', '/photos/rooms/private_Mamluk/06_Mamluk.jpg'] },
  { ref: '428188', code: 'golden-room', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Golden Room', es: 'Habitación Dorada', fr: 'Chambre Dorée', ar: 'الغرفة الذهبية' }, description: dblPrivate, features: ['private_bath'],
    publishedPrice: 49, photos: ['/photos/rooms/private_Golden_Room/01_Golden_Room.jpg', '/photos/rooms/private_Golden_Room/02_Golden_Room.jpg', '/photos/rooms/private_Golden_Room/03_Golden_Room.jpg', '/photos/rooms/private_Golden_Room/04_Golden_Room.jpg', '/photos/rooms/private_Golden_Room/05_Golden_Room.jpg', '/photos/rooms/private_Golden_Room/06_Golden_Room.jpg'] },
  { ref: '428185', code: 'french-lady', kind: 'private', gender: 'mixed', sleeps: 2, bed: { en: 'King bed or twin beds', es: 'Cama king o dos camas', fr: 'Lit king size ou lits jumeaux', ar: 'سرير كينج أو سريران منفصلان' },
    name: { en: 'French Lady', es: 'La Dama Francesa', fr: 'La Dame Française', ar: 'السيدة الفرنسية' }, description: dblPrivate, features: ['private_bath'],
    publishedPrice: 75, photos: ['/photos/rooms/private_French_Lady/01_French_Lady.jpg', '/photos/rooms/private_French_Lady/02_French_Lady.jpg', '/photos/rooms/private_French_Lady/03_French_Lady.jpg', '/photos/rooms/private_French_Lady/04_French_Lady.jpg', '/photos/rooms/private_French_Lady/05_French_Lady.jpg', '/photos/rooms/private_French_Lady/06_French_Lady.jpg'] },
  { ref: '428186', code: 'folklore', kind: 'private', gender: 'mixed', sleeps: 2, bed: { en: 'Two single beds', es: 'Dos camas individuales', fr: 'Deux lits simples', ar: 'سريران فرديان' },
    name: { en: 'Folklore', es: 'Folclore', fr: 'Folklore', ar: 'فولكلور' },
    description: { en: 'Twin room with a private bathroom just outside, and pool access.', es: 'Habitación con dos camas, baño privado justo fuera y acceso a la piscina.', fr: 'Chambre à deux lits, salle de bain privée juste à côté et accès à la piscine.', ar: 'غرفة بسريرين، حمام خاص بجوارها مباشرة، ووصول للمسبح.' },
    features: ['private_external_bath', 'pool_view', 'pool_access'],
    publishedPrice: 65, photos: ['/photos/rooms/private_Folklore/01_Folklore.jpg', '/photos/rooms/private_Folklore/02_Folklore.jpg', '/photos/rooms/private_Folklore/03_Folklore.jpg', '/photos/rooms/private_Folklore/04_Folklore.jpg', '/photos/rooms/private_Folklore/05_Folklore.jpg', '/photos/rooms/private_Folklore/06_Folklore.jpg'] },
  { ref: '390375', code: 'violet', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Violet', es: 'Violeta', fr: 'Violette', ar: 'فيوليت' }, description: dblShared, features: ['shared_bath', 'ac', 'hairdryer', 'linen'],
    publishedPrice: 59, photos: ['/photos/rooms/private_Violet/01_Violet.jpg', '/photos/rooms/private_Violet/02_Violet.jpg', '/photos/rooms/private_Violet/03_Violet.jpg', '/photos/rooms/private_Violet/04_Violet.jpg', '/photos/rooms/private_Violet/05_Violet.jpg', '/photos/rooms/private_Violet/06_Violet.jpg'] },
  { ref: '391967', code: 'islamic', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Islamic', es: 'Islámica', fr: 'Islamique', ar: 'الإسلامية' }, description: dblShared, features: ['shared_bath'],
    publishedPrice: 49, photos: ['/photos/rooms/private_Islamic/01_Islamic.jpg', '/photos/rooms/private_Islamic/02_Islamic.jpg', '/photos/rooms/private_Islamic/03_Islamic.jpg', '/photos/rooms/private_Islamic/04_Islamic.jpg', '/photos/rooms/private_Islamic/05_Islamic.jpg', '/photos/rooms/private_Islamic/06_Islamic.jpg'] },
  { ref: '391968', code: 'amira', kind: 'private', gender: 'mixed', sleeps: 2, bed: king,
    name: { en: 'Amira', es: 'Amira', fr: 'Amira', ar: 'أميرة' }, description: dblShared, features: ['shared_bath'],
    publishedPrice: 59, photos: ['/photos/rooms/private_Amira/01_Amira.jpg', '/photos/rooms/private_Amira/02_Amira.jpg', '/photos/rooms/private_Amira/03_Amira.jpg', '/photos/rooms/private_Amira/04_Amira.jpg', '/photos/rooms/private_Amira/05_Amira.jpg', '/photos/rooms/private_Amira/06_Amira.jpg'] },
  { ref: '390370', code: 'triple', kind: 'private', gender: 'mixed', sleeps: 3, bed: { en: 'King bed and a single bed', es: 'Cama king y una individual', fr: 'Lit king size et un lit simple', ar: 'سرير كينج وسرير فردي' },
    name: { en: 'Triple', es: 'Triple', fr: 'Triple', ar: 'الثلاثية' },
    description: { en: 'King bed plus a single bed, shared bathroom and a terrace.', es: 'Cama king más una individual, baño compartido y terraza.', fr: 'Lit king size et lit simple, salle de bain partagée et terrasse.', ar: 'سرير كينج وسرير فردي، حمام مشترك وتراس.' },
    features: ['terrace', 'shared_bath', 'ac', 'hairdryer', 'linen'],
    publishedPrice: 59, photos: ['/photos/rooms/private_Triple/01_Triple.jpg', '/photos/rooms/private_Triple/02_Triple.jpg', '/photos/rooms/private_Triple/03_Triple.jpg', '/photos/rooms/private_Triple/04_Triple.jpg', '/photos/rooms/private_Triple/05_Triple.jpg', '/photos/rooms/private_Triple/06_Triple.jpg', '/photos/rooms/private_Triple/07_Triple.jpg'] },
  // ───────── dorms (priced per bed) ─────────
  { ref: '390357', code: 'female-dorm-8', kind: 'dorm', gender: 'female', sleeps: 1, beds: 8, bed: bunk,
    name: { en: 'Spacious 8-bed female dorm', es: 'Dormitorio femenino amplio de 8 camas', fr: 'Grand dortoir féminin de 8 lits', ar: 'عنبر بنات واسع ٨ أسرّة' },
    description: { en: 'A bed in a spacious women-only dorm overlooking the pool.', es: 'Una cama en un amplio dormitorio solo para mujeres con vista a la piscina.', fr: 'Un lit dans un grand dortoir réservé aux femmes, avec vue sur la piscine.', ar: 'سرير في عنبر واسع للسيدات فقط بإطلالة على المسبح.' },
    features: ['pool_view', 'ac', 'hairdryer', 'linen', 'shared_bath'],
    publishedPrice: 18, photos: ['/photos/rooms/dorm_Spacious_8-Bed_Female_Dormitory/01_Spacious_8-Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Female_Dormitory/02_Spacious_8-Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Female_Dormitory/03_Spacious_8-Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Female_Dormitory/04_Spacious_8-Bed_Female_Dormitory.jpg'] },
  { ref: '391901', code: 'female-dorm-6', kind: 'dorm', gender: 'female', sleeps: 1, beds: 6, bed: { en: 'Beds', es: 'Camas', fr: 'Lits', ar: 'أسرّة' },
    name: { en: '6-bed female dorm', es: 'Dormitorio femenino de 6 camas', fr: 'Dortoir féminin de 6 lits', ar: 'عنبر بنات ٦ أسرّة' },
    description: { en: 'A bed in a smaller women-only dorm facing the courtyard.', es: 'Una cama en un dormitorio más pequeño solo para mujeres, con vista al patio.', fr: 'Un lit dans un petit dortoir réservé aux femmes, côté cour.', ar: 'سرير في عنبر أصغر للسيدات فقط يطل على الفناء.' },
    features: ['courtyard_view', 'shared_bath'],
    publishedPrice: 18, photos: ['/photos/rooms/dorm_6_Bed_Female_Dormitory/01_6_Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_6_Bed_Female_Dormitory/02_6_Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_6_Bed_Female_Dormitory/03_6_Bed_Female_Dormitory.jpg', '/photos/rooms/dorm_6_Bed_Female_Dormitory/04_6_Bed_Female_Dormitory.jpg'] },
  { ref: '391097', code: 'male-dorm-8-pool', kind: 'dorm', gender: 'male', sleeps: 1, beds: 8, bed: bunk, publishedPrice: 18,
    name: { en: 'Spacious 8-bed male dorm', es: 'Dormitorio masculino amplio de 8 camas', fr: 'Grand dortoir masculin de 8 lits', ar: 'عنبر شباب واسع ٨ أسرّة' },
    description: { en: 'A bunk in a spacious men-only dorm overlooking the pool.', es: 'Una litera en un amplio dormitorio solo para hombres con vista a la piscina.', fr: 'Un lit superposé dans un grand dortoir réservé aux hommes, vue sur la piscine.', ar: 'سرير في عنبر واسع للرجال فقط بإطلالة على المسبح.' },
    features: ['pool_view', 'shared_bath'],
    photos: ['/photos/rooms/dorm_Spacious_8-Bed_Male_Dormitory/01_Spacious_8-Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Male_Dormitory/02_Spacious_8-Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Male_Dormitory/03_Spacious_8-Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Male_Dormitory/04_Spacious_8-Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_Spacious_8-Bed_Male_Dormitory/05_Spacious_8-Bed_Male_Dormitory.jpg'] },
  { ref: '390372', code: 'male-dorm-8', kind: 'dorm', gender: 'male', sleeps: 1, beds: 8, bed: { en: 'Single beds', es: 'Camas individuales', fr: 'Lits simples', ar: 'أسرّة فردية' },
    name: { en: '8-bed male dorm', es: 'Dormitorio masculino de 8 camas', fr: 'Dortoir masculin de 8 lits', ar: 'عنبر شباب ٨ أسرّة' },
    description: { en: 'A bed in a men-only dorm with air conditioning.', es: 'Una cama en un dormitorio solo para hombres con aire acondicionado.', fr: 'Un lit dans un dortoir réservé aux hommes, climatisé.', ar: 'سرير في عنبر للرجال فقط مكيّف.' },
    features: ['ac', 'hairdryer', 'linen', 'shared_bath'],
    publishedPrice: 17, photos: ['/photos/rooms/dorm_8_Bed_Male_Dormitory/01_8_Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_8_Bed_Male_Dormitory/02_8_Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_8_Bed_Male_Dormitory/03_8_Bed_Male_Dormitory.jpg', '/photos/rooms/dorm_8_Bed_Male_Dormitory/04_8_Bed_Male_Dormitory.jpg'] },
  { ref: '391093', code: 'mixed-dorm-10', kind: 'dorm', gender: 'mixed', sleeps: 1, beds: 10, bed: bunk,
    name: { en: '10-bed mixed dorm', es: 'Dormitorio mixto de 10 camas', fr: 'Dortoir mixte de 10 lits', ar: 'عنبر مختلط ١٠ أسرّة' },
    description: { en: 'A bunk bed in the mixed dorm.', es: 'Una litera en el dormitorio mixto.', fr: 'Un lit superposé dans le dortoir mixte.', ar: 'سرير بطابقين في العنبر المختلط.' },
    features: ['shared_bath'],
    publishedPrice: 17, photos: ['/photos/rooms/dorm_10_Bed_Mixed_Dormitory/01_10_Bed_Mixed_Dormitory.jpg', '/photos/rooms/dorm_10_Bed_Mixed_Dormitory/02_10_Bed_Mixed_Dormitory.jpg', '/photos/rooms/dorm_10_Bed_Mixed_Dormitory/03_10_Bed_Mixed_Dormitory.jpg', '/photos/rooms/dorm_10_Bed_Mixed_Dormitory/04_10_Bed_Mixed_Dormitory.jpg'] },
];

/** imgix resize helper (works for the catalogue photos; other URLs are returned unchanged). */
export const sized = (url: string, w: number) => (url.includes('imgix.net') ? `${url}?w=${w}&auto=format&fit=crop` : url);
