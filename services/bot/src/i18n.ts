export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg'] as const;
export type Lang = (typeof LANGS)[number];

export const LANG_NAMES: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English', kk: 'Қазақша', tg: 'Тоҷикӣ' };

export function pickLang(code: string | undefined | null): Lang {
  const base = code?.toLowerCase().split('-')[0];
  return (LANGS as readonly string[]).includes(base ?? '') ? (base as Lang) : 'uz';
}

type Key =
  | 'start' | 'startTree' | 'treeMissing' | 'archa' | 'archaNone' | 'top' | 'karta' | 'video' | 'maktub'
  | 'qorbobo' | 'qorboboPrivate' | 'lang' | 'langSet' | 'help' | 'paysupport' | 'privacy' | 'unknown'
  | 'nPaymentRefunded' | 'nRefundRejected' | 'nModRestrict' | 'nModRelief' | 'nAppealAccepted' | 'nAppealRejected' | 'nExportReady' | 'nExportFailed' | 'nGiftReceived' | 'nGuessReceived' | 'nJobDone' | 'nJobFailed' | 'btnDecision' | 'btnYourData' | 'sirGroup' | 'sirOpen' | 'sirPrivate' | 'btnSir' | 'supportAsk' | 'supportSaved' | 'supportCancelled' | 'supportLimit' | 'paidThanks' | 'payDelayed' | 'preCheckoutError' | 'tempError'
  | 'btnOpen' | 'btnPlay' | 'btnShare' | 'btnCreate' | 'btnQorbobo' | 'btnTop' | 'btnCard' | 'btnVideo' | 'btnLetters' | 'btnPrivacy'
  | 'inlineShareTitle' | 'inlineShareText' | 'inlineCreateTitle' | 'inlineCreateText';
type Dict = Record<Key, string>;

