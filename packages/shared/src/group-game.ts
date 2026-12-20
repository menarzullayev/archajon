// Owner decision 81 (2026-12-20): the group game "Kim yaxshi biladi". The numbers of the rules and the texts of the game in 7 languages.
// Kept apart from i18n/<lang>.ts (which the other bot work edits), like the card flow's texts; test/group-game.test.ts checks that every language has every key and the same placeholders.
import type { Lang } from './i18n/index.js';

export const GROUP_GAME = {
  minPlayers: 3, maxPlayers: 20, rounds: 5,
  /** the chosen person's time to mark the true option; without a mark the round is skipped (the spec has no limit here, a stuck game would hold the group for 10 minutes) */
  markSeconds: 120,
  guessSeconds: 30,
  /** how long a round's result stays alone before the next question appears */
  resultSeconds: 4,
  /** no press for this long ends the game (no points) */
  idleMinutes: 10,
  /** a finished game's rows are kept this long, then deleted */
  keepDays: 30,
} as const;

/** 1st, 2nd, 3rd place. One reward per person per day and one rewarded game per group per day (UTC days, the ledger's earn limit counts the same day). */
export const GROUP_GAME_POINTS = { 1: 5, 2: 3, 3: 1 } as const;
export type GroupGamePlace = keyof typeof GROUP_GAME_POINTS;

/** `?startgroup=qorbobo` (add the bot to a group) and `?start=qorbobo` carry this payload. */
export const GROUP_GAME_PAYLOAD = 'qorbobo';

/** Placeholders: {n} {r} {total} {name} {names} {answer} {s}. Toasts (t*) are at most 200 characters (Telegram's limit). */
export interface GroupGameTexts {
  title: string; rule: string; players: string; needMore: string; canStart: string; btnJoin: string; btnBegin: string; started: string;
  roundHead: string; markAsk: string; guessAsk: string; resCorrect: string; resFound: string; resNone: string; resSkipped: string;
  finalTitle: string; rewardsTitle: string; noRewardGroup: string; noRewardPerson: string; noScorers: string; noAccount: string;
  ended: string; endedLobby: string; alreadyOpen: string; alreadyPlaying: string;
  tJoined: string; tAlready: string; tFull: string; tNeed: string; tWho: string; tClosed: string; tStale: string; tNotPlayer: string; tWait: string;
  tMarked: string; tOwn: string; tAccepted: string; tTwice: string; tLate: string; tNoQuestions: string;
}

const uz: GroupGameTexts = {
  title: "🎅 Kim yaxshi biladi?",
  rule: "Bot ketma-ket guruhdagilardan biri haqida savol beradi. O'sha odam rost javobni yashirin belgilaydi, qolganlar topishga harakat qiladi. Eng ko'p topgan yutadi! 🏆",
  players: "👥 Qatnashchilar ({n}):", needMore: "✋ «Men ham» ni bos. Boshlash uchun yana {n} kishi kerak.", canStart: "▶️ Hammasi tayyor bo'lsa, «Boshlash» ni bos.",
  btnJoin: "✋ Men ham", btnBegin: "▶️ Boshlash",
  started: "🎅 Kim yaxshi biladi?\n\nO'yin boshlandi: {r} raund, {n} qatnashchi. Omad! 🍀",
  roundHead: "🎅 {n}/{total} · Savol {name} haqida",
  markAsk: "⏳ {name}, rost javobingni belgila: tugmalardan birini bos. Boshqalar nimani tanlaganingni ko'rmaydi.",
  guessAsk: "🎯 Qolganlar, {name} nimani belgilagan? {s} soniyang bor: tugmalardan birini bos.",
  resCorrect: "✅ To'g'ri javob: {answer}", resFound: "🎯 Topganlar: {names}", resNone: "😅 Hech kim topa olmadi.", resSkipped: "⌛ {name} javob bermadi, raund o'tkazib yuborildi.",
  finalTitle: "🏆 Natijalar", rewardsTitle: "🎁 Archajon ballari:",
  noRewardGroup: "ℹ️ Bu guruhga bugun allaqachon ball berilgan, shuning uchun bu o'yinda ball yo'q. Ballli o'yin kuniga bir marta.",
  noRewardPerson: "ℹ️ {names}: bugun mukofotini olgan (kuniga bir marta).", noScorers: "😅 Bu safar hech kim ball olmadi.",
  noAccount: "👉 {names}: ballni olish uchun botni och.",
  ended: "⌛ 10 daqiqa hech kim javob bermadi, o'yin tugadi. Yangi o'yin: /qorbobo", endedLobby: "⌛ O'yin boshlanmadi: 10 daqiqa o'tdi. Yangi o'yin: /qorbobo",
  alreadyOpen: "Bu guruhda o'yin ochiq: yuqoridagi xabarda «Men ham» ni bos.", alreadyPlaying: "Bu guruhda o'yin davom etyapti. Tugagach, /qorbobo bilan yangisini och.",
  tJoined: "✋ Qo'shilding!", tAlready: "Sen ro'yxatdasan.", tFull: "O'yin to'lib bo'ldi.", tNeed: "Boshlash uchun kamida {n} kishi kerak.",
  tWho: "«Boshlash» ni o'yinni ochgan odam yoki guruh admini bosadi.", tClosed: "Bu o'yin allaqachon boshlangan yoki tugagan.", tStale: "Bu tugma eskirgan.",
  tNotPlayer: "Sen bu o'yinda yo'qsan. Keyingisiga «Men ham» bilan qo'shil.", tWait: "Avval {name} javob beradi.", tMarked: "✅ Belgilandi! Endi boshqalar topadi.",
  tOwn: "Bu savol sen haqingda: javobingni allaqachon belgilading.", tAccepted: "✅ Qabul qilindi.", tTwice: "Sen allaqachon javob bergansan.", tLate: "Bu raund tugagan.",
  tNoQuestions: "Savollarni yuklab bo'lmadi. Birozdan keyin qayta urinib ko'r.",
};

