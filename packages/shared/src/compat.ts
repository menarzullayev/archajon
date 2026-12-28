// Moslik testi (compatibility test, B2): ten "this or that" questions. Each person answers about THEMSELVES; the score says how alike two answer sheets are.
// The copy lives here (not in the i18n dictionaries): the Mini App screen and the bot's notices read the same strings.
import type { Lang } from './i18n/index.js';

export const COMPAT_QUESTION_COUNT = 10;
/** an invite (and an unfinished test) lapses after this many days */
export const COMPAT_TTL_DAYS = 7;
/** a person opens at most this many invites that are still waiting for a partner */
export const COMPAT_OPEN_MAX = 3;

/** answer: 0 = Definitely A, 1 = Rather A, 2 = Rather B, 3 = Definitely B */
export type CompatAnswer = 0 | 1 | 2 | 3;

export interface CompatUi {
  title: string; intro: string; create: string; inviteHint: string; waiting: string;
  /** "{n}" is the number of questions the partner has answered */
  progress: string; answer: string; result: string; share: string; open: string; expired: string;
  joinTitle: string; join: string;
  /** bot notices: the inviter is told the partner joined; both are told the score ("{score}" is the percentage) */
  joined: string; done: string; btnOpen: string;
  same: string; close: string; apart: string;
  /** idea 48: the four categories the result is shown by, and the heading above them */
  byCategory: string; catRhythm: string; catTalk: string; catHome: string; catChoices: string;
  definitely: string; rather: string;
  /** the share text: "{score}" and "{same}" */
  shareText: string;
}

interface Item { title: string; a: string; b: string }
interface Copy { items: Item[]; ui: CompatUi }

