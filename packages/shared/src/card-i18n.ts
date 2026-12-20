// ARCHA.61: texts of the chat card flow. Kept apart from i18n/<lang>.ts (which the other bot work edits) and checked by test/card.test.ts:
// every language has every key, and the same placeholders. The wishes themselves are in card-wishes.ts.
import type { Lang } from './i18n/index.js';
import type { CardDesign, CardKind, CardStyle } from './card.js';

export interface CardTexts {
  stepTitle: string; askFirst: string;
  askName: string; nameLong: string; nameChars: string; nameBlocked: string;
  askKind: string; askDesign: string; askStyle: string;
  rendering: string; renderFail: string; animating: string; animFail: string; tooMany: string; stale: string; noCard: string;
  caption: string;
  btnShare: string; btnOtherWish: string; btnAiWish: string; btnRename: string; btnDesign: string; btnAnimate: string; btnCancel: string; btnContinue: string; btnWallet: string;
  markOn: string; markOff: string; markChanged: string;
  unlockAsk: string; btnUnlock: string; unlocked: string; unlockFail: string; owned: string;
  aiLeft: string; aiPaid: string; aiNoPoints: string; aiFailed: string; aiRejected: string;
  videoFree: string; videoPaid: string; videoPro: string; videoNoPoints: string;
  freeUsedNote: string; btnForFriend: string;
  inlineTitle: string; inlineDesc: string;
  menuCard: string; btnRetry: string; cancelled: string; privateOnly: string;
  kinds: Record<CardKind, string>;
  designs: Record<CardDesign, string>;
  styles: Record<CardStyle, string>;
}

const uz: CardTexts = {
  askName: "🎁 Tabrik kartasi\n\nKarta kimga? Ismini yoz (masalan: Aziza).", nameLong: "Ism uzun: 24 harfgacha yoz.", nameChars: "Ism faqat harflardan iborat bo'lsin (raqam, havola va belgilarsiz). Qaytadan yoz.", nameBlocked: "Bu ismni ishlatib bo'lmaydi. Boshqasini yoz.",
  stepTitle: '🎁 Tabrik kartasi · {n}/4', askFirst: 'Ism yozilgan chiroyli Yangi yil kartasini tayyorlaymiz: ism → kim → dizayn → yozuv. Tilakni o\'zimiz yozamiz, oxirida o\'zgartira olasan.\n\nKimga? Ismini yoz (masalan: Aziza).',
  askKind: "{name} senga kim bo'ladi?", askDesign: "Dizaynni tanla:", askStyle: "Yozuv uslubini tanla:",
  rendering: "⏳ Karta chizilmoqda...", renderFail: "Kartani chizib bo'lmadi. Birozdan keyin qayta urinib ko'r.", animating: "🎬 Animatsiya tayyorlanmoqda (10-40 soniya)...", animFail: "Animatsiya chiqmadi. Ball yechilmadi, qayta urinib ko'r.", tooMany: "Juda ko'p urinish. Birozdan keyin qayta urinib ko'r.", stale: "Bu tugma eskirgan. /karta", noCard: "Karta topilmadi. /karta",
  caption: "🎄 O'zing ham karta yasa",
  btnShare: "⬆️ Yuborish", btnOtherWish: "🔄 Boshqa tilak", btnAiWish: "✨ AI tilak", btnRename: "✏️ Ismni o'zgartirish", btnDesign: "🎨 Dizayn", btnAnimate: "🎬 Animatsiya", btnCancel: "✖️ Bekor qilish", btnContinue: "Davom etish", btnWallet: "💰 Hamyon",
  markOn: "🏷 Belgi: yoqiq", markOff: "🏷 Belgi: o'chiq", markChanged: "Sozlama saqlandi",
  unlockAsk: "🔒 «{design}» premium dizayn. Bir marta ⭐{stars} to'la va cheksiz foydalan.", btnUnlock: "⭐ {stars} bilan ochish", unlocked: "✅ «{design}» dizayni ochildi. Endi cheksiz.", unlockFail: "To'lov havolasini ochib bo'lmadi. Birozdan keyin qayta urinib ko'r.", owned: "Bu dizayn senda bor.",
  aiLeft: '✨ AI tilak yozilmoqda. Bugun bepul: {n} ta qoldi', aiPaid: '✨ AI tilak yozilmoqda. 1 ball yechildi', aiNoPoints: "AI tilak uchun 1 ball kerak, balansing yetmaydi.", aiFailed: "AI tilak chiqmadi, tayyor tilak qo'yildi. Ball yechilmadi.", aiRejected: "AI yozgan tilak mos kelmadi, tayyor tilak qo'yildi. Ball qaytarildi.",
  videoFree: "🎬 Birinchi animatsiya bepul", videoPaid: '🎬 Animatsiya boshlandi. 2 ball yechildi', videoPro: '🎬 Animatsiya boshlandi (Pro: cheksiz)', videoNoPoints: "Animatsiya uchun 2 ball kerak, balansing yetmaydi.",
  freeUsedNote: "🎁 Bu birinchi video sovg'a edi! Keyingilari {points} ball yoki ⭐{stars}. Do'stingga ham tabrik yasab ber 👇", btnForFriend: "🎄 Do'stimga yasash",
  inlineTitle: "Tabrik kartamni yuborish", inlineDesc: "Tayyor kartani suhbatga yubor",
  menuCard: '🎁 Tabrik kartasi',
  btnRetry: '🔄 Qayta urinish',
  cancelled: 'Bekor qilindi. Yangi karta: /karta',
  privateOnly: 'Kartani botning shaxsiy chatida yasa.',
  kinds: { friend: "👫 Do'st", mother: "👩 Ona", father: "👨 Dada", teacher: "🎓 Ustoz", colleague: "💼 Hamkasb", beloved: "❤️ Sevgilim", family: "👨‍👩‍👧 Oila" },
  designs: { classic: 'Klassik', night: 'Tungi qishloq', snowfall: "Qor yog'moqda", lights: 'Chiroqlar', gifts: "Sovg'alar", registan: 'Registon', gold: 'Oltin', atlas: 'Atlas', diamond: 'Olmos', neon: 'Neon', aurora: 'Shimoliy nur', suzani: 'Suzani' },
  styles: { classic: 'Klassik', script: "Qo'lyozma", bold: 'Oddiy' },
};