const ru: GroupGameTexts = {
  title: "🎅 Кто лучше знает?",
  rule: "Бот по очереди задаёт вопрос про одного из участников группы. Этот человек тайно отмечает правду, остальные пытаются угадать. Кто угадает больше, тот и победил! 🏆",
  players: "👥 Участники ({n}):", needMore: "✋ Нажми «Я тоже». Для старта нужно ещё: {n}.", canStart: "▶️ Все готовы? Жми «Начать».",
  btnJoin: "✋ Я тоже", btnBegin: "▶️ Начать",
  started: "🎅 Кто лучше знает?\n\nИгра началась: раундов — {r}, участников — {n}. Удачи! 🍀",
  roundHead: "🎅 {n}/{total} · Вопрос про {name}",
  markAsk: "⏳ {name}, отметь свой настоящий ответ: нажми одну из кнопок. Остальные не увидят, что ты выбрал.",
  guessAsk: "🎯 Остальные, что отметил(а) {name}? У вас {s} сек.: нажми одну из кнопок.",
  resCorrect: "✅ Правильный ответ: {answer}", resFound: "🎯 Угадали: {names}", resNone: "😅 Никто не угадал.", resSkipped: "⌛ {name} не ответил(а), раунд пропущен.",
  finalTitle: "🏆 Итоги", rewardsTitle: "🎁 Очки Archajon:",
  noRewardGroup: "ℹ️ Эта группа уже получила очки сегодня, поэтому в этой игре очков нет. Игра с очками — раз в день.",
  noRewardPerson: "ℹ️ {names}: уже получил(и) награду сегодня (раз в день).", noScorers: "😅 В этот раз никто не набрал очков.",
  noAccount: "👉 {names}: чтобы получить очки, открой бота.",
  ended: "⌛ 10 минут никто не отвечал, игра закончена. Новая игра: /qorbobo", endedLobby: "⌛ Игра не началась: прошло 10 минут. Новая игра: /qorbobo",
  alreadyOpen: "В этой группе игра уже открыта: нажми «Я тоже» в сообщении выше.", alreadyPlaying: "В этой группе игра идёт. Когда закончится, открой новую через /qorbobo.",
  tJoined: "✋ Ты в игре!", tAlready: "Ты уже в списке.", tFull: "Игра заполнена.", tNeed: "Для старта нужно минимум {n} человек.",
  tWho: "Кнопку «Начать» нажимает тот, кто открыл игру, или админ группы.", tClosed: "Эта игра уже началась или закончилась.", tStale: "Эта кнопка устарела.",
  tNotPlayer: "Тебя нет в этой игре. В следующую вступи кнопкой «Я тоже».", tWait: "Сначала отвечает {name}.", tMarked: "✅ Отмечено! Теперь остальные угадывают.",
  tOwn: "Этот вопрос про тебя: ты уже отметил(а) ответ.", tAccepted: "✅ Принято.", tTwice: "Ты уже ответил(а).", tLate: "Этот раунд закончен.",
  tNoQuestions: "Не удалось загрузить вопросы. Попробуй чуть позже.",
};

