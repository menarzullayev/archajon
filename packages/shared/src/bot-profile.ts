import type { Lang } from './i18n/index.js';

// ARCHA.65 P4: the bot profile per language (ChatGPT qadam-06, owner approves before it is applied).
// description ≤ 512 chars (empty chat, before /start), short description ≤ 120 chars (profile, shares, search).
export const BOT_NAME = 'Archajon';
export const DEFAULT_MENU_BUTTON = 'Archa yasash';   // P5: the global default (owner 2026-12-20: a person who never pressed /start has no tree yet); after /start the chat gets the localized menuButton / menuButtonNew

export const BOT_PROFILE: Record<Lang, { description: string; short: string }> = {
  uz: {
    description: [
      "🎄 Archajon — Yangi yil o'yini!",
      "🤔 Do'stlaring seni qanchalik biladi? 10 savolga javob ber, archang bezalsin.",
      "🎈 Havolani yubor — do'stlaring ismi yozilgan shar bo'lib archangga osiladi.",
      '🏆 Seni eng yaxshi bilgan do\'stlaring reytingda yuqoriga chiqadi.',
      "💌 Do'stlaring maxfiy maktub yozadi — 1-yanvar yarim tunda ochiladi.",
      "🎁 Ismli tabrik kartalari va guruhda o'yin.",
      "⭐ Ballar yig', kunlik marafonlarda qatnash.",
      '⏱ 1 daqiqa',
      '👇 Pastdagi «Start» tugmasini bos!',
    ].join('\n'),
    short: "🎄 10 savolda do'stlaring seni qanchalik bilishini sinab ko'r — archangga ismli sharlar osilsin! ✨",
  },
  ru: {
    description: [
      '🎄 Archajon — новогодняя игра!',
      '🤔 Насколько хорошо друзья тебя знают? Ответь на 10 вопросов — ёлка украсится.',
      '🎈 Отправь ссылку: на ёлке появятся шары с именами друзей.',
      '🏆 Кто знает тебя лучше, тот выше в рейтинге.',
      '💌 Друзья оставят тайные письма — они откроются 1 января в полночь.',
      '🎁 Именные открытки и игра в группах.',
      '⭐ Собирай баллы и участвуй в ежедневных марафонах.',
      '⏱ 1 минута',
      '👇 Нажми «Start» ниже!',
    ].join('\n'),
    short: '🎄 Проверь, насколько хорошо друзья тебя знают: ответь на 10 вопросов и укрась ёлку шарами с их именами! ✨',
  },
  en: {
    description: [
      '🎄 Archajon — a New Year game!',
      '🤔 How well do your friends know you? Answer 10 questions to decorate your tree.',
      "🎈 Share your link — baubles with your friends' names appear on your tree.",
      '🏆 The friends who know you best rise to the top of the leaderboard.',
      '💌 Friends can leave secret letters, revealed at midnight on January 1.',
      '🎁 Personalized greeting cards and group games.',
      '⭐ Earn points and join daily challenges.',
      '⏱ 1 minute',
      '👇 Tap “Start” below!',
    ].join('\n'),
    short: '🎄 See how well your friends know you! Answer 10 questions and decorate your tree with baubles bearing their names. ✨',
  },
  kk: {
    description: [
      '🎄 Archajon — Жаңа жыл ойыны!',
      '🤔 Достарың сені қаншалықты жақсы біледі? 10 сұраққа жауап беріп, шыршаңды безендір.',
      '🎈 Сілтемені жібер — достарыңның аты жазылған шарлар шыршаңа ілінеді.',
      '🏆 Сені жақсы білетін достарың рейтингте жоғары көтеріледі.',
      '💌 Достарың құпия хат жаза алады — хаттар 1 қаңтар түн ортасында ашылады.',
      '🎁 Аты жазылған құттықтау ашықхаттары және топтық ойын.',
      '⭐ Ұпай жинап, күнделікті марафондарға қатыс.',
      '⏱ 1 минут',
      '👇 Төмендегі «Start» түймесін бас!',
    ].join('\n'),
    short: '🎄 Достарың сені қаншалықты жақсы біледі? 10 сұраққа жауап беріп, шыршаңа олардың аты жазылған шарларды іл! ✨',
  },
  tg: {
    description: [
      '🎄 Archajon — бозии Соли нав!',
      '🤔 Дӯстҳоят туро то чӣ андоза хуб мешиносанд? Ба 10 савол ҷавоб деҳ ва арчаатро оро деҳ.',
      '🎈 Пайвандро фирист — тӯбчаҳо бо номи дӯстҳоят ба арчаат овезон мешаванд.',
      '🏆 Дӯстҳое, ки туро беҳтар мешиносанд, дар рейтинг боло мераванд.',
      '💌 Дӯстҳоят мактубҳои махфӣ менависанд — онҳо 1 январ, нисфи шаб кушода мешаванд.',
      '🎁 Кортҳои табрикии номдор ва бозӣ дар гурӯҳ.',
      '⭐ Хол ҷамъ кун ва дар марафонҳои ҳаррӯза иштирок намо.',
      '⏱ 1 дақиқа',
      '👇 Тугмаи «Start»-ро дар поён пахш кун!',
    ].join('\n'),
    short: '🎄 Бифаҳм, ки дӯстҳоят туро чӣ қадар хуб мешиносанд! Ба 10 савол ҷавоб деҳ ва арчаатро оро деҳ. ✨',
  },
  tr: {
    description: [
      '🎄 Archajon — Yeni Yıl oyunu!',
      '🤔 Arkadaşların seni ne kadar iyi tanıyor? 10 soruyu yanıtla, ağacın süslensin.',
      '🎈 Bağlantını paylaş — arkadaşlarının isimleri yazılı süsler ağacına asılsın.',
      '🏆 Seni en iyi tanıyan arkadaşların sıralamada yükselsin.',
      '💌 Arkadaşların gizli mektuplar yazsın — mektuplar 1 Ocak gece yarısı açılsın.',
      '🎁 İsimli tebrik kartları ve grup oyunu.',
      '⭐ Puan topla, günlük maratonlara katıl.',
      '⏱ 1 dakika',
      '👇 Aşağıdaki «Start» düğmesine bas!',
    ].join('\n'),
    short: '🎄 Arkadaşların seni ne kadar iyi tanıyor? 10 soruyu yanıtla, ağacını isimleri yazılı süslerle donat! ✨',
  },
  ar: {
    description: [
      '🎄 Archajon — لعبة رأس السنة!',
      '🤔 إلى أي مدى يعرفك أصدقاؤك؟ أجب عن 10 أسئلة لتزيّن شجرتك.',
      '🎈 أرسل الرابط — ستُعلّق على شجرتك كرات تحمل أسماء أصدقائك.',
      '🏆 يتصدر الترتيب الأصدقاء الذين يعرفونك أكثر.',
      '💌 يمكن لأصدقائك إرسال رسائل سرية تُفتح عند منتصف ليلة 1 يناير.',
      '🎁 بطاقات تهنئة بأسماء أصدقائك ولعب جماعي في المجموعات.',
      '⭐ اجمع النقاط وشارك في تحديات يومية.',
      '⏱ دقيقة واحدة',
      '👇 اضغط زر «Start» أدناه!',
    ].join('\n'),
    short: '🎄 اكتشف مدى معرفة أصدقائك بك! أجب عن 10 أسئلة وزيّن شجرتك بكرات تحمل أسماءهم. ✨',
  },
};