const COPY: Record<Lang, Copy> = {
  uz: {
    items: [
      { title: 'Reja yoki oqim?', a: 'Hammasini reja qilaman', b: "Oqimga qo'shilaman" },
      { title: 'Tinglash yoki maslahat?', a: 'Tinglayman', b: 'Maslahat beraman' },
      { title: 'Uy yoki sayohat?', a: 'Uyda qolish', b: 'Sayohat' },
      { title: 'Erta yoki kech?', a: 'Erta turaman', b: "Kechgacha o'tiraman" },
      { title: 'Gap yoki sukunat?', a: 'Gapdon', b: 'Jimroq' },
      { title: 'Tejash yoki sarflash?', a: 'Tejayman', b: 'Sarflayman' },
      { title: 'Markaz yoki orqa qator?', a: 'Markazda', b: 'Orqada' },
      { title: 'Pishirish yoki tashqarida?', a: 'Uyda pishiraman', b: 'Tashqarida yeyman' },
      { title: 'Vaqtida yoki bemalol?', a: 'Doim vaqtida', b: 'Bemalol' },
      { title: 'Yurak yoki dalil?', a: 'Yuragimga ergashaman', b: 'Dalillarga ergashaman' },
    ],
    ui: {
      title: 'Moslik testi', intro: "10 ta savol, har biri ikki tomonli. Sen o'zing haqingda javob berasan, do'sting ham xuddi shunday. Natija — sizlar qanchalik o'xshashligingiz.",
      create: 'Taklif yaratish', inviteHint: "Havolani do'stingga yubor. U ochganda test boshlanadi.", waiting: "Do'stingni kutyapmiz…",
      progress: "Do'sting {n}/10 savolga javob berdi", answer: 'Javob ber', result: 'Natija', share: 'Ulashish', open: 'Ochish', expired: 'Bu taklif muddati tugagan',
      joinTitle: "Do'sting seni moslik testiga taklif qildi", join: 'Qo\'shilish',
      joined: "👫 Do'sting moslik testiga qo'shildi. Endi sen ham javob ber!", done: '💞 Moslik natijang tayyor: {score}%', btnOpen: 'Ochish',
      byCategory: "Toifalar bo'yicha", catRhythm: "Kun tartibi", catTalk: "Muloqot", catHome: "Uy va dam olish", catChoices: "Qarorlar va pul",
      same: 'bir xil', close: 'yaqin', apart: 'boshqacha', definitely: 'Aniq', rather: "Ko'proq",
      shareText: "Moslik: {score}% · {same}/10 bir xil javob. Sen ham sinab ko'r!",
    },
  },
  en: {
    items: [
      { title: 'Plans or flow?', a: 'I plan everything', b: 'I go with the flow' },
      { title: 'Listen or advise?', a: 'I listen', b: 'I give advice' },
      { title: 'Home or travel?', a: 'Stay home', b: 'Travel' },
      { title: 'Early or late?', a: 'Early bird', b: 'Night owl' },
      { title: 'Chat or quiet?', a: 'Chatterbox', b: 'Quiet one' },
      { title: 'Save or spend?', a: 'Save', b: 'Spend' },
      { title: 'Spotlight or back row?', a: 'Center stage', b: 'Back row' },
      { title: 'Cook or eat out?', a: 'Cook at home', b: 'Eat out' },
      { title: 'On time or relaxed?', a: 'Always on time', b: 'Relaxed' },
      { title: 'Heart or facts?', a: 'Follow my heart', b: 'Follow the facts' },
    ],
    ui: {
      title: 'Compatibility test', intro: '10 questions, each with two poles. You answer about yourself, your friend does the same. The result shows how alike you are.',
      create: 'Create an invite', inviteHint: 'Send the link to your friend. The test starts when they open it.', waiting: 'Waiting for your friend…',
      progress: 'Your friend answered {n}/10', answer: 'Answer', result: 'Result', share: 'Share', open: 'Open', expired: 'This invite has expired',
      joinTitle: 'Your friend invited you to a compatibility test', join: 'Join',
      joined: '👫 Your friend joined the compatibility test. Now answer too!', done: '💞 Your compatibility result is ready: {score}%', btnOpen: 'Open',
      byCategory: "By category", catRhythm: "Daily rhythm", catTalk: "Communication", catHome: "Home and leisure", catChoices: "Decisions and money",
      same: 'the same', close: 'close', apart: 'opposite', definitely: 'Definitely', rather: 'Rather',
      shareText: 'Compatibility: {score}% · {same}/10 the same. Try it too!',
    },
  },
  ru: {
    items: [
      { title: 'План или поток?', a: 'Всё планирую', b: 'Иду по течению' },
      { title: 'Слушать или советовать?', a: 'Слушаю', b: 'Советую' },
      { title: 'Дом или путешествие?', a: 'Дома', b: 'Путешествовать' },
      { title: 'Рано или поздно?', a: 'Жаворонок', b: 'Сова' },
      { title: 'Болтовня или тишина?', a: 'Болтун', b: 'Тихоня' },
      { title: 'Копить или тратить?', a: 'Коплю', b: 'Трачу' },
      { title: 'В центре или сзади?', a: 'В центре', b: 'Сзади' },
      { title: 'Готовить или ресторан?', a: 'Готовлю сам', b: 'В ресторан' },
      { title: 'Вовремя или спокойно?', a: 'Всегда вовремя', b: 'Спокойно' },
      { title: 'Сердце или факты?', a: 'Слушаю сердце', b: 'Верю фактам' },
    ],
    ui: {
      title: 'Тест совместимости', intro: '10 вопросов, у каждого два полюса. Ты отвечаешь о себе, друг — тоже. Результат покажет, насколько вы похожи.',
      create: 'Создать приглашение', inviteHint: 'Отправь ссылку другу. Тест начнётся, когда он её откроет.', waiting: 'Ждём друга…',
      progress: 'Друг ответил на {n}/10', answer: 'Ответить', result: 'Результат', share: 'Поделиться', open: 'Открыть', expired: 'Приглашение истекло',
      joinTitle: 'Друг пригласил тебя на тест совместимости', join: 'Присоединиться',
      joined: '👫 Друг присоединился к тесту. Теперь ответь и ты!', done: '💞 Результат совместимости готов: {score}%', btnOpen: 'Открыть',
      byCategory: "По категориям", catRhythm: "Распорядок дня", catTalk: "Общение", catHome: "Дом и отдых", catChoices: "Решения и деньги",
      same: 'совпало', close: 'близко', apart: 'разные', definitely: 'Точно', rather: 'Скорее',
      shareText: 'Совместимость: {score}% · {same}/10 совпадений. Проверь и ты!',
    },
  },
  kk: {
    items: [
      { title: 'Жоспар ма, ағын ба?', a: 'Бәрін жоспарлаймын', b: 'Ағынмен жүремін' },
      { title: 'Тыңдау ма, кеңес пе?', a: 'Тыңдаймын', b: 'Кеңес беремін' },
      { title: 'Үй ме, саяхат па?', a: 'Үйде қаламын', b: 'Саяхаттаймын' },
      { title: 'Ерте ме, кеш пе?', a: 'Ерте тұрамын', b: 'Түн құсымын' },
      { title: 'Сөйлеу ме, үнсіздік пе?', a: 'Сөйлегішпін', b: 'Үнсізмін' },
      { title: 'Үнемдеу ме, жұмсау ма?', a: 'Үнемдеймін', b: 'Жұмсаймын' },
      { title: 'Ортада ма, артта ма?', a: 'Ортада', b: 'Артта' },
      { title: 'Үйде аспаз ба, мейрамхана ма?', a: 'Үйде пісіремін', b: 'Мейрамханаға барамын' },
      { title: 'Уақытында ма, тыныш па?', a: 'Әрдайым уақытында', b: 'Тыныш' },
      { title: 'Жүрек пе, дәлел пе?', a: 'Жүрегіме ерөмін', b: 'Дәлелге сенемін' },
    ],
    ui: {
      title: 'Үйлесімділік тесті', intro: '10 сұрақ, әрқайсысында екі полюс. Сен өзің туралы жауап бересің, досың да солай. Нәтиже сендердің қаншалықты ұқсас екендіктеріңді көрсетеді.',
      create: 'Шақыру жасау', inviteHint: 'Сілтемені досыңа жібер. Ол ашқанда тест басталады.', waiting: 'Досыңды күтеміз…',
      progress: 'Досың {n}/10 сұраққа жауап берді', answer: 'Жауап беру', result: 'Нәтиже', share: 'Бөлісу', open: 'Ашу', expired: 'Шақырудың мерзімі өтті',
      joinTitle: 'Досың сені үйлесімділік тестіне шақырды', join: 'Қосылу',
      joined: '👫 Досың тестке қосылды. Енді сен де жауап бер!', done: '💞 Үйлесімділік нәтижең дайын: {score}%', btnOpen: 'Ашу',
      byCategory: "Санаттар бойынша", catRhythm: "Күн тәртібі", catTalk: "Қарым-қатынас", catHome: "Үй және демалыс", catChoices: "Шешімдер мен ақша",
      same: 'бірдей', close: 'жақын', apart: 'басқаша', definitely: 'Анық', rather: 'Көбіне',
      shareText: 'Үйлесімділік: {score}% · {same}/10 бірдей жауап. Сен де көр!',
    },
  },
  tg: {
    items: [
      { title: 'Нақша ё ҷараён?', a: 'Ҳамаашро нақша мекашам', b: 'Бо ҷараён меравам' },
      { title: 'Гӯш кардан ё маслиҳат?', a: 'Гӯш медиҳам', b: 'Маслиҳат медиҳам' },
      { title: 'Хона ё сафар?', a: 'Дар хона мемонам', b: 'Сафар мекунам' },
      { title: 'Субҳ ё шаб?', a: 'Субҳ бедорам', b: 'Шаб бедорам' },
      { title: 'Суханғӯ ё хомӯш?', a: 'Суханғӯ', b: 'Хомӯш' },
      { title: 'Ҷамъ кардан ё сарф?', a: 'Ҷамъ мекунам', b: 'Сарф мекунам' },
      { title: 'Дар марказ ё дар пушт?', a: 'Дар марказ', b: 'Дар пушт' },
      { title: 'Пухтан ё ошхона?', a: 'Дар хона мепазам', b: 'Ба ошхона меравам' },
      { title: 'Вақтшинос ё ором?', a: 'Ҳамеша вақтшинос', b: 'Ором' },
      { title: 'Дил ё далел?', a: 'Ба дили худ гӯш медиҳам', b: 'Ба далел бовар мекунам' },
    ],
    ui: {
      title: 'Санҷиши мутобиқат', intro: '10 савол, ҳар як ду қутб дорад. Ту дар бораи худат ҷавоб медиҳӣ, дӯстат низ ҳамин тавр. Натиҷа нишон медиҳад, ки шумо чӣ қадар монанд ҳастед.',
      create: 'Даъват сохтан', inviteHint: 'Пайвандро ба дӯстат фиристед. Санҷиш ҳангоми кушодани он оғоз мешавад.', waiting: 'Мо дӯстатро интизорем…',
      progress: 'Дӯсти шумо ба {n}/10 савол ҷавоб дод', answer: 'Ҷавоб диҳед', result: 'Натиҷа', share: 'Мубодила', open: 'Кушодан', expired: 'Муҳлати даъват гузашт',
      joinTitle: 'Дӯстат туро ба санҷиши мутобиқат даъват кард', join: 'Ҳамроҳ шудан',
      joined: '👫 Дӯсти шумо ба санҷиш ҳамроҳ шуд. Акнун ту ҳам ҷавоб деҳ!', done: '💞 Натиҷаи мутобиқати шумо омода аст: {score}%', btnOpen: 'Кушодан',
      byCategory: "Аз рӯи категорияҳо", catRhythm: "Тартиби рӯз", catTalk: "Муошират", catHome: "Хона ва истироҳат", catChoices: "Қарорҳо ва пул",
      same: 'якхела', close: 'наздик', apart: 'дигар', definitely: 'Албатта', rather: 'Бештар',
      shareText: 'Мутобиқат: {score}% · {same}/10 посух якхела. Ту ҳам санҷ!',
    },
  },
  tr: {
    items: [
      { title: 'Plan mı, akış mı?', a: 'Her şeyi planlarım', b: 'Akışa bırakırım' },
      { title: 'Dinlemek mi, öğüt mü?', a: 'Dinlerim', b: 'Öğüt veririm' },
      { title: 'Ev mi, seyahat mi?', a: 'Evde kalırım', b: 'Seyahat ederim' },
      { title: 'Erken mi, geç mi?', a: 'Erken kalkarım', b: 'Gece kuşuyum' },
      { title: 'Sohbet mi, sessizlik mi?', a: 'Konuşkanım', b: 'Sessizim' },
      { title: 'Biriktirmek mi, harcamak mı?', a: 'Biriktiririm', b: 'Harcarım' },
      { title: 'Merkez mi, arka sıra mı?', a: 'Merkezde', b: 'Arka sırada' },
      { title: 'Pişirmek mi, dışarıda yemek mi?', a: 'Evde pişiririm', b: 'Dışarıda yerim' },
      { title: 'Zamanında mı, rahat mı?', a: 'Hep zamanında', b: 'Rahat' },
      { title: 'Kalp mi, gerçekler mi?', a: 'İçgüdüme güvenirim', b: 'Gerçeklere güvenirim' },
    ],
    ui: {
      title: 'Uyum testi', intro: '10 soru, her birinin iki ucu var. Sen kendin hakkında cevap verirsin, arkadaşın da aynısını yapar. Sonuç ne kadar benzediğinizi gösterir.',
      create: 'Davet oluştur', inviteHint: 'Bağlantıyı arkadaşına gönder. Açtığında test başlar.', waiting: 'Arkadaşın bekleniyor…',
      progress: 'Arkadaşın {n}/10 soruyu yanıtladı', answer: 'Yanıtla', result: 'Sonuç', share: 'Paylaş', open: 'Aç', expired: 'Bu davetin süresi doldu',
      joinTitle: 'Arkadaşın seni bir uyum testine davet etti', join: 'Katıl',
      joined: '👫 Arkadaşın teste katıldı. Şimdi sen de yanıtla!', done: '💞 Uyum sonucun hazır: %{score}', btnOpen: 'Aç',
      byCategory: "Kategorilere göre", catRhythm: "Günlük düzen", catTalk: "İletişim", catHome: "Ev ve dinlenme", catChoices: "Kararlar ve para",
      same: 'aynı', close: 'yakın', apart: 'zıt', definitely: 'Kesinlikle', rather: 'Daha çok',
      shareText: 'Uyum: %{score} · {same}/10 aynı cevap. Sen de dene!',
    },
  },
  ar: {
    items: [
      { title: 'خطة أم عفوية؟', a: 'أخطط لكل شيء', b: 'أترك الأمور تجري' },
      { title: 'استماع أم نصيحة؟', a: 'أستمع', b: 'أنصح' },
      { title: 'البيت أم السفر؟', a: 'أفضل البيت', b: 'أفضل السفر' },
      { title: 'مبكر أم متأخر؟', a: 'أستيقظ مبكراً', b: 'أنا من محبي السهر' },
      { title: 'كلام أم هدوء؟', a: 'أحب الكلام', b: 'أميل إلى الهدوء' },
      { title: 'ادخار أم إنفاق؟', a: 'أدخر', b: 'أنفق' },
      { title: 'في الواجهة أم في الخلف؟', a: 'في الواجهة', b: 'في الخلف' },
      { title: 'الطبخ في البيت أم المطعم؟', a: 'أطبخ في البيت', b: 'أفضل المطعم' },
      { title: 'في الموعد أم براحة؟', a: 'دائماً في الموعد', b: 'براحة' },
      { title: 'القلب أم الحقائق؟', a: 'أتبع قلبي', b: 'أتبع الحقائق' },
    ],
    ui: {
      title: 'اختبار التوافق', intro: '10 أسئلة، لكل منها طرفان. تجيب عن نفسك، ويفعل صديقك الشيء نفسه. تُظهر النتيجة مدى تشابهكما.',
      create: 'إنشاء دعوة', inviteHint: 'أرسل الرابط إلى صديقك. يبدأ الاختبار حين يفتحه.', waiting: 'في انتظار صديقك…',
      progress: 'أجاب صديقك عن {n}/10 أسئلة', answer: 'أجب', result: 'النتيجة', share: 'مشاركة', open: 'فتح', expired: 'انتهت صلاحية هذه الدعوة',
      joinTitle: 'دعاك صديقك إلى اختبار التوافق', join: 'انضمام',
      joined: '👫 انضم صديقك إلى الاختبار. أجب أنت الآن!', done: '💞 نتيجة توافقك جاهزة: {score}%', btnOpen: 'فتح',
      byCategory: "حسب الفئات", catRhythm: "نظام اليوم", catTalk: "التواصل", catHome: "البيت والراحة", catChoices: "القرارات والمال",
      same: 'متطابق', close: 'قريب', apart: 'مختلف', definitely: 'بالتأكيد', rather: 'غالباً',
      shareText: 'التوافق: {score}% · {same}/10 إجابات متطابقة. جرّب أنت أيضاً!',
    },
  },
};