const en: GroupGameTexts = {
  title: "🎅 Who knows best?",
  rule: "The bot asks a question about one group member at a time. That person secretly marks the true answer and everyone else tries to find it. Whoever finds the most wins! 🏆",
  players: "👥 Players ({n}):", needMore: "✋ Tap “Me too”. {n} more needed to start.", canStart: "▶️ Everyone in? Tap “Start”.",
  btnJoin: "✋ Me too", btnBegin: "▶️ Start",
  started: "🎅 Who knows best?\n\nThe game has started: {r} rounds, {n} players. Good luck! 🍀",
  roundHead: "🎅 {n}/{total} · A question about {name}",
  markAsk: "⏳ {name}, mark your true answer: tap one of the buttons. Nobody will see what you picked.",
  guessAsk: "🎯 Everyone else, what did {name} mark? You have {s} seconds: tap one of the buttons.",
  resCorrect: "✅ Correct answer: {answer}", resFound: "🎯 Got it: {names}", resNone: "😅 Nobody got it.", resSkipped: "⌛ {name} didn't answer, the round was skipped.",
  finalTitle: "🏆 Results", rewardsTitle: "🎁 Archajon points:",
  noRewardGroup: "ℹ️ This group already earned points today, so this game gives none. One points game per group per day.",
  noRewardPerson: "ℹ️ {names}: already got a reward today (once a day).", noScorers: "😅 Nobody scored this time.",
  noAccount: "👉 {names}: open the bot to get your points.",
  ended: "⌛ Nobody answered for 10 minutes, so the game ended. New game: /qorbobo", endedLobby: "⌛ The game never started: 10 minutes passed. New game: /qorbobo",
  alreadyOpen: "A game is open in this group: tap “Me too” in the message above.", alreadyPlaying: "A game is running in this group. When it ends, open a new one with /qorbobo.",
  tJoined: "✋ You're in!", tAlready: "You're already on the list.", tFull: "The game is full.", tNeed: "At least {n} players are needed to start.",
  tWho: "Only the person who opened the game or a group admin can press “Start”.", tClosed: "This game has already started or ended.", tStale: "This button is out of date.",
  tNotPlayer: "You're not in this game. Join the next one with “Me too”.", tWait: "{name} answers first.", tMarked: "✅ Marked! Now the others guess.",
  tOwn: "This question is about you: you already marked your answer.", tAccepted: "✅ Got it.", tTwice: "You've already answered.", tLate: "This round is over.",
  tNoQuestions: "Couldn't load the questions. Try again in a moment.",
};

