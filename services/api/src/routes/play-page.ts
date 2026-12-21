import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import { treeIdParam, type AppEnv, type Deps } from '../http.ts';
import { ApiError } from '../errors.ts';

/**
 * Idea 31: the browser page for playing a tree with no sign-up. Plain HTML and one inline script (nonce CSP), no framework.
 * It asks for nothing (no name, no age, no consent), shows the result only in this page, and offers the Telegram link
 * `t.me/<bot>?start=p_<token>`; the token is the only thing it carries to Telegram. Texts are built with textContent (no innerHTML).
 * The page exists only while GUEST_TOKEN_KEY is set; otherwise it answers 404.
 */
export const GUEST_BOT = 'archajon_game';

type Strings = { intro: string; submit: string; scoreText: string; save: string; saveNote: string; again: string; tooMany: string; closed: string; notFound: string; loading: string; pick: string; error: string };
const T: Record<'uz' | 'ru' | 'en' | 'kk' | 'tg' | 'tr' | 'ar', Strings> = {
  uz: { intro: "Do'stlaring seni qanchalik biladi? {n} savolga javob ber.", submit: 'Yuborish', scoreText: 'Natija: {s}/{n}', save: 'Telegramga ulab saqlash', saveNote: "Hech narsa so'ramaymiz va saqlamaymiz. Natijang faqat shu yerda ko'rinadi; Telegramga ulansang, archaga osiladi.", again: "Qaytadan o'ynash", tooMany: "Juda ko'p urinish. Keyinroq urinib ko'r.", closed: 'Bu archa hozir yopiq.', notFound: 'Archa topilmadi.', loading: 'Yuklanmoqda…', pick: 'Hamma savollarga javob ber.', error: 'Xatolik yuz berdi.' },
  ru: { intro: 'Насколько тебя знают друзья? Ответь на {n} вопросов.', submit: 'Отправить', scoreText: 'Результат: {s}/{n}', save: 'Сохранить в Telegram', saveNote: 'Ничего не спрашиваем и не сохраняем. Результат виден только здесь; подключишь Telegram, и он повиснет на ёлке.', again: 'Сыграть ещё раз', tooMany: 'Слишком много попыток. Попробуй позже.', closed: 'Эта ёлка сейчас закрыта.', notFound: 'Ёлка не найдена.', loading: 'Загрузка…', pick: 'Ответь на все вопросы.', error: 'Что-то пошло не так.' },
  en: { intro: 'How well do your friends know you? Answer {n} questions.', submit: 'Send', scoreText: 'Score: {s}/{n}', save: 'Save in Telegram', saveNote: 'We ask for nothing and store nothing. Your result shows only here; connect Telegram and it is hung on the tree.', again: 'Play again', tooMany: 'Too many tries. Try later.', closed: 'This tree is closed.', notFound: 'Tree not found.', loading: 'Loading…', pick: 'Answer every question.', error: 'Something went wrong.' },
  kk: { intro: 'Достарың сені қаншалықты біледі? {n} сұраққа жауап бер.', submit: 'Жіберу', scoreText: 'Нәтиже: {s}/{n}', save: 'Telegram-ға байлап сақтау', saveNote: 'Ештеңе сұрамаймыз, ештеңе сақтамаймыз. Нәтижең тек осы жерде көрінеді; Telegram-ға қосылсаң, шыршаға ілінеді.', again: 'Қайта ойнау', tooMany: 'Тым көп әрекет. Кейінірек көр.', closed: 'Бұл шырша жабық.', notFound: 'Шырша табылмады.', loading: 'Жүктелуде…', pick: 'Барлық сұраққа жауап бер.', error: 'Қате шықты.' },
  tg: { intro: 'Дӯстонат туро чӣ қадар медонанд? Ба {n} савол ҷавоб деҳ.', submit: 'Фиристодан', scoreText: 'Натиҷа: {s}/{n}', save: 'Бо Telegram нигоҳ доштан', saveNote: 'Мо чизе напурсем ва нигоҳ намедорем. Натиҷаи ту танҳо дар ин ҷо менамояд; ба Telegram пайваст шавӣ, ба арча овезон мешавад.', again: 'Бозии дигар', tooMany: 'Кӯшиши зиёд. Баъдтар кӯшиш кун.', closed: 'Ин арча ҳоло баста аст.', notFound: 'Арча ёфт нашуд.', loading: 'Бор мешавад…', pick: 'Ба ҳамаи саволҳо ҷавоб деҳ.', error: 'Хатогӣ рух дод.' },
  tr: { intro: 'Arkadaşların seni ne kadar iyi tanıyor? {n} soruya cevap ver.', submit: 'Gönder', scoreText: 'Skor: {s}/{n}', save: "Telegram'da kaydet", saveNote: "Hiçbir şey sormuyor ve hiçbir şey saklamıyoruz. Sonucun yalnızca burada görünür; Telegram'a bağlanırsan ağaca asılır.", again: 'Tekrar oyna', tooMany: 'Çok fazla deneme. Daha sonra dene.', closed: 'Bu ağaç şu an kapalı.', notFound: 'Ağaç bulunamadı.', loading: 'Yükleniyor…', pick: 'Tüm sorulara cevap ver.', error: 'Bir hata oluştu.' },
  ar: { intro: 'كم يعرفك أصدقاؤك؟ أجب عن {n} أسئلة.', submit: 'إرسال', scoreText: 'النتيجة: {s}/{n}', save: 'احفظ في تلغرام', saveNote: 'لا نطلب شيئا ولا نحفظ شيئا. تظهر نتيجتك هنا فقط، وعند ربط تلغرام تُعلّق على الشجرة.', again: 'العب مرة أخرى', tooMany: 'محاولات كثيرة. حاول لاحقا.', closed: 'هذه الشجرة مغلقة الآن.', notFound: 'الشجرة غير موجودة.', loading: 'جار التحميل…', pick: 'أجب عن كل الأسئلة.', error: 'حدث خطأ.' },
};