const ru: CardTexts = {
  askName: '🎁 Открытка\n\nДля кого открытка? Напиши имя (например: Азиза).', nameLong: 'Имя длинное: не больше 24 букв.', nameChars: 'Имя только из букв (без цифр, ссылок и знаков). Напиши ещё раз.', nameBlocked: 'Это имя использовать нельзя. Напиши другое.',
  stepTitle: '🎁 Открытка · {n}/4', askFirst: 'Сделаем красивую новогоднюю открытку с именем: имя → кому → дизайн → надпись. Пожелание напишем сами, в конце его можно изменить.\n\nДля кого? Напиши имя (например: Азиза).',
  askKind: 'Кем тебе приходится {name}?', askDesign: 'Выбери дизайн:', askStyle: 'Выбери стиль надписи:',
  rendering: '⏳ Рисуем открытку...', renderFail: 'Не удалось нарисовать открытку. Попробуй чуть позже.', animating: '🎬 Готовим анимацию (10-40 секунд)...', animFail: 'Анимация не получилась. Баллы не списаны, попробуй ещё раз.', tooMany: 'Слишком много попыток. Попробуй чуть позже.', stale: 'Эта кнопка устарела. /karta', noCard: 'Открытка не найдена. /karta',
  caption: '🎄 Сделай и ты открытку',
  btnShare: '⬆️ Отправить', btnOtherWish: '🔄 Другое пожелание', btnAiWish: '✨ ИИ-пожелание', btnRename: '✏️ Изменить имя', btnDesign: '🎨 Дизайн', btnAnimate: '🎬 Анимация', btnCancel: '✖️ Отмена', btnContinue: 'Продолжить', btnWallet: '💰 Кошелёк',
  markOn: '🏷 Метка: включена', markOff: '🏷 Метка: выключена', markChanged: 'Настройка сохранена',
  unlockAsk: '🔒 Премиум-дизайн «{design}». Заплати один раз ⭐{stars} и пользуйся без ограничений.', btnUnlock: '⭐ Открыть за {stars}', unlocked: '✅ Дизайн «{design}» открыт. Теперь без ограничений.', unlockFail: 'Не удалось открыть ссылку на оплату. Попробуй чуть позже.', owned: 'Этот дизайн у тебя уже есть.',
  aiLeft: '✨ ИИ-пожелание создаётся. Бесплатных попыток сегодня осталось: {n}', aiPaid: '✨ ИИ-пожелание пишется. Списан 1 балл', aiNoPoints: 'Для ИИ-пожелания нужен 1 балл, а на балансе его не хватает.', aiFailed: 'ИИ-пожелание не получилось, поставлено готовое. Баллы не списаны.', aiRejected: 'Пожелание от ИИ не подошло, поставлено готовое. Балл возвращён.',
  videoFree: '🎬 Первая анимация бесплатно', videoPaid: '🎬 Анимация запущена. Списано 2 балла', videoPro: '🎬 Анимация запущена (Pro: без ограничений)', videoNoPoints: 'Для анимации нужно 2 балла, на балансе не хватает.',
  freeUsedNote: '🎁 Это первое видео — подарок! Следующие — {points} балла или ⭐{stars}. Сделай открытку и для друга 👇', btnForFriend: '🎄 Сделать другу',
  inlineTitle: 'Отправить мою открытку', inlineDesc: 'Отправь готовую открытку в чат',
  menuCard: '🎁 Открытка',
  btnRetry: '🔄 Повторить',
  cancelled: 'Отменено. Новая открытка: /karta',
  privateOnly: 'Делай открытку в личном чате с ботом.',
  kinds: { friend: '👫 Друг', mother: '👩 Мама', father: '👨 Папа', teacher: '🎓 Учитель', colleague: '💼 Коллега', beloved: '❤️ Любимый человек', family: '👨‍👩‍👧 Семья' },
  designs: { classic: 'Классика', night: 'Ночная деревня', snowfall: 'Снегопад', lights: 'Огоньки', gifts: 'Подарки', registan: 'Регистан', gold: 'Золото', atlas: 'Атлас', diamond: 'Бриллиант', neon: 'Неон', aurora: 'Северное сияние', suzani: 'Сюзане' },
  styles: { classic: 'Классика', script: 'Рукопись', bold: 'Простой' },
};

