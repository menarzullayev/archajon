import { uz, type Key } from './uz.js';

// short translations of the user-facing basics; missing nuance falls back to the same keys in uz.
export const kk: Record<Key, string> = {
  ...uz,
  start: '🎄 Archajon: достарың сені қаншалық біледі? Шыршаңды аш та, сұрақтарға жауап бер.',
  archa: '🌲 Сенің шыршаң', archaNone: 'Шыршаң әлі жоқ. Жасап, достарыңа жібер.',
  top: '🏆 Рейтинг және өңірлер', lang: '🌐 Тілді таңдаңыз:', langSet: 'Тіл өзгертілді.',
  help: '❓ Көмек\n/start /archa /top /karta /video /maktub /qorbobo /lang /paysupport /stop /privacy',
  unknown: 'Белгісіз команда. /help басыңыз.', paidThanks: '✅ Төлем қабылданды, рахмет!',
  tempError: 'Уақытша қате. Кейінірек қайталап көріңіз.', btnOpen: '🎄 Шыршаны ашу', btnShare: '📤 Дөске жіберу', btnCreate: '✨ Шырша жасау',
  uiTagline: 'Достарың сені қаншалық біледі?',
  uiContinue: 'Жалғастыру',
  uiLangTitle: 'Тілді таңдаңыз',
  uiLoading: 'Жүктелуде…',
  uiBack: 'Артқа',
  uiClose: 'Жабу',
  uiHomeCreate: 'Шыршамды жасау',
  uiHomeNoTree: 'Шыршаң әлі жоқ',
  uiSoundOn: 'Дыбысты өшіру',
  uiSoundOff: 'Дыбысты қосу',
};
