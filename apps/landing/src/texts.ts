// The words of the landing page, one block per language. Product terms and the tagline match packages/shared/src/i18n (Maktub = the sealed letters, Tilak = a bauble wish).
// uz, ru and en are the working texts; kk, tg, tr and ar are AI translations nobody has proofread yet (same status as the legal texts), the test only checks they are complete.
export const LANDING_LANGS = ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const;
export type LandingLang = (typeof LANDING_LANGS)[number];

export interface Texts {
  /** native name for the language pill */
  name: string;
  title: string;
  description: string;
  cta: string;
  h1: string;
  sub: string;
  qr: string;
  /** {n} = players, shown only above 1 000 */
  players: string;
  /** {n} = days */
  days: string;
  treeAlt: string;
  howTitle: string;
  steps: [[string, string], [string, string], [string, string]];
  resultBadge: string;
  resultTitle: string;
  /** {score} is rendered highlighted */
  resultBody: string;
  mockApp: string;
  mockBaubles: string;
  mockBaublesLabel: string;
  mockTree: string;
  mockTop: string;
  /** fictional first names: the tree owner, then three friends */
  names: [string, string, string, string];
  lettersTitle: string;
  lettersBody: string;
  lettersDate: string;
  trust: [string, string, string, string];
  privacy: string;
  terms: string;
  finalTitle: string;
  finalBenefit: string;
  footerRights: string;
}

