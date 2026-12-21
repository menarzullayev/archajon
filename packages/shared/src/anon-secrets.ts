// Kim bu? (B2): a group member posts an anonymous secret; the others guess who wrote it. The copy lives here, like Moslik's (compat.ts).
import type { Lang } from './i18n/index.js';

/** a guess round lasts this long; after it the author is shown to the group */
export const ANON_ROUND_HOURS = 24;
/** a person makes at most this many guesses in an hour (all groups together) */
export const ANON_GUESSES_PER_HOUR = 30;

export interface AnonUi {
  title: string; intro: string; post: string; placeholder: string; guess: string; pickMember: string;
  guessed: string; correct: string; wrong: string; yours: string; closed: string;
  /** "{name}" is the author's first name */
  revealed: string;
  /** "{n}" is the number of guesses */
  guesses: string; blocked: string;
  /** the bot notice to someone who guessed right when the round closed: "{name}" */
  notice: string;
}

const UI: Record<Lang, AnonUi> = {
  uz: {
    title: 'Kim bu?', intro: "Guruhda kimdir noma'lum sir yozadi, sen esa kim yozganini taxmin qilasan. Muallif ko'rinmaydi; 24 soatdan keyin ismi ochiladi.",
    post: 'Sir yozish', placeholder: 'Sirni yoz (3–300 belgi)…', guess: 'Taxmin qilish', pickMember: 'Sening fikringcha, kim yozgan?',
    guessed: 'Taxmining yuborildi', correct: "🎉 To'g'ri topding!", wrong: "Yo'q, bu emas. Keyingisida omad!", yours: 'Bu sening siring', closed: 'Bu sir yopildi',
    revealed: 'Muallif: {name}', guesses: 'Taxminlar: {n}', blocked: 'Bu matn qabul qilinmadi',
    notice: "🤫 Kim bu? — sir muallifi ochildi: {name}. Sen to'g'ri topding!",
  },
  ru: {
    title: 'Кто это?', intro: 'В группе кто-то пишет анонимный секрет, а вы угадываете, кто его написал. Автор не виден; через 24 часа имя открывается.',
    post: 'Написать секрет', placeholder: 'Напиши секрет (3–300 знаков)…', guess: 'Угадать', pickMember: 'Кто, по-твоему, написал?',
    guessed: 'Твоя догадка отправлена', correct: '🎉 Угадал!', wrong: 'Нет, не он. Повезёт в следующий раз!', yours: 'Это твой секрет', closed: 'Этот секрет закрыт',
    revealed: 'Автор: {name}', guesses: 'Догадок: {n}', blocked: 'Этот текст не принят',
    notice: '🤫 Кто это? — автор секрета открыт: {name}. Ты угадал!',
  },
  kk: {
    title: 'Бұл кім?', intro: 'Топта біреу анонимді сыр жазады, ал сен кім жазғанын болжайсың. Автор көрінбейді; 24 сағаттан соң аты ашылады.',
    post: 'Сыр жазу', placeholder: 'Сырды жаз (3–300 таңба)…', guess: 'Болжау', pickMember: 'Сенің ойыңша, кім жазды?',
    guessed: 'Болжамың жіберілді', correct: '🎉 Дұрыс таптың!', wrong: 'Жоқ, бұл емес. Келесіде сәттілік!', yours: 'Бұл сенің сырың', closed: 'Бұл сыр жабылды',
    revealed: 'Автор: {name}', guesses: 'Болжамдар: {n}', blocked: 'Бұл мәтін қабылданбады',
    notice: '🤫 Бұл кім? — сыр авторы ашылды: {name}. Сен дұрыс таптың!',
  },
  tg: {
    title: 'Ин кист?', intro: 'Дар гурӯҳ касе сирри ношинос менависад, ту бояд тахмин кунӣ, ки кист. Муаллиф намоён нест; пас аз 24 соат ном ошкор мешавад.',
    post: 'Навиштани сир', placeholder: 'Сирро нависед (3–300 аломат)…', guess: 'Тахмин кардан', pickMember: 'Ба назари ту кӣ навиштааст?',
    guessed: 'Тахмини шумо фиристода шуд', correct: '🎉 Дуруст ёфтӣ!', wrong: 'Не, ин ӯ нест. Дафъаи дигар бахт!', yours: 'Ин сири туст', closed: 'Ин сир баста шуд',
    revealed: 'Муаллиф: {name}', guesses: 'Тахминҳо: {n}', blocked: 'Ин матн қабул нашуд',
    notice: '🤫 Ин кист? — муаллифи сир ошкор шуд: {name}. Ту дуруст ёфтӣ!',
  },
  tr: {
    title: 'Bu kim?', intro: 'Grupta biri anonim bir sır yazar, sen de kimin yazdığını tahmin edersin. Yazar görünmez; 24 saat sonra adı açılır.',
    post: 'Sır yaz', placeholder: 'Sırrını yaz (3–300 karakter)…', guess: 'Tahmin et', pickMember: 'Sence kim yazdı?',
    guessed: 'Tahminin gönderildi', correct: '🎉 Doğru bildin!', wrong: 'Hayır, o değil. Bir dahaki sefere!', yours: 'Bu senin sırrın', closed: 'Bu sır kapandı',
    revealed: 'Yazar: {name}', guesses: 'Tahmin: {n}', blocked: 'Bu metin kabul edilmedi',
    notice: '🤫 Bu kim? — sırrın yazarı açıldı: {name}. Doğru bildin!',
  },
  ar: {
    title: 'من هذا؟', intro: 'في المجموعة يكتب أحدهم سراً مجهول الهوية، وأنت تخمّن من كتبه. الكاتب لا يظهر؛ وبعد 24 ساعة يُكشف الاسم.',
    post: 'اكتب سراً', placeholder: 'اكتب سرّك (3–300 حرف)…', guess: 'خمّن', pickMember: 'من كتبه برأيك؟',
    guessed: 'تم إرسال تخمينك', correct: '🎉 أحسنت، عرفته!', wrong: 'لا، ليس هو. حظاً أوفر في المرة القادمة!', yours: 'هذا سرّك', closed: 'أُغلق هذا السر',
    revealed: 'الكاتب: {name}', guesses: 'التخمينات: {n}', blocked: 'لم يُقبل هذا النص',
    notice: '🤫 من هذا؟ — كُشف كاتب السر: {name}. أحسنت، عرفته!',
  },
  en: {
    title: 'Who is it?', intro: 'Someone in the group writes an anonymous secret, and you guess who wrote it. The author stays hidden; after 24 hours the name is revealed.',
    post: 'Write a secret', placeholder: 'Write your secret (3–300 characters)…', guess: 'Guess', pickMember: 'Who do you think wrote it?',
    guessed: 'Your guess was sent', correct: '🎉 You got it!', wrong: 'Nope, not them. Better luck next time!', yours: 'This is your secret', closed: 'This secret is closed',
    revealed: 'Author: {name}', guesses: 'Guesses: {n}', blocked: 'This text was not accepted',
    notice: '🤫 Who is it? — the author was revealed: {name}. You got it!',
  },
};

/** the copy for a language; an unknown language falls back to Uzbek */
export function anonUi(lang: Lang): AnonUi {
  return UI[lang] ?? UI.uz;
}

/** the author is the member whose hash matches; the round is over when `now` is past the window */
export function anonRoundOver(createdAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - createdAt.getTime() >= ANON_ROUND_HOURS * 3_600_000;
}