const SCRIPT = `
const T = ${JSON.stringify(T)};
const BOT = ${JSON.stringify(GUEST_BOT)};
const LANGS = Object.keys(T);
const id = location.pathname.split('/')[2] || '';
const pick = (navigator.language || 'uz').slice(0, 2).toLowerCase();
let lang = LANGS.includes(pick) ? pick : 'uz';
let userPicked = false;   // the tree's language opens the page; a language the guest picks wins
const app = document.getElementById('app');
const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === 'text') n.textContent = v; else n.setAttribute(k, v); } for (const k of kids) n.append(k); return n; };
const say = (k, s, n) => T[lang][k].replace('{s}', String(s ?? '')).replace('{n}', String(n ?? ''));   // n: the tree's question count (10, or 8 in quick mode)
function setDir() { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }
function langSelect() {
  const s = el('select', { 'aria-label': 'Language' });
  for (const l of LANGS) { const o = el('option', { value: l, text: l.toUpperCase() }); if (l === lang) o.selected = true; s.append(o); }
  s.addEventListener('change', () => { lang = s.value; userPicked = true; setDir(); render(); });
  return s;
}
// the Archajon mark: a small tree of baubles, drawn with DOM nodes and no external image
function mark() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 56'); svg.setAttribute('width', '48'); svg.setAttribute('height', '42'); svg.setAttribute('aria-hidden', 'true');
  const tri = document.createElementNS(NS, 'polygon'); tri.setAttribute('points', '32,4 56,40 8,40'); tri.setAttribute('fill', '#1b5e3b'); svg.append(tri);
  const trunk = document.createElementNS(NS, 'rect'); trunk.setAttribute('x', '28'); trunk.setAttribute('y', '40'); trunk.setAttribute('width', '8'); trunk.setAttribute('height', '10'); trunk.setAttribute('fill', '#5d4037'); svg.append(trunk);
  for (const [x, y, c] of [[32, 14, '#fdd835'], [22, 28, '#ffffff'], [42, 28, '#fdd835'], [16, 38, '#ffffff'], [48, 38, '#ffffff']]) {
    const b = document.createElementNS(NS, 'circle'); b.setAttribute('cx', String(x)); b.setAttribute('cy', String(y)); b.setAttribute('r', '3'); b.setAttribute('fill', c); svg.append(b);
  }
  return svg;
}
function shell(...kids) { app.replaceChildren(el('div', { class: 'top' }, el('div', { class: 'brand' }, mark(), el('strong', { text: 'Archajon' })), langSelect()), ...kids); }
function fail(key) { shell(el('p', { role: 'alert', text: say(key) })); }
async function load() {
  shell(el('p', { text: say('loading') }));
  const r = await fetch('/v1/guest/trees/' + encodeURIComponent(id), { headers: { accept: 'application/json' } });
  if (r.status === 404) return fail('notFound');
  if (r.status === 403) return fail('closed');
  if (r.status === 429) return fail('tooMany');
  if (!r.ok) return fail('error');
  return r.json();
}
async function play(tree) {
  const form = el('form', { 'aria-label': tree.title });
  form.append(el('h1', { text: tree.title }), el('p', { text: say('intro', '', tree.questions.length) }));
  tree.questions.forEach((q, i) => {
    const fs = el('fieldset');
    fs.append(el('legend', { text: (i + 1) + '. ' + q.body }));
    q.options.forEach((opt, j) => {
      const id2 = 'q' + i + '_' + j;
      fs.append(el('label', { for: id2 }, el('input', { type: 'radio', name: 'q' + i, value: String(j), id: id2 }), document.createTextNode(' ' + (q.emojis && q.emojis[j] ? q.emojis[j] + ' ' : '') + opt)));
    });
    form.append(fs);
  });
  form.append(el('button', { type: 'submit', text: say('submit') }), el('p', { role: 'status', class: 'err' }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.querySelector('.err');
    const answers = [];
    for (let i = 0; i < tree.questions.length; i++) {
      const c = form.querySelector('input[name="q' + i + '"]:checked');
      if (!c) { status.textContent = say('pick'); return; }
      answers.push(Number(c.value));
    }
    const r = await fetch('/v1/guest/trees/' + encodeURIComponent(id) + '/score', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ answers }) });
    if (r.status === 429) return (status.textContent = say('tooMany'));
    if (r.status === 403) return fail('closed');
    if (!r.ok) return (status.textContent = say('error'));
    const res = await r.json();
    result(res, answers.length);
  });
  shell(form);
}
function result(res, total) {
  const again = el('button', { type: 'button', text: say('again') });
  again.addEventListener('click', () => location.reload());
  const tg = 'https://t.me/' + BOT + '?start=p_' + res.token;
  shell(
    el('h1', { text: say('scoreText', res.score, total) }),
    el('p', { text: T[lang].saveNote }),
    el('a', { href: tg, rel: 'noopener', class: 'btn', text: say('save') }),
    again,
  );
}
function render() {
  setDir();
  load().then((tree) => {
    if (!tree) return;
    if (!userPicked && LANGS.includes(tree.lang)) { lang = tree.lang; setDir(); }
    play(tree);
  }).catch(() => fail('error'));
}
setDir(); render();
`;