const copyOf = (lang: Lang): Copy => COPY[lang] ?? COPY.uz;

/** the question text for a language; an unknown language falls back to Uzbek, the product default */
export function compatItem(lang: Lang, position: number): Item {
  const item = copyOf(lang).items[position - 1];
  if (!item || position < 1) throw new RangeError('compat position out of range');
  return item;
}

/** every Moslik string of the screen and the bot notices, in the language asked for */
export function compatUi(lang: Lang): CompatUi {
  return copyOf(lang).ui;
}

/** the labels of the four answers, as the screen shows them: Definitely A, Rather A, Rather B, Definitely B */
export function compatScale(lang: Lang): [string, string] {
  const ui = copyOf(lang).ui;
  return [ui.definitely, ui.rather];
}

export type CompatLabel = 'same' | 'close' | 'apart';
/** Idea 48: the ten questions in four categories (positions 1..10): plans, mornings and time; listening, talking and the centre;
 *  home or travel and cooking; money and heart or facts. */
export type CompatCategory = 'rhythm' | 'talk' | 'home' | 'choices';
export const COMPAT_CATEGORIES: Readonly<Record<CompatCategory, readonly number[]>> = { rhythm: [1, 4, 9], talk: [2, 5, 7], home: [3, 8], choices: [6, 10] };