const en: CardTexts = {
  askName: '🎁 Greeting card\n\nWho is the card for? Write the name (for example: Aziza).', nameLong: 'The name is too long: up to 24 characters.', nameChars: 'The name must be letters only (no digits, links or symbols). Write it again.', nameBlocked: 'This name cannot be used. Write another one.',
  stepTitle: '🎁 Greeting card · {n}/4', askFirst: 'We\'ll make a beautiful New Year card with a name: name → who → design → lettering. We write the wish ourselves; you can change it at the end.\n\nWho is it for? Write the name (for example: Aziza).',
  askKind: 'Who is {name} to you?', askDesign: 'Choose a design:', askStyle: 'Choose the lettering style:',
  rendering: '⏳ Drawing your card...', renderFail: 'The card could not be drawn. Try again in a moment.', animating: '🎬 Preparing the animation (10-40 seconds)...', animFail: 'The animation failed. No points were taken, try again.', tooMany: 'Too many attempts. Try again in a moment.', stale: 'This button is out of date. /karta', noCard: 'Card not found. /karta',
  caption: '🎄 Make your own card too',
  btnShare: '⬆️ Send', btnOtherWish: '🔄 Another wish', btnAiWish: '✨ AI wish', btnRename: '✏️ Change name', btnDesign: '🎨 Design', btnAnimate: '🎬 Animation', btnCancel: '✖️ Cancel', btnContinue: 'Continue', btnWallet: '💰 Wallet',
  markOn: '🏷 Mark: on', markOff: '🏷 Mark: off', markChanged: 'Setting saved',
  unlockAsk: '🔒 "{design}" is a premium design. Pay ⭐{stars} once and use it without limits.', btnUnlock: '⭐ Unlock for {stars}', unlocked: '✅ The "{design}" design is unlocked. Now unlimited.', unlockFail: 'The payment link could not be opened. Try again in a moment.', owned: 'You already have this design.',
  aiLeft: '✨ Writing an AI wish. Free today: {n} left', aiPaid: '✨ Writing an AI wish. 1 point was taken', aiNoPoints: 'An AI wish costs 1 point and your balance is too low.', aiFailed: 'The AI wish failed, so a ready-made one was used. No points were charged.', aiRejected: 'The AI wish didn\'t fit, so a ready-made one was used. Your point was refunded.',
  videoFree: '🎬 Your first animation is free', videoPaid: '🎬 Animation started. 2 points were taken', videoPro: '🎬 Animation started (Pro: unlimited)', videoNoPoints: 'An animation costs 2 points, but your balance is too low.',
  freeUsedNote: '🎁 Your first video was a gift! The next ones cost {points} points or ⭐{stars}. Make a card for a friend too 👇', btnForFriend: '🎄 Make one for a friend',
  inlineTitle: 'Send my greeting card', inlineDesc: 'Send the finished card to a chat',
  menuCard: '🎁 Greeting card',
  btnRetry: '🔄 Try again',
  cancelled: 'Cancelled. New card: /karta',
  privateOnly: 'Make the card in the private chat with the bot.',
  kinds: { friend: '👫 Friend', mother: '👩 Mum', father: '👨 Dad', teacher: '🎓 Teacher', colleague: '💼 Colleague', beloved: '❤️ Beloved', family: '👨‍👩‍👧 Family' },
  designs: { classic: 'Classic', night: 'Night village', snowfall: 'Snowfall', lights: 'Lights', gifts: 'Gifts', registan: 'Registan', gold: 'Gold', atlas: 'Atlas', diamond: 'Diamond', neon: 'Neon', aurora: 'Aurora', suzani: 'Suzani' },
  styles: { classic: 'Classic', script: 'Handwriting', bold: 'Plain' },
};