export const TEXTS: Record<LandingLang, Texts> = {
  uz: {
    name: "O'zbekcha",
    title: "Archajon: do'stlaring seni qanchalik yaxshi biladi?",
    description: "Telegramdagi Yangi yil o'yini: 10 ta savolga javob ber, havolani do'stlaringga yubor. Ular topgan sari archang ismli sharlar bilan bezanadi.",
    cta: "Telegramda o'ynash",
    h1: "Do'stlaring seni qanchalik yaxshi biladi?",
    sub: "10 ta savolga javob ber, havolangni do'stlaringga yubor. Har bir do'sting javob bergach, uning ismi yozilgan shar archangda paydo bo'ladi.",
    qr: 'Telefoning kamerasi bilan skanerla',
    players: "{n} kishi o'ynadi",
    days: 'Yangi yilgacha {n} kun',
    treeAlt: 'Oltin yulduzli, ismli sharlar osilgan Yangi yil archasi',
    howTitle: 'Qanday ishlaydi',
    steps: [
      ['10 ta savolga javob ber', "O'zing haqingdagi qisqa va qiziqarli savollardan 10 tasini tanlab javob ber."],
      ["Havolangni do'stlaringga yubor", "Shaxsiy havolangni Telegram guruhlariga yoki yaqinlaringga yubor."],
      ['Archang sharlar bilan bezansin', "Do'stlaring javob bergach, ularning ismi yozilgan sharlar archangda paydo bo'ladi."],
    ],
    resultBadge: 'Namuna natija',
    resultTitle: 'Kim seni eng yaxshi biladi?',
    resultBody: "Masalan, {score} — do'sting 10 ta savoldan 9 tasini to'g'ri topganini bildiradi. Har bir do'sting ham reytingda, ham archangdagi rangli ismli shar ko'rinishida paydo bo'ladi.",
    mockApp: 'Archajon',
    mockBaubles: '3 ta shar bezaldi',
    mockBaublesLabel: 'Archadagi sharlar',
    mockTree: 'Anvarning archasi',
    mockTop: 'Top 9/10',
    names: ['Anvar', 'Aziza', 'Jasur', 'Madina'],
    lettersTitle: 'Maktublar yarim tunda ochiladi',
    lettersBody: 'Sirli maktub yoz: u faqat Yangi yil kechasi ochiladi.',
    lettersDate: '1-yanvar yarim tunda ochiladi',
    trust: ["Majburiy kanalga obuna yo'q", "Karta so'ralmaydi, faqat Telegram Stars", "Javoblaring faqat o'yin uchun", "Ma'lumotlarni istalgan vaqt o'chirish mumkin"],
    privacy: 'Maxfiylik',
    terms: 'Shartlar',
    finalTitle: 'Archangni hoziroq yarat',
    finalBenefit: '10 ta savol · Taxminan 1 daqiqa',
    footerRights: 'Barcha huquqlar himoyalangan',
  },
  ru: {
    name: 'Русский',
    title: 'Archajon: как хорошо тебя знают друзья?',
    description: 'Новогодняя игра в Telegram: ответь на 10 вопросов и отправь ссылку друзьям. За каждого, кто угадает, на ёлке повиснет шар с именем.',
    cta: 'Играть в Telegram',
    h1: 'Как хорошо тебя знают друзья?',
    sub: 'Ответь на 10 вопросов и отправь ссылку друзьям. Когда друг ответит, на твоей ёлке появится шар с его именем.',
    qr: 'Наведи камеру телефона',
    players: 'Уже сыграли {n} человек',
    days: 'До Нового года: {n} дн.',
    treeAlt: 'Новогодняя ёлка с золотой звездой и шарами с именами',
    howTitle: 'Как это работает',
    steps: [
      ['Ответь на 10 вопросов', 'Выбери 10 коротких и интересных вопросов о себе и ответь на них.'],
      ['Отправь ссылку друзьям', 'Отправь личную ссылку в Telegram-группы или близким.'],
      ['Пусть ёлка украсится шарами', 'Когда друзья ответят, на ёлке повиснут шары с их именами.'],
    ],
    resultBadge: 'Пример результата',
    resultTitle: 'Кто знает тебя лучше всех?',
    resultBody: 'Например, {score}: друг правильно угадал 9 ответов из 10. Каждый друг появляется и в рейтинге, и на твоей ёлке цветным шаром с именем.',
    mockApp: 'Archajon',
    mockBaubles: 'Шаров: 3',
    mockBaublesLabel: 'Шары на ёлке',
    mockTree: 'Ёлка Анвара',
    mockTop: 'Топ 9/10',
    names: ['Анвар', 'Азиза', 'Жасур', 'Мадина'],
    lettersTitle: 'Письма откроются в полночь',
    lettersBody: 'Напиши тайное письмо: оно откроется только в новогоднюю ночь.',
    lettersDate: 'Откроется 1 января в полночь',
    trust: ['Обязательной подписки на канал нет', 'Карта не нужна, только Telegram Stars', 'Твои ответы только для игры', 'Данные можно удалить в любой момент'],
    privacy: 'Конфиденциальность',
    terms: 'Условия',
    finalTitle: 'Создай свою ёлку прямо сейчас',
    finalBenefit: '10 вопросов · Около 1 минуты',
    footerRights: 'Все права защищены',
  },
  en: {
    name: 'English',
    title: 'Archajon: how well do your friends know you?',
    description: 'A New Year game in Telegram: answer 10 questions and send the link to your friends. Each friend who guesses hangs a named bauble on your tree.',
    cta: 'Play in Telegram',
    h1: 'How well do your friends know you?',
    sub: 'Answer 10 questions and send your link to friends. When a friend answers, a bauble with their name appears on your tree.',
    qr: 'Scan with your phone camera',
    players: '{n} people have played',
    days: '{n} days until New Year',
    treeAlt: 'A New Year tree with a golden star and named baubles',
    howTitle: 'How it works',
    steps: [
      ['Answer 10 questions', 'Pick 10 short, fun questions about yourself and answer them.'],
      ['Send the link to your friends', 'Share your personal link in Telegram groups or with people close to you.'],
      ['Watch your tree fill up', 'When friends answer, baubles with their names appear on your tree.'],
    ],
    resultBadge: 'Sample result',
    resultTitle: 'Who knows you best?',
    resultBody: 'For example, {score} means a friend guessed 9 of your 10 answers. Every friend shows up both in the ranking and as a coloured named bauble on your tree.',
    mockApp: 'Archajon',
    mockBaubles: '3 baubles hung',
    mockBaublesLabel: 'Baubles on the tree',
    mockTree: "Anvar's tree",
    mockTop: 'Top 9/10',
    names: ['Anvar', 'Aziza', 'Jasur', 'Madina'],
    lettersTitle: 'Letters open at midnight',
    lettersBody: 'Write a secret letter: it opens only on New Year night.',
    lettersDate: 'Opens at midnight on 1 January',
    trust: ['No mandatory channel subscription', 'No card needed, Telegram Stars only', 'Your answers are only for the game', 'You can delete your data at any time'],
    privacy: 'Privacy',
    terms: 'Terms',
    finalTitle: 'Create your tree right now',
    finalBenefit: '10 questions · About 1 minute',
    footerRights: 'All rights reserved',
  },
  kk: {
    name: 'Қазақша',
    title: 'Archajon: достарың сені қаншалық біледі?',
    description: 'Telegram-дағы Жаңа жыл ойыны: 10 сұраққа жауап беріп, сілтемені достарыңа жібер. Әр тапқан дос үшін шыршаға аты жазылған шар ілінеді.',
    cta: 'Telegram-да ойнау',
    h1: 'Достарың сені қаншалық біледі?',
    sub: '10 сұраққа жауап беріп, сілтемені достарыңа жібер. Дос жауап бергенде, шыршаңда оның аты жазылған шар пайда болады.',
    qr: 'Телефон камерасымен сканерле',
    players: '{n} адам ойнады',
    days: 'Жаңа жылға дейін {n} күн',
    treeAlt: 'Алтын жұлдызды, аты жазылған шарлары бар Жаңа жыл шыршасы',
    howTitle: 'Қалай жұмыс істейді',
    steps: [
      ['10 сұраққа жауап бер', 'Өзің туралы 10 қысқа әрі қызықты сұрақты таңдап, жауап бер.'],
      ['Сілтемені достарыңа жібер', 'Жеке сілтемеңді Telegram топтарына немесе жақындарыңа жібер.'],
      ['Шыршаң шарлармен безенсін', 'Достарың жауап бергенде, шыршаңда олардың аты жазылған шарлар пайда болады.'],
    ],
    resultBadge: 'Үлгі нәтиже',
    resultTitle: 'Сені кім ең жақсы біледі?',
    resultBody: 'Мысалы, {score}: дос 10 жауаптың 9-ын дұрыс тапты. Әр дос рейтингте де, шыршаңдағы түрлі-түсті аты жазылған шар ретінде де көрінеді.',
    mockApp: 'Archajon',
    mockBaubles: '3 шар ілінді',
    mockBaublesLabel: 'Шыршадағы шарлар',
    mockTree: 'Анварның шыршасы',
    mockTop: 'Топ 9/10',
    names: ['Анвар', 'Азиза', 'Жасұр', 'Мадина'],
    lettersTitle: 'Хаттар түн ортасында ашылады',
    lettersBody: 'Құпия хат жаз: ол тек Жаңа жыл түнінде ашылады.',
    lettersDate: '1 қаңтарда түн ортасында ашылады',
    trust: ['Арнаға міндетті жазылу жоқ', 'Карта қажет емес, тек Telegram Stars', 'Жауаптарың тек ойын үшін', 'Деректерді кез келген уақытта жоюға болады'],
    privacy: 'Құпиялылық',
    terms: 'Шарттар',
    finalTitle: 'Шыршаңды қазір жаса',
    finalBenefit: '10 сұрақ · Шамамен 1 минут',
    footerRights: 'Барлық құқықтар қорғалған',
  },
  tg: {
    name: 'Тоҷикӣ',
    title: 'Archajon: дӯстонат туро то чӣ андоза мешиносанд?',
    description: 'Бозии Соли нав дар Telegram: ба 10 савол ҷавоб деҳ ва истинодро ба дӯстонат фирист. Барои ҳар касе, ки ҳадс занад, ба арча тӯби номдор овезон мешавад.',
    cta: 'Дар Telegram бозӣ кардан',
    h1: 'Дӯстонат туро то чӣ андоза мешиносанд?',
    sub: 'Ба 10 савол ҷавоб деҳ ва истинодро ба дӯстонат фирист. Вақте дӯстат ҷавоб медиҳад, ба арчаат тӯбе бо номи ӯ меояд.',
    qr: 'Бо камераи телефон скан кун',
    players: '{n} нафар бозӣ кард',
    days: 'То Соли нав {n} рӯз',
    treeAlt: 'Арчаи Соли нав бо ситораи тиллоӣ ва тӯбҳои номдор',
    howTitle: 'Чӣ тавр кор мекунад',
    steps: [
      ['Ба 10 савол ҷавоб деҳ', 'Аз саволҳои кӯтоҳ ва шавқовар дар бораи худат 10-тоашро интихоб карда, ҷавоб деҳ.'],
      ['Истинодро ба дӯстон фирист', 'Истиноди шахсиатро ба гурӯҳҳои Telegram ё наздиконат фирист.'],
      ['Бигзор арчаат бо тӯбҳо оро ёбад', 'Вақте дӯстон ҷавоб медиҳанд, тӯбҳо бо номҳояшон ба арчаат меоянд.'],
    ],
    resultBadge: 'Натиҷаи намунавӣ',
    resultTitle: 'Кӣ туро аз ҳама беҳтар мешиносад?',
    resultBody: 'Масалан, {score}: дӯст аз 10 ҷавоб 9-тоашро дуруст ёфт. Ҳар дӯст ҳам дар рӯйхати рейтинг, ҳам ҳамчун тӯби рангини номдор дар арчаат менамояд.',
    mockApp: 'Archajon',
    mockBaubles: '3 тӯб овезон шуд',
    mockBaublesLabel: 'Тӯбҳо дар арча',
    mockTree: 'Арчаи Анвар',
    mockTop: 'Топ 9/10',
    names: ['Анвар', 'Азиза', 'Ҷасур', 'Мадина'],
    lettersTitle: 'Мактубҳо нимашаб кушода мешаванд',
    lettersBody: 'Мактуби махфӣ нависед: он танҳо дар шаби Соли нав кушода мешавад.',
    lettersDate: '1 январ нимашаб кушода мешавад',
    trust: ['Обуна ба канал ҳатмӣ нест', 'Корт лозим нест, танҳо Telegram Stars', 'Ҷавобҳоят танҳо барои бозӣ', 'Маълумотро дар ҳар вақт нест кардан мумкин аст'],
    privacy: 'Махфият',
    terms: 'Шартҳо',
    finalTitle: 'Арчаатро ҳозир созед',
    finalBenefit: '10 савол · Тақрибан 1 дақиқа',
    footerRights: 'Ҳамаи ҳуқуқҳо ҳифз шудаанд',
  },
  tr: {
    name: 'Türkçe',
    title: 'Archajon: arkadaşların seni ne kadar iyi tanıyor?',
    description: "Telegram'da bir Yeni Yıl oyunu: 10 soruyu yanıtlayın, bağlantıyı arkadaşlarınıza gönderin. Tahmin eden her arkadaş ağacınıza isimli bir süs topu asar.",
    cta: "Telegram'da oyna",
    h1: 'Arkadaşların seni ne kadar iyi tanıyor?',
    sub: 'Önce 10 soruyu yanıtlayın, sonra bağlantınızı arkadaşlarınıza gönderin. Bir arkadaşınız yanıtlayınca ağacınızda onun adını taşıyan bir top belirir.',
    qr: 'Telefon kameranızla tarayın',
    players: '{n} kişi oynadı',
    days: 'Yılbaşına {n} gün kaldı',
    treeAlt: 'Altın yıldızlı ve isimli süs toplarıyla bezeli Yeni Yıl ağacı',
    howTitle: 'Nasıl çalışır',
    steps: [
      ['10 soruyu yanıtlayın', 'Kendinizle ilgili kısa ve eğlenceli sorulardan 10 tanesini seçip yanıtlayın.'],
      ['Bağlantıyı arkadaşlarınıza gönderin', 'Kişisel bağlantınızı Telegram gruplarına veya yakınlarınıza gönderin.'],
      ['Ağacınız toplarla süslensin', 'Arkadaşlarınız yanıtladıkça ağacınızda isimlerinin yazılı olduğu toplar belirir.'],
    ],
    resultBadge: 'Örnek sonuç',
    resultTitle: 'Seni en iyi kim tanıyor?',
    resultBody: 'Örneğin {score}: bir arkadaşınız 10 yanıtın 9’unu doğru bildi. Her arkadaş hem sıralamada hem de ağacınızda renkli, isimli bir top olarak görünür.',
    mockApp: 'Archajon',
    mockBaubles: '3 süs topu asıldı',
    mockBaublesLabel: 'Ağaçtaki toplar',
    mockTree: "Anvar'ın ağacı",
    mockTop: 'İlk 9/10',
    names: ['Anvar', 'Aziza', 'Jasur', 'Madina'],
    lettersTitle: 'Mektuplar gece yarısı açılır',
    lettersBody: 'Gizli bir mektup yazın: yalnızca Yeni Yıl gecesi açılır.',
    lettersDate: '1 Ocak gece yarısı açılır',
    trust: ['Zorunlu kanal aboneliği yok', 'Kart gerekmez, yalnızca Telegram Stars', 'Yanıtlarınız yalnızca oyun içindir', 'Verilerinizi istediğiniz zaman silebilirsiniz'],
    privacy: 'Gizlilik',
    terms: 'Koşullar',
    finalTitle: 'Ağacınızı hemen oluşturun',
    finalBenefit: '10 soru · Yaklaşık 1 dakika',
    footerRights: 'Tüm hakları saklıdır',
  },
  ar: {
    name: 'العربية',
    title: 'Archajon: ما مدى معرفة أصدقائك بك؟',
    description: 'لعبة رأس السنة في تيليجرام: أجب عن 10 أسئلة وأرسل الرابط إلى أصدقائك. كل صديق يخمّن يعلّق كرة زينة باسمه على شجرتك.',
    cta: 'العب في تيليجرام',
    h1: 'ما مدى معرفة أصدقائك بك؟',
    sub: 'أجب عن 10 أسئلة وأرسل رابطك إلى أصدقائك. عندما يجيب صديق تظهر على شجرتك كرة زينة باسمه.',
    qr: 'امسح الرمز بكاميرا هاتفك',
    players: 'لعب {n} شخصًا',
    days: '{n} يومًا حتى رأس السنة',
    treeAlt: 'شجرة رأس السنة بنجمة ذهبية وكرات زينة بأسماء الأصدقاء',
    howTitle: 'كيف تعمل اللعبة',
    steps: [
      ['أجب عن 10 أسئلة', 'اختر 10 أسئلة قصيرة وممتعة عن نفسك وأجب عنها.'],
      ['أرسل الرابط إلى أصدقائك', 'أرسل رابطك الشخصي إلى مجموعات تيليجرام أو إلى المقربين منك.'],
      ['دع شجرتك تتزين بالكرات', 'كلما أجاب صديق ظهرت على شجرتك كرة زينة تحمل اسمه.'],
    ],
    resultBadge: 'نتيجة نموذجية',
    resultTitle: 'من يعرفك أفضل؟',
    resultBody: 'مثلًا {score}: خمّن صديق 9 إجابات من 10 بشكل صحيح. يظهر كل صديق في الترتيب وكذلك ككرة زينة ملونة باسمه على شجرتك.',
    mockApp: 'Archajon',
    mockBaubles: 'عُلّقت 3 كرات',
    mockBaublesLabel: 'الكرات على الشجرة',
    mockTree: 'شجرة أنور',
    mockTop: 'الأعلى 9/10',
    names: ['أنور', 'عزيزة', 'جسور', 'مدينة'],
    lettersTitle: 'تُفتح الرسائل عند منتصف الليل',
    lettersBody: 'اكتب رسالة سرية: لن تُفتح إلا في ليلة رأس السنة.',
    lettersDate: 'تُفتح في منتصف ليل 1 يناير',
    trust: ['لا يوجد اشتراك إجباري في القناة', 'لا حاجة لبطاقة، فقط Telegram Stars', 'إجاباتك للعبة فقط', 'يمكنك حذف بياناتك في أي وقت'],
    privacy: 'الخصوصية',
    terms: 'الشروط',
    finalTitle: 'أنشئ شجرتك الآن',
    finalBenefit: '10 أسئلة · نحو دقيقة واحدة',
    footerRights: 'جميع الحقوق محفوظة',
  },
};