/** A pair of answers, one per question (position order). 3 points for the same answer, 2 for next door, 1 for two steps, 0 for opposite poles. */
export function compatScore(a: readonly number[], b: readonly number[]): { score: number; labels: CompatLabel[]; categories: { key: CompatCategory; score: number }[] } {
  if (a.length !== COMPAT_QUESTION_COUNT || b.length !== COMPAT_QUESTION_COUNT) throw new RangeError('compat sheets need 10 answers each');
  let points = 0;
  const labels: CompatLabel[] = [];
  for (let i = 0; i < COMPAT_QUESTION_COUNT; i++) {
    const d = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    points += 3 - d;
    labels.push(d === 0 ? 'same' : d === 1 ? 'close' : 'apart');
  }
  // the same 3/2/1/0 points, per category (a category's share of its own maximum)
  const categories = (Object.keys(COMPAT_CATEGORIES) as CompatCategory[]).map((key) => {
    const ps = COMPAT_CATEGORIES[key];
    const got = ps.reduce((n, p) => n + 3 - Math.abs((a[p - 1] ?? 0) - (b[p - 1] ?? 0)), 0);
    return { key, score: Math.round((got * 100) / (ps.length * 3)) };
  });
  return { score: Math.round((points * 100) / (COMPAT_QUESTION_COUNT * 3)), labels, categories };
}

/** the share text of a finished test, in the reader's language */
export function compatShareText(lang: Lang, score: number, same: number): string {
  return copyOf(lang).ui.shareText.replace('{score}', String(score)).replace('{same}', String(same));
}
