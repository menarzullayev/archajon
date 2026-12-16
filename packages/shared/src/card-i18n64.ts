// ARCHA.64: the texts the second card decision added (sign-off, own wish, one-purchase premium designs). Same rule as card-i18n.ts: every language has every key,
// with the same {placeholders} (test/card.test.ts). kk and tg are Cyrillic only.
import type { Lang } from './i18n/index.js';

export interface CardTexts64 {
  /** the sign-off line drawn on the card; {name} is the sender's name */
  signLine: string;
  signNow: string; signNone: string; signPrompt: string; btnSignOther: string; btnSignOff: string; btnSignMine: string;
  btnEdit: string; editAsk: string; btnEditName: string; btnEditSign: string;
  btnOwnWish: string; askOwnWish: string; ownWishLong: string; ownWishLink: string; ownWishBlocked: string;
  btnFont: string;
  /** the title of the Stars invoice that opens every premium design */
  packTitle: string;
  /** K3: the sample of the animation */
  sampling: string; sampleCaption: string; btnVideoPoints: string; btnVideoStars: string; sampleFail: string;
  unlockAskAll: string; btnUnlockPoints: string; unlockedAll: string; unlockPointsFail: string; unlockNoPoints: string;
}

const uz: CardTexts64 = {
  signLine: 'Hurmat bilan, {name}',
  signNow: "✍️ Kartadagi imzo: «{line}»", signNone: "✍️ Hozir kartada imzo yo'q.", signPrompt: "Imzo uchun ismni yozing (masalan: Aziza).",
  btnSignOther: '✍️ Boshqa ism', btnSignOff: '🚫 Imzosiz', btnSignMine: '👤 Telegramdagi ismim',
  btnEdit: "✏️ O'zgartirish", editAsk: "Nimani o'zgartiramiz?", btnEditName: '👤 Qabul qiluvchi ismi', btnEditSign: '✍️ Imzo',
  btnOwnWish: "✍️ O'z tilagim", askOwnWish: "✍️ O'z tilagingizni yozing (200 belgigacha). Havola va @username bo'lmasin.", ownWishLong: 'Tilak uzun: 200 belgigacha yozing.', ownWishLink: "Tilakda havola yoki @username bo'lmasin. Qaytadan yozing.", ownWishBlocked: "Bu tilakni ishlatib bo'lmadi. Boshqasini yozing.",
  btnFont: '🔤 Shrift', packTitle: 'Barcha premium dizaynlar', sampling: '⏳ Namuna tayyorlanmoqda...', sampleCaption: '🎬 Namuna: 3 soniya, suv belgili. To\'liq video: musiqa bilan, 6 soniya, suv belgisiz. Narxi: {points} ball yoki ⭐{stars} (⭐ to\'lovdan keyin {points} ball qo\'shiladi, so\'ng 🪙 tugmasini bosing).', btnVideoPoints: '🪙 {points} ball bilan to\'liq video', btnVideoStars: '⭐ {stars} bilan to\'liq video', sampleFail: 'Namunani tayyorlab bo\'lmadi. Birozdan keyin qayta urinib ko\'ring.',
  unlockAskAll: "🔒 «{design}» premium dizayn. Bir marta to'lang: barcha {n} premium dizayn cheksiz ochiladi.", btnUnlockPoints: '🪙 {points} ball bilan ochish', unlockedAll: '✅ Barcha premium dizaynlar ochildi. Endi cheksiz.', unlockPointsFail: "Ochib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", unlockNoPoints: "Ball yetmaydi: {points} ball kerak.",
};
const ru: CardTexts64 = {
  signLine: 'С уважением, {name}',
  signNow: '✍️ Подпись на открытке: «{line}»', signNone: '✍️ Сейчас подписи на открытке нет.', signPrompt: 'Напишите имя для подписи (например: Азиза).',
  btnSignOther: '✍️ Другое имя', btnSignOff: '🚫 Без подписи', btnSignMine: '👤 Моё имя в Telegram',
  btnEdit: '✏️ Изменить', editAsk: 'Что изменить?', btnEditName: '👤 Имя получателя', btnEditSign: '✍️ Подпись',
  btnOwnWish: '✍️ Своё пожелание', askOwnWish: '✍️ Напишите своё пожелание (до 200 знаков). Без ссылок и @username.', ownWishLong: 'Пожелание длинное: не больше 200 знаков.', ownWishLink: 'В пожелании не должно быть ссылок и @username. Напишите ещё раз.', ownWishBlocked: 'Это пожелание использовать нельзя. Напишите другое.',
  btnFont: '🔤 Шрифт', packTitle: 'Все премиум-дизайны', sampling: '⏳ Готовим образец...', sampleCaption: '🎬 Образец: 3 секунды, с водяным знаком. Полное видео: с музыкой, 6 секунд, без водяного знака. Цена: {points} балла или ⭐{stars} (после оплаты ⭐ на баланс придут {points} балла, затем нажмите 🪙).', btnVideoPoints: '🪙 Полное видео за {points} балла', btnVideoStars: '⭐ Полное видео за {stars}', sampleFail: 'Не удалось подготовить образец. Попробуйте чуть позже.',
  unlockAskAll: '🔒 «{design}» — премиум-дизайн. Заплатите один раз: откроются все {n} премиум-дизайнов без ограничений.', btnUnlockPoints: '🪙 Открыть за {points} баллов', unlockedAll: '✅ Все премиум-дизайны открыты. Теперь без ограничений.', unlockPointsFail: 'Не удалось открыть. Попробуйте чуть позже.', unlockNoPoints: 'Не хватает баллов: нужно {points}.',
};
const en: CardTexts64 = {
  signLine: 'Yours sincerely, {name}',
  signNow: '✍️ Sign-off on the card: "{line}"', signNone: '✍️ The card has no sign-off now.', signPrompt: 'Write the name for the sign-off (for example: Aziza).',
  btnSignOther: '✍️ Another name', btnSignOff: '🚫 No sign-off', btnSignMine: '👤 My Telegram name',
  btnEdit: '✏️ Edit', editAsk: 'What do you want to change?', btnEditName: "👤 Recipient's name", btnEditSign: '✍️ Sign-off',
  btnOwnWish: '✍️ My own wish', askOwnWish: '✍️ Write your own wish (up to 200 characters). No links or @username.', ownWishLong: 'The wish is too long: up to 200 characters.', ownWishLink: 'The wish must not contain links or @username. Write it again.', ownWishBlocked: 'This wish cannot be used. Write another one.',
  btnFont: '🔤 Font', packTitle: 'All premium designs', sampling: '⏳ Preparing the sample...', sampleCaption: '🎬 Sample: 3 seconds, with a watermark. The full video: with music, 6 seconds, no watermark. Price: {points} points or ⭐{stars} (after the ⭐ payment {points} points arrive, then press 🪙).', btnVideoPoints: '🪙 Full video for {points} points', btnVideoStars: '⭐ Full video for {stars}', sampleFail: 'The sample could not be prepared. Try again in a moment.',
  unlockAskAll: '🔒 "{design}" is a premium design. Pay once: all {n} premium designs open without limits.', btnUnlockPoints: '🪙 Unlock for {points} points', unlockedAll: '✅ All premium designs are unlocked. Now unlimited.', unlockPointsFail: 'It could not be unlocked. Try again in a moment.', unlockNoPoints: 'Not enough points: {points} needed.',
};
const kk: CardTexts64 = {
  signLine: 'Құрметпен, {name}',
  signNow: '✍️ Хаттағы қол: «{line}»', signNone: '✍️ Қазір хатта қол жоқ.', signPrompt: 'Қол үшін атын жазыңыз (мысалы: Азиза).',
  btnSignOther: '✍️ Басқа ат', btnSignOff: '🚫 Қолсыз', btnSignMine: '👤 Telegram-дағы атым',
  btnEdit: '✏️ Өзгерту', editAsk: 'Нені өзгертеміз?', btnEditName: '👤 Алушының аты', btnEditSign: '✍️ Қол',
  btnOwnWish: '✍️ Өз тілегім', askOwnWish: '✍️ Өз тілегіңізді жазыңыз (200 таңбаға дейін). Сілтеме мен @username болмасын.', ownWishLong: 'Тілек ұзын: 200 таңбаға дейін жазыңыз.', ownWishLink: 'Тілекте сілтеме немесе @username болмасын. Қайта жазыңыз.', ownWishBlocked: 'Бұл тілекті қолдануға болмайды. Басқасын жазыңыз.',
  btnFont: '🔤 Қаріп', packTitle: 'Барлық премиум дизайндар', sampling: '⏳ Үлгі дайындалуда...', sampleCaption: '🎬 Үлгі: 3 секунд, су белгісімен. Толық бейне: музыкамен, 6 секунд, су белгісіз. Бағасы: {points} ұпай немесе ⭐{stars} (⭐ төлегеннен кейін {points} ұпай түседі, сосын 🪙 басыңыз).', btnVideoPoints: '🪙 Толық бейне {points} ұпайға', btnVideoStars: '⭐ Толық бейне {stars} үшін', sampleFail: 'Үлгіні дайындау мүмкін болмады. Сәлден кейін қайталап көріңіз.',
  unlockAskAll: '🔒 «{design}» премиум дизайн. Бір рет төлеңіз: барлық {n} премиум дизайн шектеусіз ашылады.', btnUnlockPoints: '🪙 {points} ұпаймен ашу', unlockedAll: '✅ Барлық премиум дизайндар ашылды. Енді шектеусіз.', unlockPointsFail: 'Ашу мүмкін болмады. Сәлден кейін қайталап көріңіз.', unlockNoPoints: 'Ұпай жетпейді: {points} ұпай керек.',
};
const tg: CardTexts64 = {
  signLine: 'Бо эҳтиром, {name}',
  signNow: '✍️ Имзо дар корт: «{line}»', signNone: '✍️ Ҳоло дар корт имзо нест.', signPrompt: 'Номро барои имзо нависед (масалан: Азиза).',
  btnSignOther: '✍️ Номи дигар', btnSignOff: '🚫 Бе имзо', btnSignMine: '👤 Номи ман дар Telegram',
  btnEdit: '✏️ Тағйир', editAsk: 'Чиро тағйир медиҳем?', btnEditName: '👤 Номи қабулкунанда', btnEditSign: '✍️ Имзо',
  btnOwnWish: '✍️ Орзуи худам', askOwnWish: '✍️ Орзуи худро нависед (то 200 аломат). Бе истинод ва @username.', ownWishLong: 'Орзу дароз аст: то 200 аломат нависед.', ownWishLink: 'Дар орзу истинод ё @username набошад. Бори дигар нависед.', ownWishBlocked: 'Ин орзуро истифода бурдан мумкин нест. Дигареро нависед.',
  btnFont: '🔤 Ҳарф', packTitle: 'Ҳамаи тарроҳиҳои премиум', sampling: '⏳ Намуна омода мешавад...', sampleCaption: '🎬 Намуна: 3 сония, бо аломати об. Видеои пурра: бо мусиқӣ, 6 сония, бе аломати об. Нарх: {points} хол ё ⭐{stars} (баъди пардохти ⭐ {points} хол меояд, сипас 🪙-ро пахш кунед).', btnVideoPoints: '🪙 Видеои пурра бо {points} хол', btnVideoStars: '⭐ Видеои пурра бо {stars}', sampleFail: 'Намунаро омода кардан муяссар нашуд. Баъдтар бори дигар кӯшиш кунед.',
  unlockAskAll: '🔒 «{design}» тарроҳии премиум аст. Як бор пардохт кунед: ҳамаи {n} тарроҳии премиум бемаҳдуд кушода мешавад.', btnUnlockPoints: '🪙 Кушодан бо {points} хол', unlockedAll: '✅ Ҳамаи тарроҳиҳои премиум кушода шуданд. Акнун бемаҳдуд.', unlockPointsFail: 'Кушодан муяссар нашуд. Баъдтар бори дигар кӯшиш кунед.', unlockNoPoints: 'Хол намерасад: {points} хол лозим аст.',
};
const tr: CardTexts64 = {
  signLine: 'Saygılarımla, {name}',
  signNow: '✍️ Kartın imzası: «{line}»', signNone: '✍️ Kartta şu an imza yok.', signPrompt: 'İmza için adı yazın (örneğin: Aziza).',
  btnSignOther: '✍️ Başka ad', btnSignOff: '🚫 İmzasız', btnSignMine: '👤 Telegram adım',
  btnEdit: '✏️ Düzenle', editAsk: 'Neyi değiştirelim?', btnEditName: '👤 Alıcının adı', btnEditSign: '✍️ İmza',
  btnOwnWish: '✍️ Kendi dileğim', askOwnWish: '✍️ Kendi dileğinizi yazın (en fazla 200 karakter). Bağlantı ve @username olmasın.', ownWishLong: 'Dilek uzun: en fazla 200 karakter yazın.', ownWishLink: 'Dilekte bağlantı veya @username olmasın. Tekrar yazın.', ownWishBlocked: 'Bu dilek kullanılamaz. Başka bir tane yazın.',
  btnFont: '🔤 Yazı tipi', packTitle: 'Tüm premium tasarımlar', sampling: '⏳ Örnek hazırlanıyor...', sampleCaption: '🎬 Örnek: 3 saniye, filigranlı. Tam video: müzikli, 6 saniye, filigransız. Fiyat: {points} puan veya ⭐{stars} (⭐ ödemesinden sonra {points} puan gelir, sonra 🪙 düğmesine basın).', btnVideoPoints: '🪙 Tam video {points} puana', btnVideoStars: '⭐ Tam video {stars} ile', sampleFail: 'Örnek hazırlanamadı. Biraz sonra tekrar deneyin.',
  unlockAskAll: '🔒 «{design}» premium bir tasarım. Bir kez ödeyin: {n} premium tasarımın hepsi sınırsız açılır.', btnUnlockPoints: '🪙 {points} puanla aç', unlockedAll: '✅ Tüm premium tasarımlar açıldı. Artık sınırsız.', unlockPointsFail: 'Açılamadı. Biraz sonra tekrar deneyin.', unlockNoPoints: 'Puan yetmiyor: {points} puan gerekli.',
};
const ar: CardTexts64 = {
  signLine: 'مع خالص التقدير، {name}',
  signNow: '✍️ التوقيع على البطاقة: «{line}»', signNone: '✍️ لا يوجد توقيع على البطاقة الآن.', signPrompt: 'اكتب الاسم للتوقيع (مثال: Aziza).',
  btnSignOther: '✍️ اسم آخر', btnSignOff: '🚫 بلا توقيع', btnSignMine: '👤 اسمي في تيليجرام',
  btnEdit: '✏️ تعديل', editAsk: 'ماذا تريد أن تغيّر؟', btnEditName: '👤 اسم المستلم', btnEditSign: '✍️ التوقيع',
  btnOwnWish: '✍️ أمنيتي بنفسي', askOwnWish: '✍️ اكتب أمنيتك (حتى 200 حرف). بلا روابط ولا @username.', ownWishLong: 'الأمنية طويلة: حتى 200 حرف.', ownWishLink: 'يجب ألا تحتوي الأمنية على روابط أو @username. اكتبها مرة أخرى.', ownWishBlocked: 'لا يمكن استخدام هذه الأمنية. اكتب غيرها.',
  btnFont: '🔤 الخط', packTitle: 'كل التصاميم المميزة', sampling: '⏳ جارٍ تجهيز العيّنة...', sampleCaption: '🎬 عيّنة: 3 ثوانٍ مع علامة مائية. الفيديو الكامل: مع موسيقى، 6 ثوانٍ، بلا علامة مائية. السعر: {points} نقطتان أو ⭐{stars} (بعد دفع ⭐ تصلك {points} نقطتان ثم اضغط 🪙).', btnVideoPoints: '🪙 الفيديو الكامل مقابل {points} نقطتين', btnVideoStars: '⭐ الفيديو الكامل مقابل {stars}', sampleFail: 'تعذّر تجهيز العيّنة. حاول مرة أخرى بعد قليل.',
  unlockAskAll: '🔒 «{design}» تصميم مميز. ادفع مرة واحدة: تُفتح جميع التصاميم المميزة ({n}) دون حدود.', btnUnlockPoints: '🪙 فتح مقابل {points} نقاط', unlockedAll: '✅ تم فتح كل التصاميم المميزة. الآن دون حدود.', unlockPointsFail: 'تعذّر الفتح. حاول مرة أخرى بعد قليل.', unlockNoPoints: 'النقاط لا تكفي: المطلوب {points}.',
};

export const CARD_TEXT64: Record<Lang, CardTexts64> = { uz, ru, en, kk, tg, tr, ar };
export const ct64 = (lang: Lang): CardTexts64 => CARD_TEXT64[lang];