const kk: CardTexts = {
  askName: '🎁 Құттықтау хаты\n\nХат кімге? Атын жазыңыз (мысалы: Азиза).', nameLong: 'Аты ұзын: 24 әріптен аспасын.', nameChars: 'Аты тек әріптерден тұруы керек (сандар, сілтемелер және арнайы таңбалар болмауы тиіс). Қайта жазыңыз.', nameBlocked: 'Бұл атты қолдануға болмайды. Басқасын жазыңыз.',
  stepTitle: '🎁 Құттықтау хаты · {n}/4', askFirst: 'Аты жазылған әдемі Жаңа жыл хатын жасаймыз: ат → кім → дизайн → жазу. Тілекті өзіміз жазамыз, соңында өзгерте аласың.\n\nКімге? Атын жазыңыз (мысалы: Азиза).',
  askKind: '{name} сізге кім болады?', askDesign: 'Дизайнды таңдаңыз:', askStyle: 'Жазу стилін таңдаңыз:',
  rendering: '⏳ Ашықхат жасалуда...', renderFail: 'Ашықхатты жасау мүмкін болмады. Сәлден кейін қайталап көріңіз.', animating: '🎬 Анимация дайындалуда (10-40 секунд)...', animFail: 'Анимация шықпады. Ұпай алынбады, қайта көріңіз.', tooMany: 'Тым көп әрекет. Сәлден кейін қайталаңыз.', stale: 'Бұл түйме ескірген. /karta', noCard: 'Ашықхат табылмады. /karta',
  caption: '🎄 Өзіңіз де ашықхат жасаңыз',
  btnShare: '⬆️ Жіберу', btnOtherWish: '🔄 Басқа тілек', btnAiWish: '✨ AI тілек', btnRename: '✏️ Атын өзгерту', btnDesign: '🎨 Дизайн', btnAnimate: '🎬 Анимация', btnCancel: '✖️ Бас тарту', btnContinue: 'Жалғастыру', btnWallet: '💰 Әмиян',
  markOn: '🏷 Белгі: қосулы', markOff: '🏷 Белгі: өшірулі', markChanged: 'Баптау сақталды',
  unlockAsk: '🔒 «{design}» премиум дизайн. Бір рет ⭐{stars} төлеп, шектеусіз пайдаланыңыз.', btnUnlock: '⭐ {stars} арқылы ашу', unlocked: '✅ «{design}» дизайны ашылды. Енді шектеусіз.', unlockFail: 'Төлем сілтемесін ашу мүмкін болмады. Сәлден кейін қайталаңыз.', owned: 'Бұл дизайн сізде бар.',
  aiLeft: '✨ AI тілек жасалуда. Бүгін тегін қалды: {n}', aiPaid: '✨ AI тілек жазылуда. 1 ұпай алынды', aiNoPoints: 'AI тілек жасау үшін 1 ұпай қажет, балансыңыздағы ұпай жеткіліксіз.', aiFailed: 'AI тілек шықпады, дайын тілек қойылды. Ұпай алынбады.', aiRejected: 'AI жазған тілек сәйкес келмеді, дайын тілек қойылды. Ұпай қайтарылды.',
  videoFree: '🎬 Бірінші анимация тегін', videoPaid: '🎬 Анимация басталды. 2 ұпай алынды', videoPro: '🎬 Анимация басталды (Pro: шектеусіз)', videoNoPoints: 'Анимацияға 2 ұпай керек, балансыңыз жетпейді.',
  freeUsedNote: '🎁 Бұл бірінші видео сыйлық болды! Келесілері {points} ұпай немесе ⭐{stars}. Досыңызға да құттықтау жасап беріңіз 👇', btnForFriend: '🎄 Досыма жасау',
  inlineTitle: 'Құттықтау хатымды жіберу', inlineDesc: 'Дайын хатты чатқа жіберіңіз',
  menuCard: '🎁 Құттықтау хаты',
  btnRetry: '🔄 Қайталау',
  cancelled: 'Бас тартылды. Жаңа хат: /karta',
  privateOnly: 'Хатты боттың жеке чатында жасаңыз.',
  kinds: { friend: '👫 Дос', mother: '👩 Ана', father: '👨 Әке', teacher: '🎓 Ұстаз', colleague: '💼 Әріптес', beloved: '❤️ Сүйіктім', family: '👨‍👩‍👧 Отбасы' },
  designs: { classic: 'Классика', night: 'Түнгі ауыл', snowfall: 'Қар жауып тұр', lights: 'Шамдар', gifts: 'Сыйлықтар', registan: 'Регистан', gold: 'Алтын', atlas: 'Атлас', diamond: 'Гауһар', neon: 'Неон', aurora: 'Солтүстік шұғыласы', suzani: 'Сюзане' },
  styles: { classic: 'Классика', script: 'Қолжазба', bold: 'Қарапайым' },
};

