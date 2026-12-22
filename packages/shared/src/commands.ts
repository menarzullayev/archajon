import type { Lang } from './i18n/index.js';

// ARCHA.65: one handler per canonical command; every language gets its own Latin name in the BotFather menu.
// Telegram allows only [a-z0-9_]{1,32} as a command name, so localized names are transliterations.
export const CANONICAL_COMMANDS = ['start', 'archa', 'karta', 'maktub', 'ballar', 'top', 'lang', 'help', 'paysupport', 'qorbobo', 'sir', 'sovga', 'raqam', 'elon', 'kanal'] as const;
export type CanonicalCommand = (typeof CANONICAL_COMMANDS)[number];

export const PRIVATE_MENU: readonly CanonicalCommand[] = ['start', 'archa', 'karta', 'maktub', 'ballar', 'top', 'lang', 'help', 'paysupport', 'sovga'];
export const GROUP_MENU: readonly CanonicalCommand[] = ['qorbobo', 'sir', 'top', 'sovga'];

type Entry = readonly [name: string, description: string];
type Table = Record<CanonicalCommand, Entry>;

/** Menu name and description per language (descriptions ≤ 24 chars, no emoji). Canonical names keep working in every language. */
export const COMMAND_MENU: Record<Lang, Table> = {
  uz: {
    start: ['start', 'Boshlash'], archa: ['archa', 'Archam'], karta: ['karta', 'Tabrik kartasi'], maktub: ['maktub', 'Yangi yil maktublari'],
    ballar: ['ballar', 'Ballarim'], top: ['top', 'Reyting'], lang: ['lang', 'Tilni tanlash'], help: ['help', 'Yordam'],
    paysupport: ['paysupport', "To'lov yordami"], qorbobo: ['qorbobo', "Guruh o'yini"], sir: ['sir', 'Guruh sirlari'], sovga: ["sovga","Sirli sovg'a (Qorbobo)"], raqam: ['raqam', "Raqam bo'yicha topish"], elon: ['elon', "Guruhga e'lon"], kanal: ['kanal', 'Kanal archasi'],
  },
  ru: {
    start: ['start', 'Начать игру'], archa: ['yolka', 'Моя ёлка'], karta: ['otkrytka', 'Открытка'], maktub: ['pisma', 'Новогодние письма'],
    ballar: ['ochki', 'Мои очки'], top: ['top', 'Рейтинг'], lang: ['yazyk', 'Выбор языка'], help: ['help', 'Помощь'],
    paysupport: ['paysupport', 'Помощь с оплатой'], qorbobo: ['dedmoroz', 'Игра в группе'], sir: ['tayny', 'Секреты группы'], sovga: ["podarok","Тайный Санта"], raqam: ['raqam', 'Поиск по номеру'], elon: ['elon', 'В группу'], kanal: ['kanal', 'Ёлка канала'],
  },
  en: {
    start: ['start', 'Start the game'], archa: ['tree', 'My tree'], karta: ['card', 'Greeting card'], maktub: ['letters', 'New Year letters'],
    ballar: ['points', 'My points'], top: ['top', 'Leaderboard'], lang: ['language', 'Choose language'], help: ['help', 'Help'],
    paysupport: ['paysupport', 'Payment support'], qorbobo: ['santa', 'Group game'], sir: ['secrets', 'Group secrets'], sovga: ["gift","Secret Santa"], raqam: ['raqam', 'Find by number'], elon: ['elon', 'Announce in group'], kanal: ['kanal', 'Channel tree'],
  },
  kk: {
    start: ['start', 'Ойынды бастау'], archa: ['shyrsha', 'Менің шыршам'], karta: ['ashykhat', 'Құттықтау картасы'], maktub: ['hat', 'Жаңа жыл хаттары'],
    ballar: ['upai', 'Ұпайларым'], top: ['top', 'Рейтинг'], lang: ['til', 'Тілді таңдау'], help: ['help', 'Көмек'],
    paysupport: ['paysupport', 'Төлем көмегі'], qorbobo: ['ayazata', 'Топтық ойын'], sir: ['qupia', 'Топ құпиялары'], sovga: ["syilyq","Құпия Санта"], raqam: ['raqam', 'Нөмір бойынша табу'], elon: ['elon', 'Топқа хабар'], kanal: ['kanal', 'Арна шыршасы'],
  },
  tg: {
    start: ['start', 'Оғози бозӣ'], archa: ['archa', 'Арчаи ман'], karta: ['tabriknoma', 'Табрикнома'], maktub: ['maktub', 'Мактубҳои Соли нав'],
    ballar: ['holho', 'Холҳои ман'], top: ['top', 'Рейтинг'], lang: ['zabon', 'Интихоби забон'], help: ['help', 'Кӯмак'],
    paysupport: ['paysupport', 'Кӯмак дар пардохт'], qorbobo: ['bobobarfi', 'Бозии гурӯҳӣ'], sir: ['sirho', 'Асрори гурӯҳ'], sovga: ["tuhfa","Сантаи пинҳонӣ"], raqam: ['raqam', 'Ёфтан бо рақам'], elon: ['elon', 'Ба гурӯҳ'], kanal: ['kanal', 'Арчаи канал'],
  },
  tr: {
    start: ['start', 'Oyunu başlat'], archa: ['agac', 'Ağacım'], karta: ['kart', 'Tebrik kartı'], maktub: ['mektup', 'Yılbaşı mektupları'],
    ballar: ['puan', 'Puanlarım'], top: ['top', 'Sıralama'], lang: ['dil', 'Dil seçimi'], help: ['help', 'Yardım'],
    paysupport: ['paysupport', 'Ödeme desteği'], qorbobo: ['noelbaba', 'Grup oyunu'], sir: ['sirlar', 'Grup sırları'], sovga: ["hediye","Gizli Noel Baba"], raqam: ['raqam', 'Numarayla bul'], elon: ['elon', 'Gruba duyur'], kanal: ['kanal', 'Kanal ağacı'],
  },
  ar: {
    start: ['start', 'ابدأ اللعبة'], archa: ['shajara', 'شجرتي'], karta: ['bitaqa', 'بطاقة تهنئة'], maktub: ['rasail', 'رسائل رأس السنة'],
    ballar: ['nuqat', 'نقاطي'], top: ['top', 'الترتيب'], lang: ['lugha', 'اختيار اللغة'], help: ['help', 'مساعدة'],
    paysupport: ['paysupport', 'دعم الدفع'], qorbobo: ['santa', 'لعبة جماعية'], sir: ['asrar', 'أسرار المجموعة'], sovga: ["hadiya","الهدايا السرية"], raqam: ['raqam', 'البحث بالرقم'], elon: ['elon', 'إعلان للمجموعة'], kanal: ['kanal', 'شجرة القناة'],
  },
};

/** Every localized name -> its canonical command (canonical names map to themselves). */
export const COMMAND_ALIASES: ReadonlyMap<string, CanonicalCommand> = (() => {
  const m = new Map<string, CanonicalCommand>();
  for (const c of CANONICAL_COMMANDS) m.set(c, c);
  for (const table of Object.values(COMMAND_MENU)) {
    for (const c of CANONICAL_COMMANDS) {
      const name = table[c][0];
      const prev = m.get(name);
      if (prev && prev !== c) throw new Error(`command name ${name} maps to both ${prev} and ${c}`);
      m.set(name, c);
    }
  }
  return m;
})();

/** setMyCommands payload for one language and scope. */
export function menuCommands(lang: Lang, scope: 'private' | 'group', skip: readonly CanonicalCommand[] = []): { command: string; description: string }[] {
  return (scope === 'private' ? PRIVATE_MENU : GROUP_MENU).filter((c) => !skip.includes(c)).map((c) => {
    const [command, description] = COMMAND_MENU[lang][c];
    return { command, description };
  });
}