const STYLE = `
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:linear-gradient(#0b2a4a,#1b5e3b 70%);color:#1c1f1a;min-height:100vh}
main{max-width:640px;margin:16px auto;padding:16px;background:#f6f7f4;border-radius:16px;box-sizing:border-box}
.brand{display:flex;align-items:center;gap:8px}
.brand strong{font-size:1.1rem;color:#1b5e3b}
h1{font-size:1.4rem}
fieldset{border:1px solid #cfd6c9;border-radius:12px;margin:12px 0;padding:8px 12px;background:#fff}
legend{font-weight:600;padding:0 4px}
label{display:block;padding:6px 4px;min-height:44px;display:flex;align-items:center}
input[type=radio]{width:20px;height:20px;margin-inline-end:8px}
button,.btn{display:inline-block;min-height:44px;padding:10px 18px;border-radius:12px;border:0;background:#2e7d32;color:#fff;font:inherit;text-decoration:none;cursor:pointer}
button:focus-visible,.btn:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #f9a825;outline-offset:2px}
.top{display:flex;justify-content:flex-end;margin-bottom:8px}
select{min-height:44px;font:inherit;padding:4px 8px}
.err{color:#b71c1c;min-height:1.5em}
`;

export function registerPlayPage(app: Hono<AppEnv>, { config }: Deps): void {
  // app.use, not app.get: a page is not an API operation (like the static apps), so it stays out of the OpenAPI document
  app.use('/play/:id', async (c) => {
    if (c.req.method !== 'GET') throw new ApiError(404, 'NOT_FOUND');
    const id = treeIdParam(c);
    if (!config.GUEST_TOKEN_KEY) throw new ApiError(404, 'NOT_FOUND');
    const nonce = randomBytes(16).toString('base64');
    c.header('content-security-policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex');
    return c.html(`<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Archajon</title><style nonce="${nonce}">${STYLE}</style></head>
<body><main id="app" data-tree="${id}"></main><script nonce="${nonce}">${SCRIPT}</script></body></html>`);
  });
}