const tg: CardTexts = {
  askName: '🎁 Корти табрикӣ\n\nКорт барои кист? Номашро нависед (масалан: Азиза).', nameLong: 'Ном дароз аст: то 24 ҳарф нависед.', nameChars: 'Ном бояд танҳо аз ҳарфҳо иборат бошад (бе рақам, истинод ва аломатҳои махсус). Бори дигар нависед.', nameBlocked: 'Ин номро истифода бурдан мумкин нест. Дигареро нависед.',
  stepTitle: '🎁 Корти табрикӣ · {n}/4', askFirst: 'Корти зебои соли нав бо ном месозем: ном → кист → тарроҳӣ → хат. Орзуро худамон менависем, дар охир метавонӣ тағйир диҳӣ.\n\nБарои кист? Номашро нависед (масалан: Азиза).',
  askKind: '{name} барои шумо кист?', askDesign: 'Тарроҳиро интихоб кунед:', askStyle: 'Услуби хатро интихоб кунед:',
  rendering: '⏳ Корт кашида истодааст...', renderFail: 'Кортро кашидан муяссар нашуд. Баъдтар бори дигар кӯшиш кунед.', animating: '🎬 Аниматсия омода мешавад (10-40 сония)...', animFail: 'Аниматсия набаромад. Хол гирифта нашуд, бори дигар кӯшиш кунед.', tooMany: 'Кӯшишҳо бисёранд. Баъдтар бори дигар кӯшиш кунед.', stale: 'Ин тугма кӯҳна шудааст. /karta', noCard: 'Корт ёфт нашуд. /karta',
  caption: '🎄 Шумо ҳам корт созед',
  btnShare: '⬆️ Фиристодан', btnOtherWish: '🔄 Орзуи дигар', btnAiWish: '✨ Орзуи AI', btnRename: '✏️ Тағйири ном', btnDesign: '🎨 Тарроҳӣ', btnAnimate: '🎬 Аниматсия', btnCancel: '✖️ Бекор', btnContinue: 'Давом додан', btnWallet: '💰 Ҳамён',
  markOn: '🏷 Аломат: фаъол', markOff: '🏷 Аломат: хомӯш', markChanged: 'Танзим нигоҳ дошта шуд',
  unlockAsk: '🔒 «{design}» тарроҳии премиум аст. Як бор ⭐{stars} пардохт кунед ва бемаҳдуд истифода баред.', btnUnlock: '⭐ Кушодан бо {stars}', unlocked: '✅ Тарроҳии «{design}» кушода шуд. Акнун бемаҳдуд.', unlockFail: 'Истиноди пардохтро кушодан муяссар нашуд. Баъдтар бори дигар кӯшиш кунед.', owned: 'Ин тарроҳӣ аллакай доред.',
  aiLeft: '✨ Орзуи AI навишта мешавад. Имрӯз ройгон: {n} боқӣ', aiPaid: '✨ Орзуи AI навишта мешавад. 1 хол гирифта шуд', aiNoPoints: 'Барои орзуи AI 1 хол лозим аст, тавозуни шумо намерасад.', aiFailed: 'Орзуи AI набаромад, орзуи тайёр гузошта шуд. Хол гирифта нашуд.', aiRejected: 'Орзуи AI мувофиқ набуд, орзуи тайёр гузошта шуд. Хол баргардонида шуд.',
  videoFree: '🎬 Аниматсияи аввал ройгон', videoPaid: '🎬 Аниматсия оғоз шуд. 2 хол гирифта шуд', videoPro: '🎬 Аниматсия оғоз шуд (Pro: бемаҳдуд)', videoNoPoints: 'Барои аниматсия 2 хол лозим аст, тавозуни шумо намерасад.',
  freeUsedNote: '🎁 Ин видеои аввал тӯҳфа буд! Баъдиҳо {points} хол ё ⭐{stars}. Барои дӯстатон ҳам корт созед 👇', btnForFriend: '🎄 Барои дӯстам сохтан',
  inlineTitle: 'Фиристодани корти ман', inlineDesc: 'Кортро ба чат фиристед',
  menuCard: '🎁 Корти табрикӣ',
  btnRetry: '🔄 Бори дигар',
  cancelled: 'Бекор шуд. Корти нав: /karta',
  privateOnly: 'Кортро дар чати шахсии бот созед.',
  kinds: { friend: '👫 Дӯст', mother: '👩 Модар', father: '👨 Падар', teacher: '🎓 Устод', colleague: '💼 Ҳамкор', beloved: '❤️ Маҳбуб', family: '👨‍👩‍👧 Оила' },
  designs: { classic: 'Классикӣ', night: 'Деҳаи шабона', snowfall: 'Барфбориш', lights: 'Чароғҳо', gifts: 'Тӯҳфаҳо', registan: 'Регистон', gold: 'Тилло', atlas: 'Атлас', diamond: 'Алмос', neon: 'Неон', aurora: 'Шафақи шимолӣ', suzani: 'Сузанӣ' },
  styles: { classic: 'Классикӣ', script: 'Дастхат', bold: 'Оддӣ' },
};