const kk: GroupGameTexts = {
  title: "🎅 Кім жақсы біледі?",
  rule: "Бот топтағылардың бірі туралы бірінен соң бірі сұрақ қояды. Сол адам дұрыс жауапты жасырын белгілейді, қалғандары табуға тырысады. Ең көп тапқан жеңеді! 🏆",
  players: "👥 Қатысушылар ({n}):", needMore: "✋ «Мен де» батырмасын бас. Бастау үшін тағы {n} адам керек.", canStart: "▶️ Бәрі дайын болса, «Бастау» батырмасын бас.",
  btnJoin: "✋ Мен де", btnBegin: "▶️ Бастау",
  started: "🎅 Кім жақсы біледі?\n\nОйын басталды: {r} раунд, {n} қатысушы. Сәттілік! 🍀",
  roundHead: "🎅 {n}/{total} · Сұрақ {name} туралы",
  markAsk: "⏳ {name}, шын жауабыңды белгіле: батырмалардың бірін бас. Басқалар нені таңдағаныңды көрмейді.",
  guessAsk: "🎯 Қалғандар, {name} нені белгіледі? {s} секундың бар: батырмалардың бірін бас.",
  resCorrect: "✅ Дұрыс жауап: {answer}", resFound: "🎯 Тапқандар: {names}", resNone: "😅 Ешкім таба алмады.", resSkipped: "⌛ {name} жауап бермеді, раунд өткізіліп жіберілді.",
  finalTitle: "🏆 Нәтижелер", rewardsTitle: "🎁 Archajon ұпайлары:",
  noRewardGroup: "ℹ️ Бұл топқа бүгін ұпай беріліп қойған, сондықтан бұл ойында ұпай жоқ. Ұпайлы ойын күніне бір рет.",
  noRewardPerson: "ℹ️ {names}: бүгін сыйлығын алып қойған (күніне бір рет).", noScorers: "😅 Бұл жолы ешкім ұпай алмады.",
  noAccount: "👉 {names}: ұпайды алу үшін ботты аш.",
  ended: "⌛ 10 минут ешкім жауап бермеді, ойын аяқталды. Жаңа ойын: /qorbobo", endedLobby: "⌛ Ойын басталмады: 10 минут өтті. Жаңа ойын: /qorbobo",
  alreadyOpen: "Бұл топта ойын ашық: жоғарыдағы хабарламада «Мен де» батырмасын бас.", alreadyPlaying: "Бұл топта ойын жүріп жатыр. Біткенде /qorbobo арқылы жаңасын аш.",
  tJoined: "✋ Қосылдың!", tAlready: "Сен тізімдесің.", tFull: "Ойын толып қалды.", tNeed: "Бастау үшін кемінде {n} адам керек.",
  tWho: "«Бастау» батырмасын ойынды ашқан адам немесе топ әкімшісі басады.", tClosed: "Бұл ойын басталып қойған немесе аяқталған.", tStale: "Бұл батырма ескірген.",
  tNotPlayer: "Сен бұл ойында жоқсың. Келесісіне «Мен де» арқылы қосыл.", tWait: "Алдымен {name} жауап береді.", tMarked: "✅ Белгіленді! Енді басқалар табады.",
  tOwn: "Бұл сұрақ сен туралы: жауабыңды белгілеп қойдың.", tAccepted: "✅ Қабылданды.", tTwice: "Сен жауап беріп қойдың.", tLate: "Бұл раунд аяқталды.",
  tNoQuestions: "Сұрақтарды жүктеу мүмкін болмады. Сәлден кейін қайталап көр.",
};

const tg: GroupGameTexts = {
  title: "🎅 Кӣ беҳтар медонад?",
  rule: "Бот пай дар пай дар бораи яке аз аъзои гурӯҳ савол медиҳад. Он шахс ҷавоби дурустро пинҳонӣ қайд мекунад, боқӣ кӯшиш мекунанд онро ёбанд. Ҳар кӣ бештар ёбад, ғолиб аст! 🏆",
  players: "👥 Иштирокчиён ({n}):", needMore: "✋ Тугмаи «Ман ҳам»-ро пахш кун. Барои оғоз боз {n} нафар лозим аст.", canStart: "▶️ Вақте ҳама омода бошанд, «Оғоз»-ро пахш кун.",
  btnJoin: "✋ Ман ҳам", btnBegin: "▶️ Оғоз",
  started: "🎅 Кӣ беҳтар медонад?\n\nБозӣ оғоз шуд: {r} давр, {n} иштирокчӣ. Барори кор! 🍀",
  roundHead: "🎅 {n}/{total} · Савол дар бораи {name}",
  markAsk: "⏳ {name}, ҷавоби дурустатро қайд кун: яке аз тугмаҳоро пахш кун. Дигарон намебинанд, ки чиро интихоб кардӣ.",
  guessAsk: "🎯 Дигарон, {name} чиро қайд кардааст? {s} сония вақт дорӣ: яке аз тугмаҳоро пахш кун.",
  resCorrect: "✅ Ҷавоби дуруст: {answer}", resFound: "🎯 Ёфтагон: {names}", resNone: "😅 Касе наёфт.", resSkipped: "⌛ {name} ҷавоб надод, давр гузаронида шуд.",
  finalTitle: "🏆 Натиҷаҳо", rewardsTitle: "🎁 Холҳои Archajon:",
  noRewardGroup: "ℹ️ Ба ин гурӯҳ имрӯз аллакай хол дода шудааст, барои ҳамин дар ин бозӣ хол нест. Бозии холдор рӯзе як маротиба аст.",
  noRewardPerson: "ℹ️ {names}: имрӯз мукофоти худро гирифтааст (рӯзе як маротиба).", noScorers: "😅 Ин дафъа касе хол нагирифт.",
  noAccount: "👉 {names}: барои гирифтани хол ботро кушо.",
  ended: "⌛ 10 дақиқа касе ҷавоб надод, бозӣ тамом шуд. Бозии нав: /qorbobo", endedLobby: "⌛ Бозӣ оғоз нашуд: 10 дақиқа гузашт. Бозии нав: /qorbobo",
  alreadyOpen: "Дар ин гурӯҳ бозӣ кушода аст: дар паёми боло «Ман ҳам»-ро пахш кун.", alreadyPlaying: "Дар ин гурӯҳ бозӣ идома дорад. Баъди тамом шудан бо /qorbobo бозии нав кушо.",
  tJoined: "✋ Ҳамроҳ шудӣ!", tAlready: "Ту дар рӯйхат ҳастӣ.", tFull: "Бозӣ пур шуд.", tNeed: "Барои оғоз ақаллан {n} нафар лозим аст.",
  tWho: "Тугмаи «Оғоз»-ро шахсе, ки бозиро кушодааст, ё админи гурӯҳ пахш мекунад.", tClosed: "Ин бозӣ аллакай оғоз шуда ё тамом шудааст.", tStale: "Ин тугма кӯҳна шудааст.",
  tNotPlayer: "Ту дар ин бозӣ нестӣ. Ба бозии оянда бо «Ман ҳам» ҳамроҳ шав.", tWait: "Аввал {name} ҷавоб медиҳад.", tMarked: "✅ Қайд шуд! Акнун дигарон меёбанд.",
  tOwn: "Ин савол дар бораи ту аст: ту аллакай ҷавобатро қайд кардӣ.", tAccepted: "✅ Қабул шуд.", tTwice: "Ту аллакай ҷавоб додӣ.", tLate: "Ин давр тамом шуд.",
  tNoQuestions: "Саволҳоро бор карда натавонистам. Баъдтар боз кӯшиш кун.",
};