const uz: Dict = {
  start: "🎄 Archajon: do'stlaring seni qanchalik biladi? Archangni ochib, savollarga javob ber.",
  startTree: "🎄 Do'sting archasi tayyor! Savollarga javob berib, uni qanchalik bilishingni tekshir.",
  treeMissing: 'Bu archa topilmadi. Keling, o\'zingizniki bilan boshlaymiz.',
  archa: '🌲 Sening archang',
  archaNone: "Sening archang hali yo'q. Yaratib, do'stlaringga yubor.",
  top: '🏆 Reyting va viloyatlar',
  karta: '🎁 Ismli tabrik kartasi',
  video: '🎬 Video tabrik',
  maktub: '💌 Tilaklar qutisi (1-yanvar yarim tunda ochiladi)',
  qorbobo: "🎅 Qorbobo o'yini: botda davom eting.",
  qorboboPrivate: "🎅 Qorbobo o'yini guruhda o'ynaladi. Botni guruhga qo'shing va u yerda /qorbobo yuboring.",
  lang: '🌐 Tilni tanlang:',
  langSet: 'Til almashtirildi.',
  help: "❓ Yordam\n/start: archani ochish\n/archa: mening archam\n/top: reyting\n/karta: tabrik kartasi\n/video: video tabrik\n/maktub: tilaklar\n/qorbobo: guruhda o'yin\n/lang: til\n/paysupport: to'lov yordami\n/privacy: maxfiylik",
  nRefundRejected: "Qaytarish so'rovingiz ma'qullanmadi. Savol bo'lsa, /paysupport.",
  nPaymentRefunded: "↩️ To'lovingiz qaytarildi (Telegram Stars). Agar savol bo'lsa, /paysupport.",
  nModRestrict: "⚠️ Moderator qarori sizga tegishli. Rozi bo'lmasangiz, e'tiroz bildirishingiz mumkin.", nModRelief: '✅ Oldingi qaror bekor qilindi.',
  nAppealAccepted: "✅ E'tirozingiz qabul qilindi: qaror bekor qilindi.", nAppealRejected: "E'tirozingiz ko'rib chiqildi: qaror o'z kuchida qoldi.",
  nExportReady: "📦 Ma'lumotlaringiz tayyor. Yuklab olish havolasi 7 kun amal qiladi.", nExportFailed: "❌ Ma'lumotlarni tayyorlab bo'lmadi. Keyinroq qayta so'rang.",
  nGiftReceived: "🎁 Archangizga sovg'a keldi!", nGuessReceived: "🎯 Kimdir archangizni topishga urindi. Natijani ko'ring.",
  nJobDone: '✨ Buyurtmangiz tayyor.', nJobFailed: "❌ Buyurtmani bajarib bo'lmadi. Ballaringiz qaytariladi.", btnDecision: "📋 Qarorni ko'rish", btnYourData: "📦 Ma'lumotlarim",
  sirGroup: "🤫 Sizni bu guruh a'zosi deb tasdiqladim. Anonim sirlarni ochish uchun pastdagi tugmani bosing.", sirOpen: '🤫 Guruh sirlari', sirPrivate: "Bu buyruqni guruhda yuboring: bot sizni guruh a'zosi ekaningizni tasdiqlaydi.", btnSir: '🤫 Sirlarni ochish',
  supportAsk: "✍️ Muammoni bitta xabarda yozing (to'lov ID sini ham ilova qiling). Xabaringiz shifrlab saqlanadi. Bekor qilish: /cancel",
  supportSaved: '✅ Xabaringiz qabul qilindi. Javobni shu chatda olasiz.', supportCancelled: 'Bekor qilindi.',
  supportLimit: "Soatiga 5 tagacha xabar yuborish mumkin. Keyinroq urinib ko'ring.",
  paysupport: "💳 To'lov bo'yicha yordam: muammoni shu chatga yozing va to'lov ID sini (agar bor bo'lsa) ilova qiling. Stars to'lovlari Telegram orqali qaytariladi.",
  privacy: "🔒 Maxfiylik: biz faqat Telegram ID, ism, til va o'yin natijalarini saqlaymiz. Ma'lumotlar uchinchi tomonga sotilmaydi. Batafsil:",
  unknown: "Noma'lum buyruq. /help ni bosing.",
  paidThanks: "✅ To'lov qabul qilindi, rahmat!",
  payDelayed: "⏳ To'lov qabul qilindi, lekin ishlov biroz kechikmoqda. Hech narsa yo'qolmaydi; kechiksa /paysupport ga yozing.",
  preCheckoutError: "To'lovni hozir tasdiqlab bo'lmadi. Birozdan keyin urinib ko'ring.",
  tempError: "Vaqtinchalik xatolik. Birozdan keyin urinib ko'ring.",
  btnOpen: '🎄 Archani ochish', btnPlay: "🎯 O'ynash", btnShare: "📤 Do'stga yuborish", btnCreate: '✨ Archa yaratish',
  btnQorbobo: "🎅 Botda boshlash", btnTop: '🏆 Reyting', btnCard: '🎁 Karta', btnVideo: '🎬 Video', btnLetters: '💌 Tilaklar', btnPrivacy: '🔒 Maxfiylik',
  inlineShareTitle: '🎄 Archamni yuborish', inlineShareText: "🎄 Mening archam: meni qanchalik bilasan? Savollarga javob ber:",
  inlineCreateTitle: '✨ Archa yaratish', inlineCreateText: "🎄 Archajon: do'stlaring seni qanchalik biladi? Archa yarat:",
};
const ru: Dict = {
  start: '🎄 Archajon: как хорошо тебя знают друзья? Открой ёлку и ответь на вопросы.',
  startTree: '🎄 Ёлка друга готова! Ответь на вопросы и проверь, как хорошо ты его знаешь.',
  treeMissing: 'Эта ёлка не найдена. Начнём с твоей.',
  archa: '🌲 Твоя ёлка',
  archaNone: 'У тебя пока нет ёлки. Создай и отправь друзьям.',
  top: '🏆 Рейтинг и регионы',
  karta: '🎁 Открытка с именем',
  video: '🎬 Видеопоздравление',
  maktub: '💌 Ящик пожеланий (откроется 1 января в полночь)',
  qorbobo: '🎅 Игра Дед Мороз: продолжайте в боте.',
  qorboboPrivate: '🎅 Игра идёт в группе. Добавьте бота в группу и отправьте там /qorbobo.',
  lang: '🌐 Выберите язык:',
  langSet: 'Язык изменён.',
  help: '❓ Помощь\n/start: открыть ёлку\n/archa: моя ёлка\n/top: рейтинг\n/karta: открытка\n/video: видео\n/maktub: пожелания\n/qorbobo: игра в группе\n/lang: язык\n/paysupport: помощь по оплате\n/privacy: приватность',
  nRefundRejected: 'Ваш запрос на возврат отклонён. Вопросы: /paysupport.',
  nPaymentRefunded: '↩️ Ваш платёж возвращён (Telegram Stars). Вопросы: /paysupport.',
  nModRestrict: '⚠️ Принято решение модератора, касающееся вас. Если вы не согласны, можно подать апелляцию.', nModRelief: '✅ Прежнее решение отменено.',
  nAppealAccepted: '✅ Апелляция принята: решение отменено.', nAppealRejected: 'Апелляция рассмотрена: решение остаётся в силе.',
  nExportReady: '📦 Ваши данные готовы. Ссылка для скачивания действует 7 дней.', nExportFailed: '❌ Не удалось подготовить данные. Попробуйте запросить позже.',
  nGiftReceived: '🎁 Вашей ёлке прислали подарок!', nGuessReceived: '🎯 Кто-то прошёл ваш тест. Посмотрите результат.',
  nJobDone: '✨ Ваш заказ готов.', nJobFailed: '❌ Заказ выполнить не удалось. Баллы будут возвращены.', btnDecision: '📋 Посмотреть решение', btnYourData: '📦 Мои данные',
  sirGroup: '🤫 Я подтвердил, что вы участник этой группы. Нажмите кнопку, чтобы открыть анонимные секреты.', sirOpen: '🤫 Секреты группы', sirPrivate: 'Отправьте эту команду в группе: бот подтвердит, что вы её участник.', btnSir: '🤫 Открыть секреты',
  supportAsk: '✍️ Опишите проблему одним сообщением (приложите ID платежа). Сообщение хранится в зашифрованном виде. Отмена: /cancel',
  supportSaved: '✅ Сообщение принято. Ответ придёт в этот чат.', supportCancelled: 'Отменено.',
  supportLimit: 'Не более 5 сообщений в час. Попробуйте позже.',
  paysupport: '💳 Помощь по оплате: опишите проблему в этом чате и приложите ID платежа, если он есть. Платежи Stars возвращаются через Telegram.',
  privacy: '🔒 Приватность: мы храним только Telegram ID, имя, язык и результаты игры. Данные не продаются третьим лицам. Подробнее:',
  unknown: 'Неизвестная команда. Нажмите /help.',
  paidThanks: '✅ Оплата получена, спасибо!',
  payDelayed: '⏳ Оплата получена, но обработка немного задерживается. Ничего не потеряется; если долго, напишите /paysupport.',
  preCheckoutError: 'Сейчас не удалось подтвердить оплату. Попробуйте чуть позже.',
  tempError: 'Временная ошибка. Попробуйте чуть позже.',
  btnOpen: '🎄 Открыть ёлку', btnPlay: '🎯 Играть', btnShare: '📤 Отправить другу', btnCreate: '✨ Создать ёлку',
  btnQorbobo: '🎅 Начать в боте', btnTop: '🏆 Рейтинг', btnCard: '🎁 Открытка', btnVideo: '🎬 Видео', btnLetters: '💌 Пожелания', btnPrivacy: '🔒 Приватность',
  inlineShareTitle: '🎄 Отправить мою ёлку', inlineShareText: '🎄 Моя ёлка: как хорошо ты меня знаешь? Ответь на вопросы:',
  inlineCreateTitle: '✨ Создать ёлку', inlineCreateText: '🎄 Archajon: как хорошо тебя знают друзья? Создай ёлку:',
};
const en: Dict = {
  start: '🎄 Archajon: how well do your friends know you? Open your tree and answer the questions.',
  startTree: "🎄 Your friend's tree is ready! Answer the questions to see how well you know them.",
  treeMissing: "That tree wasn't found. Let's start with yours.",
  archa: '🌲 Your tree',
  archaNone: "You don't have a tree yet. Create one and send it to friends.",
  top: '🏆 Ranking and regions',
  karta: '🎁 Greeting card with a name',
  video: '🎬 Video greeting',
  maktub: '💌 Wishes box (opens at midnight on January 1)',
  qorbobo: '🎅 Santa game: continue in the bot.',
  qorboboPrivate: '🎅 The Santa game is played in a group. Add the bot to a group and send /qorbobo there.',
  lang: '🌐 Choose a language:',
  langSet: 'Language changed.',
  help: '❓ Help\n/start: open the tree\n/archa: my tree\n/top: ranking\n/karta: greeting card\n/video: video greeting\n/maktub: wishes\n/qorbobo: group game\n/lang: language\n/paysupport: payment help\n/privacy: privacy',
  nRefundRejected: 'Your refund request was declined. Questions: /paysupport.',
  nPaymentRefunded: '↩️ Your payment was refunded (Telegram Stars). Questions: /paysupport.',
  nModRestrict: '⚠️ A moderator decision concerns you. If you disagree, you can appeal it.', nModRelief: '✅ The earlier decision was reversed.',
  nAppealAccepted: '✅ Your appeal was accepted: the decision was reversed.', nAppealRejected: 'Your appeal was reviewed: the decision stands.',
  nExportReady: '📦 Your data is ready. The download link works for 7 days.', nExportFailed: '❌ We could not prepare your data. Please request it again later.',
  nGiftReceived: '🎁 Your tree received a gift!', nGuessReceived: '🎯 Someone took your quiz. See the result.',
  nJobDone: '✨ Your order is ready.', nJobFailed: '❌ The order could not be completed. Your points will be returned.', btnDecision: '📋 View the decision', btnYourData: '📦 My data',
  sirGroup: '🤫 I confirmed you are a member of this group. Tap the button to open the anonymous secrets.', sirOpen: '🤫 Group secrets', sirPrivate: 'Send this command in a group: the bot will confirm you are a member.', btnSir: '🤫 Open secrets',
  supportAsk: '✍️ Describe the problem in one message (include the payment ID). It is stored encrypted. Cancel: /cancel',
  supportSaved: '✅ Message received. You will get the answer in this chat.', supportCancelled: 'Cancelled.',
  supportLimit: 'At most 5 messages per hour. Please try again later.',
  paysupport: '💳 Payment help: describe the problem in this chat and attach the payment ID if you have one. Stars payments are refunded through Telegram.',
  privacy: '🔒 Privacy: we store only your Telegram ID, name, language and game results. Data is never sold to third parties. Details:',
  unknown: 'Unknown command. Tap /help.',
  paidThanks: '✅ Payment received, thank you!',
  payDelayed: '⏳ Payment received, but processing is a little delayed. Nothing is lost; if it takes long, write /paysupport.',
  preCheckoutError: "We couldn't confirm the payment right now. Please try again shortly.",
  tempError: 'Temporary error. Please try again shortly.',
  btnOpen: '🎄 Open the tree', btnPlay: '🎯 Play', btnShare: '📤 Send to a friend', btnCreate: '✨ Create a tree',
  btnQorbobo: '🎅 Start in the bot', btnTop: '🏆 Ranking', btnCard: '🎁 Card', btnVideo: '🎬 Video', btnLetters: '💌 Wishes', btnPrivacy: '🔒 Privacy',
  inlineShareTitle: '🎄 Send my tree', inlineShareText: '🎄 My tree: how well do you know me? Answer the questions:',
  inlineCreateTitle: '✨ Create a tree', inlineCreateText: '🎄 Archajon: how well do your friends know you? Create a tree:',
};
// kk and tg: short translations of the user-facing basics; missing nuance falls back to the same keys in uz.
const kk: Dict = {
  ...uz,
  start: '🎄 Archajon: достарың сені қаншалық біледі? Шыршаңды аш та, сұрақтарға жауап бер.',
  archa: '🌲 Сенің шыршаң', archaNone: 'Шыршаң әлі жоқ. Жасап, достарыңа жібер.',
  top: '🏆 Рейтинг және өңірлер', lang: '🌐 Тілді таңдаңыз:', langSet: 'Тіл өзгертілді.',
  help: '❓ Көмек\n/start /archa /top /karta /video /maktub /qorbobo /lang /paysupport /privacy',
  unknown: 'Белгісіз команда. /help басыңыз.', paidThanks: '✅ Төлем қабылданды, рахмет!',
  tempError: 'Уақытша қате. Кейінірек қайталап көріңіз.', btnOpen: '🎄 Шыршаны ашу', btnShare: '📤 Дөске жіберу', btnCreate: '✨ Шырша жасау',
};
const tg: Dict = {
  ...uz,
  start: '🎄 Archajon: дӯстонат туро то чӣ андоза мешиносанд? Арчаатро кушо ва ба саволҳо ҷавоб деҳ.',
  archa: '🌲 Арчаи ту', archaNone: 'Арчаи ту ҳоло нест. Бисоз ва ба дӯстон фиристон.',
  top: '🏆 Рейтинг ва минтақаҳо', lang: '🌐 Забонро интихоб кунед:', langSet: 'Забон иваз шуд.',
  help: '❓ Кумак\n/start /archa /top /karta /video /maktub /qorbobo /lang /paysupport /privacy',
  unknown: 'Фармони номаълум. /help-ро зер кунед.', paidThanks: '✅ Пардохт қабул шуд, ташаккур!',
  tempError: 'Хатои муваққатӣ. Баъдтар боз кӯшиш кунед.', btnOpen: '🎄 Кушодани арча', btnShare: '📤 Ба дӯст фиристодан', btnCreate: '✨ Сохтани арча',
};

export const DICTS: Record<Lang, Dict> = { uz, ru, en, kk, tg };
export const t = (lang: Lang, key: Key): string => DICTS[lang][key];