const tr: CardTexts = {
  askName: '🎁 Tebrik kartı\n\nKart kimin için? Adını yazın (örneğin: Aziza).', nameLong: 'Ad uzun: en fazla 24 harf yazın.', nameChars: 'Ad yalnızca harflerden oluşsun (rakam, bağlantı ve işaret olmadan). Tekrar yazın.', nameBlocked: 'Bu ad kullanılamaz. Başka bir ad yazın.',
  stepTitle: '🎁 Tebrik kartı · {n}/4', askFirst: 'Adı yazılmış güzel bir Yılbaşı kartı hazırlarız: ad → kim → tasarım → yazı. Dileği biz yazarız, sonunda değiştirebilirsin.\n\nKime? Adını yaz (örneğin: Aziza).',
  askKind: '{name} sizin neyiniz olur?', askDesign: 'Tasarımı seçin:', askStyle: 'Yazı stilini seçin:',
  rendering: '⏳ Kart çiziliyor...', renderFail: 'Kart çizilemedi. Biraz sonra tekrar deneyin.', animating: '🎬 Animasyon hazırlanıyor (10-40 saniye)...', animFail: 'Animasyon olmadı. Puan alınmadı, tekrar deneyin.', tooMany: 'Çok fazla deneme. Biraz sonra tekrar deneyin.', stale: 'Bu düğme eskimiş. /karta', noCard: 'Kart bulunamadı. /karta',
  caption: '🎄 Siz de kart yapın',
  btnShare: '⬆️ Gönder', btnOtherWish: '🔄 Başka dilek', btnAiWish: '✨ YZ dileği', btnRename: '✏️ Adı değiştir', btnDesign: '🎨 Tasarım', btnAnimate: '🎬 Animasyon', btnCancel: '✖️ İptal', btnContinue: 'Devam et', btnWallet: '💰 Cüzdan',
  markOn: '🏷 İşaret: açık', markOff: '🏷 İşaret: kapalı', markChanged: 'Ayar kaydedildi',
  unlockAsk: '🔒 «{design}» premium bir tasarımdır. Bir kez ⭐{stars} ödeyerek tasarımı sınırsız kullanabilirsiniz.', btnUnlock: '⭐ {stars} ile aç', unlocked: '✅ «{design}» tasarımı açıldı. Artık sınırsız.', unlockFail: 'Ödeme bağlantısı açılamadı. Biraz sonra tekrar deneyin.', owned: 'Bu tasarım sizde var.',
  aiLeft: '✨ YZ dileği oluşturuluyor. Bugün kalan ücretsiz hakkınız: {n}', aiPaid: '✨ YZ dileği yazılıyor. 1 puan alındı', aiNoPoints: 'YZ dileği için 1 puan gerekiyor; bakiyeniz yetersiz.', aiFailed: 'YZ dileği oluşturulamadı; hazır bir dilek kullanıldı. Puan tahsil edilmedi.', aiRejected: 'YZ dileği uygun olmadı, hazır bir dilek kondu. Puan iade edildi.',
  videoFree: '🎬 İlk animasyon ücretsiz', videoPaid: '🎬 Animasyon başladı. 2 puan alındı', videoPro: '🎬 Animasyon başladı (Pro: sınırsız)', videoNoPoints: 'Animasyon için 2 puan gerekiyor; bakiyeniz yetersiz.',
  freeUsedNote: '🎁 İlk videon hediye! Sonrakiler {points} puan veya ⭐{stars}. Bir arkadaşın için de kart yap 👇', btnForFriend: '🎄 Arkadaşıma yap',
  inlineTitle: 'Tebrik kartımı gönder', inlineDesc: 'Hazır kartı bir sohbete gönderin',
  menuCard: '🎁 Tebrik kartı',
  btnRetry: '🔄 Tekrar dene',
  cancelled: 'İptal edildi. Yeni kart: /karta',
  privateOnly: 'Kartı botun özel sohbetinde yapın.',
  kinds: { friend: '👫 Arkadaş', mother: '👩 Anne', father: '👨 Baba', teacher: '🎓 Öğretmen', colleague: '💼 Meslektaş', beloved: '❤️ Sevgilim', family: '👨‍👩‍👧 Aile' },
  designs: { classic: 'Klasik', night: 'Gece köyü', snowfall: 'Kar yağışı', lights: 'Işıklar', gifts: 'Hediyeler', registan: 'Registan', gold: 'Altın', atlas: 'Atlas', diamond: 'Elmas', neon: 'Neon', aurora: 'Kuzey ışıkları', suzani: 'Suzani' },
  styles: { classic: 'Klasik', script: 'El yazısı', bold: 'Sade' },
};