const tr: GroupGameTexts = {
  title: "🎅 Kim daha iyi biliyor?",
  rule: "Bot sırayla grubun üyelerinden biri hakkında soru sorar. O kişi doğru cevabı gizlice işaretler, diğerleri bulmaya çalışır. En çok bulan kazanır! 🏆",
  players: "👥 Katılımcılar ({n}):", needMore: "✋ «Ben de» düğmesine bas. Başlamak için {n} kişi daha lazım.", canStart: "▶️ Herkes hazırsa «Başlat» düğmesine bas.",
  btnJoin: "✋ Ben de", btnBegin: "▶️ Başlat",
  started: "🎅 Kim daha iyi biliyor?\n\nOyun başladı: {r} tur, {n} katılımcı. Bol şans! 🍀",
  roundHead: "🎅 {n}/{total} · {name} hakkında soru",
  markAsk: "⏳ {name}, gerçek cevabını işaretle: düğmelerden birine bas. Diğerleri neyi seçtiğini görmez.",
  guessAsk: "🎯 Diğerleri, {name} neyi işaretledi? {s} saniyen var: düğmelerden birine bas.",
  resCorrect: "✅ Doğru cevap: {answer}", resFound: "🎯 Bilenler: {names}", resNone: "😅 Kimse bulamadı.", resSkipped: "⌛ {name} cevap vermedi, tur atlandı.",
  finalTitle: "🏆 Sonuçlar", rewardsTitle: "🎁 Archajon puanları:",
  noRewardGroup: "ℹ️ Bu grup bugün zaten puan aldı, o yüzden bu oyunda puan yok. Puanlı oyun günde bir kez.",
  noRewardPerson: "ℹ️ {names}: ödülünü bugün zaten aldı (günde bir kez).", noScorers: "😅 Bu sefer kimse puan alamadı.",
  noAccount: "👉 {names}: puanlarını almak için botu aç.",
  ended: "⌛ 10 dakika kimse cevap vermedi, oyun bitti. Yeni oyun: /qorbobo", endedLobby: "⌛ Oyun başlamadı: 10 dakika geçti. Yeni oyun: /qorbobo",
  alreadyOpen: "Bu grupta açık bir oyun var: yukarıdaki mesajda «Ben de» düğmesine bas.", alreadyPlaying: "Bu grupta oyun sürüyor. Bitince /qorbobo ile yenisini aç.",
  tJoined: "✋ Katıldın!", tAlready: "Zaten listedesin.", tFull: "Oyun doldu.", tNeed: "Başlamak için en az {n} kişi lazım.",
  tWho: "«Başlat» düğmesine oyunu açan kişi ya da grup yöneticisi basabilir.", tClosed: "Bu oyun zaten başladı ya da bitti.", tStale: "Bu düğme eskimiş.",
  tNotPlayer: "Bu oyunda yoksun. Sonrakine «Ben de» ile katıl.", tWait: "Önce {name} cevap verir.", tMarked: "✅ İşaretlendi! Şimdi diğerleri bulacak.",
  tOwn: "Bu soru senin hakkında: cevabını zaten işaretledin.", tAccepted: "✅ Alındı.", tTwice: "Zaten cevap verdin.", tLate: "Bu tur bitti.",
  tNoQuestions: "Sorular yüklenemedi. Biraz sonra tekrar dene.",
};

