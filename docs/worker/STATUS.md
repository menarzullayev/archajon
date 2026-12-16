# Holat: worker servisi (services/worker, claude/worker-coverage-099e1f, 2026-12-15)

**Xulosa: worker 100% o'lchovga yetdi (`pnpm worker:coverage --strict`: 175/175 qo'llaniladigan katak dalilli; shu matritsa `main` daraxtida 58/175 = 33,1%), 104/104 mutatsiya ushlandi. ARCHA.28 qarorlari (1-4) amalga oshirildi; API yo'li (HTTP route) hali yo'q (pastda, kod).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm worker:coverage --strict` | `WORKER COVERAGE COMPLETE`, 175/175 qo'llaniladigan katak dalilli (boshqa darvozalar ham: ledger 196/196, api 219/219, bot 150/150, shared 217/217) |
| `node packages/db/scripts/mutate-worker.mjs` | 104/104 mutatsiya ushlandi (birinchi yurishda 12 tasi omon qolgan edi: zaif testlar to'ldirildi; bittasi cheksiz tsikl qilib yurishni osib qo'ydi, u olib tashlandi, skriptga 240 s vaqt chegarasi qo'shildi) |
| `pnpm check` | yashil: shared 75, content 85, db 39, bot 190, ledger 127 (+1 ataylab o'tkazilgan), worker 247 (o'tkazilgani yo'q), api 195 (+1 ataylab o'tkazilgan); typecheck yashil |
| `bash packages/db/scripts/run-sql-tests.sh` (hsm, vaqtinchalik baza) | o'tdi (`V8 MARATHON ... PASS`, `V8 JOBS ENQUEUE PASS`, hamma `CONCURRENT ... PASS`, `UPGRADE ... PASS`), vaqtinchalik bazalar o'chirildi |
| Haqiqiy provayder/Telegram/ClamAV | **TEKSHIRILMADI** (kalit/token/xizmat yo'q; soxta `fetch`/TCP bilan) |

## Topilgan xatolar (tuzatildi)
1. **Bildirishnoma payload'i ikki marta JSON-kodlangan** (`outbox-consumer.ts`): `JSON.stringify(...)` satri `$3::jsonb` ga berilganda postgres.js uni yana kodlab, `core.notifications.payload` ni obyekt o'rniga `["{\"treeId\":...}", {"lang":"uz"}]` massiviga aylantirgan edi (guess/job/payment/refund xabarlari). Soxta port bilan yozilgan eski testlar buni ko'rmagan; `real-roles.test.ts` haqiqiy bazada ushlaydi. Tuzatish: `$3::text::jsonb`. Xuddi shu naqsh `rates.ts` (`ledger.set_rates`) va `reconcile-telegram.ts` (`record_reconciliation`) da ham bor edi va shu bilan tuzatildi (ularning yiqilishi alohida qayta ko'rsatilmadi).
2. **Hech kim marafon qatorini yaratmas edi**: `core.marathons` ga faqat testlar yozgan; shuning uchun marafon hech qachon yopilmasdi. Endi `core.close_marathons()` o'zi yaratadi va yopadi.
3. Jadval xatosi egaga hech qachon aytilmas edi (faqat `reconciliation`/`fraud` o'z alertini yuborardi): endi har bir jadval va har bir yiqilgan job (ARCHA.28 #3).

## Imkoniyatlar x qatlamlar (`docs/worker/coverage.json`)
Qatlamlar: handler, kirish tekshiruvi (input), rol/ruxsat (har bir jadval o'z sxemasi roli bilan), idempotentlik, qayta urinish/oxirgi yiqilish (retry), poyga/yuk (race), mutatsiya, operatsiya/alert (ops), hujjat. `$` = pul, xavfsizlik yoki maxfiylik qatori: mutatsiya isboti majburiy.

| Id | Imkoniyat | Pul/xavfsizlik |
|---|---|---|
| W01 | Job navbati: `jobs.claim`, lock muddati, worker qulashi | $ |
| W02 | `jobs.enqueue`: API job yaratadigan eshik (spend kaliti, tekshiruv) (**yangi**, migratsiya 0022) | $ |
| W03 | Job ishlovchisi: poem, ai_image, ai_video, greeting_video; natija, narx, selfi tozalash | |
| W04 | Job parametrlari va yo'l cheklovi (zod, `resolveInside`) | $ |
| W05 | Qayta urinish, backoff, oxirgi yiqilish; eskirgan worker yangisini bosib yozolmaydi | $ |
| W06 | Kirish skani: selfi tekshiruvi, bloklangan hash, `inputs.scan_pending`, clamd mijozi | $ |
| W07 | Yiqilgan AI jobda **avtomatik ball qaytarish** va `job_failed_refunded` xabari (**yangi**) | $ |
| W08 | Outbox reaksiyalari: akkaunt o'chirish kaskadi, taxmin/job/to'lov/sovg'a xabarlari | $ |
| W09 | **Umumiy egaga alert**: har bir jadval va yiqilgan job, 6 soatda bir, faqat nom (**yangi**) | $ |
| W10 | Jadval motori: `claim_schedule`/`finish_schedule`, cron va vaqt zonalari, lease | |
| W11 | Texnik SQL jadvallar: tozalash, partitsiyalar, rollup, obuna, o'chirish, reyting | |
| W12 | Saqlash muddatlari (`app_config`); noto'g'ri qiymat ma'lumotni o'chirib yubormaydi | $ |
| W13 | Ma'lumot eksporti (4 sxema, shifrdan ochilgan yordam xabarlari) va muddati | $ |
| W14 | Maktub media skani (Telegramdan yuklash, haqiqiy tur, antivirus) | $ |
| W15 | Fayl tozalash (`jobs.files_to_delete`) va janitor | |
| W16 | Valyuta kursi yangilash | |
| W17 | Mukofot to'lovi ledger orqali, imzolangan HMAC mijoz | $ |
| W18 | **Kunlik marafon yopuvchi** `core.close_marathons` (**yangi**, migratsiya 0023) | $ |
| W19 | Kunlik Telegram Stars va ledger solishtiruvi | $ |
| W20 | Ledger reconciliation va fraud scan alertlari | $ |
| W21 | Hayot sikli va sozlama: env tekshiruvi, `/health`, yumshoq to'xtatish | |
| W22 | Provayder mijozlari (OpenAI, Gemini) va Remotion render | |
| W23 | **O'chirilgan odamning AI ishlari** (FLOWS-3, migratsiya 0030): `jobs.erase_user_jobs` navbatdagi/ishlayotgan ishni to'xtatadi (`failed`, `error='erased'`, hodisasiz, qaytarishsiz), `params` va `result` ni bo'shatadi; `core.declare_age(under13)` buni o'sha tranzaksiyada chaqiradi va odamni `jobs.erased_users` ga yozadi, `jobs.claim` bunday odam ishini hech qachon olmaydi; oddiy o'chirishda `erase_user_files` ham chaqiradi (doimiy belgisiz) | $ |
| W24 | **Yutuqlar nom bo'yicha** (FLOWS-1, egasi: variant A, migratsiya 0031): `tree.created.v1` -> `first_tree`; `guess.submitted.v1` -> `first_guess` (taxmin qilganga, 0 ball), `five_friends` (5 turli taxminchi), `silver_tree` / `gold_tree` (archa darajasi). `core.grant_achievements` idempotent, `streak_7`/`midnight_open` ni rad etadi; ball `ledger.pay_rewards` (W17) orqali, ta'riflar `docs/api/STATUS.md` 3-band | $ |
| W25 | **Marketing manbasi xaridlari** (migratsiya 0032): `payment.paid.v1` / `payment.refunded.v1` -> `core.source_purchases` (faqat manbasi bor odam uchun; qaytarish belgilanadi) | $ |

## ARCHA.28 qarorlari: qanday amalga oshirildi
1. **Job yaratish yo'li** (migratsiya `0022_jobs_enqueue.sql`). `jobs.enqueue(user, kind, params, idempotency_key, spend_key, id)` (`security definer`): faqat `archajon_core` (API roli) chaqira oladi, `jobs.jobs` ga jadval huquqi yo'q; kalit takrorlansa o'sha job qaytadi (`created=false`), boshqa foydalanuvchi/tur bilan takrorlansa `AJ020`; har bir tur uchun parametrlar eshikda tekshiriladi (zod `params.ts` bilan bir xil natija, test jadvali ikkalasiga beriladi); `spend_key` jobda saqlanadi (qaytarish uchun). **API HTTP route'i `services/api` ga tegishli, shuning uchun yozilmadi: spetsifikatsiya pastda.**
2. **Avtomatik qaytarish**: `job.finished.v1` `ok=false` bo'lganda outbox iste'molchisi `jobs.jobs.spend_key` ni o'qiydi, ledgerga imzolangan `POST /v1/spend/refund` (`{userId, idempotencyKey: spend_key}`) yuboradi (ledger o'zi `refunded_at` bilan bir marta qaytaradi), foydalanuvchiga `job_failed_refunded` bildirishnomasi (`payload: {jobId, points}`, kalit `job:<id>`, tranzaksion) qo'shadi. `spend_key` yo'q (to'lanmagan) job: oddiy `job_done {ok:false}`. Ledger "yo'q" (404) desa: qayta urinmaydi, oddiy xabar + egaga alert. Ledger ishlamasa: xato tashlanadi, hodisa qayta uriniladi (5 marta, keyin dead-letter). **Bot matnlari (uz/ru/en) botning ishi: `job_failed_refunded` turi `payload {jobId, points}` bilan keladi.**
3. **Umumiy alert** (`alerts.ts`, `scheduler.ts`, `outbox-consumer.ts`): har bir jadval xatosi va har bir yiqilgan job egaga bot orqali; matn faqat jadval/job turi nomi va natija (xato matni, prompt, foydalanuvchi id yo'q), kalit bo'yicha 6 soatda bir marta. `OWNER_CHAT_ID`/`BOT_TOKEN` yo'q bo'lsa jim qolmaydi: jadval uchun `last_error` ga "alert yetkazilmadi" qo'shiladi, job uchun hodisa yiqiladi (qayta uriniladi). Telegram tokeni hech qachon xato matniga tushmaydi.
4. **Marafon** (migratsiya `0023_marathon_close.sql`, jadval `core.close_marathons`, har 10 daqiqada). Ball = foydalanuvchining **o'z mahalliy kunida** (`core.users.timezone`) shaxsiy daraxtiga kelgan, **boshqa** foydalanuvchilarning, o'chirilmagan taxminlari soni (bir taxminchi bir daraxtga bitta). Tartib: ball kamayish, keyin daraxt yoshi (eskisi oldin), keyin daraxt id. Top 100 mukofot oladi: 1-o'rin 50, 2-3: 30, 4-10: 15, 11-100: 5 (kunlik 50 limit ichida). Kun tugagan (`day+1` mahalliy yarim tun o'tgan) `open` marafonlar yopiladi; qator yo'q bo'lsa oxirgi 3 kun uchun (kimdir ball olgan bo'lsa) yaratiladi (ish to'xtab qolsa yetib oladi). Qatorlar `for update skip locked` bilan, ikkinchi yurish hech narsani o'zgartirmaydi. Mukofotni mavjud `payRewards` to'laydi va `paid` qiladi.

## API route spetsifikatsiyasi (ochiq ish, `services/api`; PR #9 birlashgandan keyin)
`POST /v1/jobs` `{kind, params}` (Telegram initData bilan autentifikatsiya):
1. `kind` va `params` ni zod bilan tekshirish (`ParamSchemas`: `services/worker/src/params.ts`; API uchun `packages/shared` ga ko'chirish kerak bo'ladi, hozir faqat nusxa-moslik testi bor).
2. Job id ni **API yaratadi** (`crypto.randomUUID()`), spend kaliti `job:<id>`.
3. Narx ledgerdan: `POST /v1/spend {userId, itemId, idempotencyKey: "job:<id>"}` (`itemId`: `ai_image`, `ai_video`, `video_greeting` (birinchisi bepul); `poem` uchun ledgerda narx yo'q, spend chaqirilmaydi va `spend_key = null`). `409 ALREADY_OWNED`, `404`, balans yetmasa `409/422` foydalanuvchiga qaytariladi, job yaratilmaydi.
4. `select * from jobs.enqueue($user, $kind, $params, 'job:<id>', $spendKeyOrNull, $id)` (API roli `archajon_core` bilan, jadvalga tegmasdan).
5. Enqueue yiqilsa: API darhol `POST /v1/spend/refund {userId, idempotencyKey: "job:<id>"}` chaqiradi (job yaratilmagan, worker bilmaydi).
6. Javob `{jobId, created}`; takror so'rov (xuddi shu id/kalit) bir xil `jobId` qaytaradi, ikkinchi marta pul olinmaydi (spend va enqueue ikkalasi kalit bo'yicha idempotent).
7. Yangi xato kodlari (`AJ_BAD_JOB`, `AJ_JOB_KEY_REUSED`, ya'ni `AJ020`, va marafon `AJ021`) API javobida chiqsa, `packages/shared/src/errors.ts` ga ham qo'shiladi (hozir hech bir servis ularni qaytarmaydi, shuning uchun ro'yxatga kerak emas).
8. Foydalanuvchi uchun tezlik cheklovi (kuniga/soatiga) va selfi yuklash yo'li alohida.

## Ochiq ishlar
**Kod**
- API route (yuqorida) va `ParamSchemas` ni `packages/shared` ga ko'chirish.
- Alert throttle'i **jarayon xotirasida** (6 soat): worker qayta ishga tushsa yoki ikkita worker jarayoni bo'lsa takror xabar mumkin. Kerak bo'lsa bazaga ko'chirish (kichik jadval).
- Marafon uchun `fraud_flags` uslubidagi belgi **yo'q**: `core` da bunday mexanizm mavjud emas (`ledger.fraud_flags` ledger sxemasida, worker `core` dan ledger'ga yozmaydi). Shubhali holat (masalan, yangi ochilgan akkauntlardan to'plangan taxminlar) hozir faqat hujjatlashtirilgan; bir taxminchi bir daraxtga bittadan ortiq yubora olmaydi (unikal indeks), bu eng oddiy suiiste'molni yopadi.
- Marafon natijasi haqida foydalanuvchiga bildirishnoma yo'q (mukofot to'langanda ledger balansi o'zgaradi xolos).
- `core.close_marathons` har yurishda `distinct timezone` ni foydalanuvchilar jadvalidan oladi: millionlab qatorda hajm testi (`run-volume-test.sh`) hali marafon uchun yozilmagan.
- `job_failed_refunded` matnlari botda (uz/ru/en), `job_done` ok:false matni bilan birga.
**Egasi qarori**
- Juda kichik kogortada (masalan, bitta timezone'da bitta faol foydalanuvchi) 1-o'rin 50 ball oladi: minimal kogorta hajmi kerakmi?
- Bitta foydalanuvchi bir UTC kunda ikkita marafon mukofotini (to'xtab qolgandan keyin yetib olishda) olsa, ikkinchisi 50/kun limitiga uriladi va keyingi kunga qoladi (yo'qolmaydi). Shu xulq qabul qilinadimi?
- `poem` ledgerda narxsiz: bepul qoladimi yoki narx qo'shiladimi?
**Tashqi**
- ClamAV (hsm'da bloklangan): kirish skani hozir tur/hajm/belgi/hash tekshiruvi bilan, `CLAMD_HOST` berilgach avtomatik.
- Haqiqiy OpenAI/Gemini kalitlari: provayder mijozlari faqat soxta `fetch` bilan tekshirilgan; narxlar `costs.ts` da taxminiy.
- Chrome hsm'da yo'q (`CHROME_EXECUTABLE`): production'da greeting_video ishlamaydi; testda Remotion o'zi chrome-headless-shell yuklaydi (bu yurishda render testi o'tdi).
- Haqiqiy Telegram bilan reconciliation smoke (egasi tokeni bilan) hali yurmagan.

## W26: tilaklar ochilish push'i (W2, branch `feat/w2-wish-opening-push`, migratsiya 0033)
**Qaror:** ARCHA.41 (push quriladi va jonli sinaladi), ARCHA.42 (tinch soat 22:00-08:00 va kuniga 3 limitidan o'tadi, OVOZSIZ, `/stop` qilganga yuborilmaydi), ARCHA.45 (`opens_at` = qabul qiluvchining mahalliy yangi yil yarim tuni, zona noma'lum bo'lsa Asia/Tashkent; bu 0011 da bor edi, o'zgarmadi; vaqt zonasini Mini App saqlashi W3).

**Qanday ishlaydi.** Jadval `core.notify_opened_letters` (har daqiqa, `* * * * *`) `opens_at <= now()` va `open_notified_at is null` bo'lgan tilaklarni `for update skip locked` bilan oladi (bir paytda ikki ishchi bir qatorni olmaydi), egasi bo'yicha guruhlaydi va har egasiga BITTA `letters_opened` bildirishnomasini `core.notifications` ga yozadi (`payload`: `count`, `year`, `lang`). Kalit `letters_opened:<egasining mahalliy ochilish yili>` + `unique (user_id, dedupe_key)`: qayta ishga tushirish, ikkinchi ishchi yoki yiqilishdan keyingi qayta urinish ikkinchi push yaratmaydi (bir foydalanuvchi + yil). `transactional = true` yozuvi tinch soat/limit triggerini chetlab o'tadi, shuning uchun `/stop` (`user_settings.notify_all`) shu yerda tekshiriladi va bot yuborish paytida yana tekshiradi. Ban qilingan, o'chirilgan hisoblarga push yo'q. `send_after = now() + 0..30 s` (tasodifiy jitter).
**Holat bazada.** `core.letters.open_notified_at`: ishchi yoki bot to'xtab qolsa, keyingi daqiqada o'sha joydan davom etadi. **Grace oynasi 48 soat:** undan eski ochilgan tilak push'siz "ko'rilgan" deb belgilanadi (uzoq uzilishdan keyin eskirgan xabar yuborilmaydi). Erta ochilgan (to'langan `letter_unlocks`) tilaklar sanalmaydi. Migratsiya vaqtida allaqachon ochiq tilaklar belgilab qo'yiladi (ularga push yo'q).
**Yuborish (bot, B29).** Mavjud navbat (`core.notification_claim`: `FOR UPDATE SKIP LOCKED`, 10 daqiqadan eski `sending` qayta olinadi, 5 urinishdan keyin `failed`). Telegram 403 (bot bloklangan / chat o'chgan) = `blocked`, qayta urinilmaydi. Ovozsiz (`disable_notification`), ~25 xabar/soniya (40 ms + 0-10 ms jitter), tugma "Tilaklarni ochish" -> `/app/?startapp=letters` (Mini App Home shu parametrni `/letters` ga aylantiradi, har ishga tushishda bir marta).
**Bajarilmagan / farq:** (1) xabar matnida `tg-time` (mahalliy vaqt) entity yo'q: push aynan ochilish payti yuboriladi, ko'rsatiladigan vaqt yo'q va Bot API'ning bu entity'si grammY tiplarida mavjud emas; (2) "qayta yuborishdan oldin o'qib tekshirish": Telegram yuborilgan xabarni o'qib tekshirishga imkon bermaydi; o'rniga har yuborishdan oldin `/stop` qayta tekshiriladi, qatorning holati `sending` bo'lishi `notification_finish` da tekshiriladi, va yiqilish natijasida qayta olingan (10 daqiqadan eski `sending`) qator bir marta qayta yuboriladi (kamdan-kam ikki marta yetishi mumkin).

### Jonli sinov (sinov rejimi, prod kodi o'zgarmaydi)
Faqat sinov hisobining o'z tilagiga tegiladi (hsm bazasiga qo'lda, egasining ruxsati bilan):
```sql
-- 1) sinov tilagini yaqin vaqtga qo'yish (trigger aniq qiymatni hurmat qiladi) va "xabar berildi" belgisini olib tashlash
update core.letters set opens_at = now() + interval '2 minutes', open_notified_at = null where id = <LETTER_ID>;
-- 2) push ~2 daqiqada (+0..30 s jitter) keladi. Qayta sinash uchun shu hisobning eski yozuvini o'chirish:
delete from core.notifications where user_id = <OWNER_ID> and kind = 'letters_opened' and dedupe_key = 'letters_opened:2026';
-- 3) kutmasdan qo'lda ishga tushirish (worker jadvali bilan bir xil funksiya):
select * from core.notify_opened_letters();
-- 4) sinovdan keyin tilakni asl holatiga qaytarish
update core.letters set opens_at = timestamptz '2027-01-01 00:00:00+05', open_notified_at = null where id = <LETTER_ID>;
```
Sinov kaliti `letters_opened:2026` (mahalliy ochilish yili), haqiqiysi `letters_opened:2027`: sinov haqiqiy push'ni to'smaydi. Asl `opens_at` qiymatini egasining vaqt zonasi bilan tiklash: `select core.next_new_year(<timezone>, now())`.

## W27: kunlik sovg'a/vazifa to'lovini tugatish (W7, ARCHA.51c, migratsiya 0037)
`core.pending_rewards()` endi bajarilmagan `core.daily_claims` ni ham qaytaradi (`kind` = `daily_gift` / `daily_task`); `ledger.pay_rewards` ularni shu sabab va API'dagi kalit bilan yozadi, `core.mark_reward_paid` belgilaydi.

## W28: ikkinchi kunlik marafon "eng ko'p taklif" (ARCHA.62 B6, migratsiya 0039)
`core.marathons.kind` (`guesses` | `invites`), `core.marathon_invite_scores(day, tz)`: taklif qilgan odamning mahalliy kuni bo'yicha, havola orqali kelgan do'st o'z archasini yaratgan yoki taklif qilganning archasiga birinchi marta taxmin qilgan payt (B5 bilan bir lahza), har do'st bir marta. `core.close_marathons()` ikkala turni yopadi (bir xil jadval, imzo o'zgarmagan), sovrin pog'onasi bir xil (`core.marathon_reward`); firibgarlik belgisi (`flag_marathon`) faqat `guesses` uchun. Sovrin `core.pending_rewards()` da `marathon_invites` turi bilan chiqadi va ledgerga `marathon_invites` sababi bilan yoziladi.
Dalil: `services/worker/test/marathon-invites.test.ts` (5 test), mutatsiya `W28-*` (7 ta). Cheklov: ledgerning kunlik taklif limiti (50) chetga chiqsa ball berilmaydi, lekin marafon hisobiga taklif baribir tushadi.

## W28: tabrik kartasi joblari (ARCHA.61)
`card_image` (1024x1536 PNG, Remotion `Card` kompozitsiyasi), `card_video` (720x1080, 6 s, qor + yulduz + musiqa, `CardVideo`) va `card_wish` (bitta qisqa AI tilak, 300 belgigacha). Dizayn rasmlari, shriftlar (Noto lotin/kirill/arab + brend) va `card-jingle.wav` `apps/video/public/` da; musiqa `apps/video/scripts/make_music.py` bilan qayta yaratiladi. Render ~1 s (rasm), ~8 s (video) toza ishga tushgan brauzerda.
Tekshirilgan: `services/worker/test/card.test.ts` (haqiqiy render bilan), mutatsiyalar `W28-*`. Shriftlar va rasmlar litsenziyasi: egasi tekshiradi.
## W29: Stars bilan to'langan maktub ochilishi (ARCHA.63 M9, migratsiya 0042)
`outboxHandler`: ledger `letter.unlock_paid.v1 {ownerId, letterId|null, chargeId, stars}` -> `core.unlock_letters_paid(owner, letter, 'stars:<charge>')`: egasining yopiq maktubini (yoki, `letterId` null bo'lsa, archasidagi hamma yopiq maktubni) `core.letter_unlocks` ga yozadi; o'ziga yozilgan maktubga hech qachon tegmaydi; `on conflict do nothing` (takroriy yetkazish zararsiz). Dalil: `maintenance.test.ts`, `real-roles.test.ts` (haqiqiy core), mutatsiya `W29-unlock-ref`.


## W30: karta kollaji va imzo (ARCHA.64)
`card_fonts` (PNG 1024x1536: 3 yozuv uslubi ism bilan tanlangan dizaynda), `signature` parametri, 4 yangi dizayn (`diamond`, `neon`, `aurora`, `suzani`), burchak belgisi dizayn rangida (arqa daraxt SVG: server brauzerida emoji shrifti bo'lmasligi mumkin). Shriftlar: `apps/video/scripts/check-font-coverage.py` 7 til harflarini 3 uslub uchun tekshiradi.
Tekshirilgan: `services/worker/test/card.test.ts` (haqiqiy render: kollaj ham), mutatsiyalar `W30-*`.

## W31: animatsiya namunasi (ARCHA.64 K3)
`card_preview`: Remotion `CardPreview` (360x540, 105 kadr, crf 40, ovozsiz, 3 qatorli burchak suv belgisi tilga mos so'z bilan), vaqtincha fayl `.mp4` bilan tugaydi (ARCHA.61 topilmasi), `card_` push'i yo'q. Tekshirilgan: `services/worker/test/card.test.ts` (haqiqiy render: hajmi < 400 KB), mutatsiyalar `W31-*`.

## W32: AI portret joblari (ARCHA.64 K7)
`card_portrait`: `ai_image` bilan bir xil handler/provayder (selfi `MEDIA_DIR/inputs`, skaner `scanJobInput`, 23 soatda `job_inputs` orqali o'chadi); `card_` prefiksi tufayli "buyurtma tayyor" push'i yo'q. Ishlatilmagan selfilar (`sf-*`) `jobs.sweep_expired_files` ichida 48 soatdan keyin o'chiriladi. Tekshirilgan: `services/worker/test/card.test.ts`, mutatsiyalar `W32-*`.