const ar: CardTexts = {
  askName: '🎁 بطاقة تهنئة\n\nلمن البطاقة؟ اكتب الاسم (مثال: Aziza).', nameLong: 'الاسم طويل: حتى 24 حرفًا.', nameChars: 'يجب أن يتكون الاسم من حروف فقط (بدون أرقام أو روابط أو رموز). اكتبه مرة أخرى.', nameBlocked: 'لا يمكن استخدام هذا الاسم. اكتب اسمًا آخر.',
  stepTitle: '🎁 بطاقة تهنئة · {n}/4', askFirst: 'نجهّز بطاقة رأس سنة جميلة باسم: الاسم ← من ← التصميم ← الكتابة. الأمنية نكتبها نحن، ويمكنك تغييرها في النهاية.\n\nلمن؟ اكتب الاسم (مثال: Aziza).',
  askKind: 'ما صلة {name} بك؟', askDesign: 'اختر التصميم:', askStyle: 'اختر نمط الكتابة:',
  rendering: '⏳ جارٍ رسم البطاقة...', renderFail: 'تعذّر رسم البطاقة. حاول مرة أخرى بعد قليل.', animating: '🎬 جارٍ تجهيز الحركة (10-40 ثانية)...', animFail: 'فشلت الحركة. لم تُخصم نقاط، حاول مرة أخرى.', tooMany: 'محاولات كثيرة. حاول مرة أخرى بعد قليل.', stale: 'هذا الزر قديم. /karta', noCard: 'لم توجد البطاقة. /karta',
  caption: '🎄 اصنع بطاقتك أنت أيضًا',
  btnShare: '⬆️ إرسال', btnOtherWish: '🔄 أمنية أخرى', btnAiWish: '✨ أمنية بالذكاء الاصطناعي', btnRename: '✏️ تغيير الاسم', btnDesign: '🎨 التصميم', btnAnimate: '🎬 حركة', btnCancel: '✖️ إلغاء', btnContinue: 'متابعة', btnWallet: '💰 المحفظة',
  markOn: '🏷 العلامة: مفعّلة', markOff: '🏷 العلامة: متوقفة', markChanged: 'تم حفظ الإعداد',
  unlockAsk: '🔒 «{design}» تصميم مميز. ادفع ⭐{stars} مرة واحدة واستخدمه دون حدود.', btnUnlock: '⭐ فتح مقابل {stars}', unlocked: '✅ تم فتح تصميم «{design}». الآن دون حدود.', unlockFail: 'تعذّر فتح رابط الدفع. حاول مرة أخرى بعد قليل.', owned: 'هذا التصميم لديك بالفعل.',
  aiLeft: '✨ تتم كتابة الأمنية. المتبقي مجانًا اليوم: {n}', aiPaid: '✨ تتم كتابة الأمنية. خُصمت نقطة واحدة', aiNoPoints: 'الأمنية بالذكاء الاصطناعي تكلّف نقطة واحدة ورصيدك لا يكفي.', aiFailed: 'تعذّر إنشاء الأمنية، لذا تم اختيار أمنية جاهزة. لم تُخصم أي نقاط.', aiRejected: 'لم تكن الأمنية مناسبة، لذا تم اختيار أمنية جاهزة. أُعيدت النقطة.',
  videoFree: '🎬 أول حركة مجانًا', videoPaid: '🎬 بدأت الحركة. خُصمت نقطتان', videoPro: '🎬 بدأت الحركة (Pro: دون حدود)', videoNoPoints: 'الحركة تكلّف نقطتين ورصيدك لا يكفي.',
  freeUsedNote: '🎁 أول فيديو كان هدية! التالي يكلّف {points} نقاط أو ⭐{stars}. اصنع بطاقة لصديقك أيضًا 👇', btnForFriend: '🎁 اصنع لصديق',
  inlineTitle: 'إرسال بطاقتي', inlineDesc: 'أرسل البطاقة الجاهزة إلى محادثة',
  menuCard: '🎁 بطاقة تهنئة',
  btnRetry: '🔄 إعادة المحاولة',
  cancelled: 'أُلغي. بطاقة جديدة: /karta',
  privateOnly: 'اصنع البطاقة في المحادثة الخاصة مع البوت.',
  kinds: { friend: '👫 صديق', mother: '👩 أمي', father: '👨 أبي', teacher: '🎓 أستاذ', colleague: '💼 زميل', beloved: '❤️ حبيبي', family: '👨‍👩‍👧 العائلة' },
  designs: { classic: 'كلاسيكي', night: 'قرية الليل', snowfall: 'تساقط الثلج', lights: 'أضواء', gifts: 'هدايا', registan: 'ريجستان', gold: 'ذهبي', atlas: 'أطلس', diamond: 'ألماس', neon: 'نيون', aurora: 'الشفق القطبي', suzani: 'سوزاني' },
  styles: { classic: 'كلاسيكي', script: 'خط اليد', bold: 'بسيط' },
};

export const CARD_TEXT: Record<Lang, CardTexts> = { uz, ru, en, kk, tg, tr, ar };
export const ct = (lang: Lang): CardTexts => CARD_TEXT[lang];
/** decision 80: the flow's heading with its step counter, then the step's own text. */
export const cardStepText = (lang: Lang, n: 1 | 2 | 3 | 4, body: string): string => `${CARD_TEXT[lang].stepTitle.replace('{n}', String(n))}\n\n${body}`;
