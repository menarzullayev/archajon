import type { Lang } from './i18n.js';

/** Bot-only texts (idea 47's friend-answer digest and its buttons; idea 43's tree topic line and /start totals). They live here, not in the shared dictionaries,
 *  because the Mini App ships those dictionaries in its first bundle, which has a size budget. */
type Texts = { digest: string; toDigest: string; toEach: string; digestDone: string; eachDone: string; treeTopic: string; allTrees: string };
const TEXTS: Record<Lang, Texts> = {
  uz: { digest: "🎄 {n} ta do'st archangga javob berdi!", toDigest: "📥 Jamlab yuborilsin", toEach: "🔔 Har biri alohida", digestDone: "Endi do'st javoblari jamlab keladi: 3 soatda bir marta.", eachDone: "Endi har bir do'st javobi alohida keladi." , treeTopic: "🌲 Archa: {topic}", allTrees: "🌲 Archalaring: {trees} · do'stlar jami: {friends}"},
  ru: { digest: "🎄 {n} друзей ответили на твою ёлку!", toDigest: "📥 Присылать сводкой", toEach: "🔔 Каждый отдельно", digestDone: "Теперь ответы друзей приходят сводкой: раз в 3 часа.", eachDone: "Теперь каждый ответ друга приходит отдельно." , treeTopic: "🌲 Ёлка: {topic}", allTrees: "🌲 Ёлок: {trees} · друзей всего: {friends}"},
  en: { digest: "🎄 {n} friends answered your tree!", toDigest: "📥 Send as a digest", toEach: "🔔 Each one separately", digestDone: "Friend answers now come as a digest: once every 3 hours.", eachDone: "Each friend answer now comes on its own." , treeTopic: "🌲 Tree: {topic}", allTrees: "🌲 Trees: {trees} · friends in all: {friends}"},
  kk: { digest: "🎄 {n} дос шыршаңа жауап берді!", toDigest: "📥 Жинақтап жіберу", toEach: "🔔 Әрқайсысы бөлек", digestDone: "Енді достардың жауаптары жинақталып келеді: 3 сағатта бір рет.", eachDone: "Енді әр достың жауабы бөлек келеді." , treeTopic: "🌲 Шырша: {topic}", allTrees: "🌲 Шыршаларың: {trees} · барлық дос: {friends}"},
  tg: { digest: "🎄 {n} дӯст ба арчаат ҷавоб доданд!", toDigest: "📥 Ҷамъ карда фиристед", toEach: "🔔 Ҳар кадомаш алоҳида", digestDone: "Акнун ҷавобҳои дӯстон ҷамъ шуда меоянд: ҳар 3 соат як бор.", eachDone: "Акнун ҳар ҷавоби дӯст алоҳида меояд." , treeTopic: "🌲 Арча: {topic}", allTrees: "🌲 Арчаҳоят: {trees} · ҳамаи дӯстон: {friends}"},
  tr: { digest: "🎄 {n} arkadaşın ağacına cevap verdi!", toDigest: "📥 Toplu gönder", toEach: "🔔 Her biri ayrı", digestDone: "Arkadaş cevapları artık toplu geliyor: 3 saatte bir.", eachDone: "Artık her arkadaş cevabı ayrı geliyor." , treeTopic: "🌲 Ağaç: {topic}", allTrees: "🌲 Ağaçların: {trees} · toplam arkadaş: {friends}"},
  ar: { digest: "🎄 {n} من الأصدقاء أجابوا عن شجرتك!", toDigest: "📥 أرسلها مجمّعة", toEach: "🔔 كل واحدة على حدة", digestDone: "ستصلك إجابات الأصدقاء مجمّعة: مرة كل 3 ساعات.", eachDone: "ستصلك كل إجابة صديق على حدة." , treeTopic: "🌲 الشجرة: {topic}", allTrees: "🌲 أشجارك: {trees} · الأصدقاء معًا: {friends}"},
};
export const botText = (l: Lang, k: keyof Texts): string => (TEXTS[l] ?? TEXTS.uz)[k];
export const BOT_TEXT_LANGS = Object.keys(TEXTS) as Lang[];