const ar: GroupGameTexts = {
  title: "🎉 من يعرف أكثر؟",
  rule: "يطرح البوت أسئلة عن أعضاء المجموعة واحدًا بعد الآخر. يحدّد هذا الشخص الإجابة الصحيحة سرًّا، ويحاول الباقون تخمينها. من يخمّن أكثر يفوز! 🏆",
  players: "👥 المشاركون ({n}):", needMore: "✋ اضغط «وأنا أيضًا». للبدء نحتاج إلى مشاركين إضافيين: {n}.", canStart: "▶️ إذا كان الجميع جاهزين، اضغط «ابدأ».",
  btnJoin: "✋ وأنا أيضًا", btnBegin: "▶️ ابدأ",
  started: "🎉 من يعرف أكثر؟\n\nبدأت اللعبة 🍀\nالجولات: {r} · المشاركون: {n}. بالتوفيق!",
  roundHead: "🎉 {n}/{total} · سؤال عن {name}",
  markAsk: "⏳ {name}، حدّد إجابتك الحقيقية: اضغط أحد الأزرار. لن يرى الآخرون ما اخترته.",
  guessAsk: "🎯 يا بقية المجموعة، ماذا اختار {name}؟ أمامكم {s} ثانية: اضغط أحد الأزرار.",
  resCorrect: "✅ الإجابة الصحيحة: {answer}", resFound: "🎯 أصابوا: {names}", resNone: "😅 لم يُصب أحد.", resSkipped: "⌛ لم يجب {name}، فتم تخطي الجولة.",
  finalTitle: "🏆 النتائج", rewardsTitle: "🎁 نقاط Archajon:",
  noRewardGroup: "ℹ️ حصلت هذه المجموعة على نقاط اليوم، لذلك لا نقاط في هذه اللعبة. لعبة النقاط مرة واحدة في اليوم.",
  noRewardPerson: "ℹ️ {names}: حصل على مكافأته اليوم (مرة في اليوم).", noScorers: "😅 لم يحصل أحد على نقاط هذه المرة.",
  noAccount: "👉 {names}: افتح البوت لتحصل على نقاطك.",
  ended: "⌛ لم يجب أحد لمدة 10 دقائق، فانتهت اللعبة. لعبة جديدة: /santa", endedLobby: "⌛ لم تبدأ اللعبة: مرّت 10 دقائق. لعبة جديدة: /santa",
  alreadyOpen: "هناك لعبة مفتوحة في هذه المجموعة: اضغط «وأنا أيضًا» في الرسالة أعلاه.", alreadyPlaying: "هناك لعبة جارية في هذه المجموعة. عند انتهائها افتح لعبة جديدة بـ /santa.",
  tJoined: "✋ انضممت!", tAlready: "أنت في القائمة بالفعل.", tFull: "اكتمل العدد.", tNeed: "الحد الأدنى للمشاركين: {n}.",
  tWho: "زر «ابدأ» يضغطه من فتح اللعبة أو مشرف المجموعة.", tClosed: "هذه اللعبة بدأت أو انتهت بالفعل.", tStale: "هذا الزر قديم.",
  tNotPlayer: "لست في هذه اللعبة. انضم إلى التالية بزر «وأنا أيضًا».", tWait: "يجيب {name} أولًا.", tMarked: "✅ تم التحديد! الآن يخمّن الآخرون.",
  tOwn: "هذا السؤال عنك: حدّدت إجابتك بالفعل.", tAccepted: "✅ تم الاستلام.", tTwice: "أجبت بالفعل.", tLate: "انتهت هذه الجولة.",
  tNoQuestions: "تعذّر تحميل الأسئلة. حاول بعد قليل.",
};

export const GROUP_GAME_TEXT: Record<Lang, GroupGameTexts> = { uz, ru, en, kk, tg, tr, ar };
export const gg = (lang: Lang): GroupGameTexts => GROUP_GAME_TEXT[lang];
/** `{key}` placeholders filled from `v`; an unknown placeholder stays as written. A replacer function, so a name containing `$&` is never interpreted. */
export const ggFill = (s: string, v: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
