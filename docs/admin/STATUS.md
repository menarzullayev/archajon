# Holat: admin vositalari (ARCHA.30, A1 admin API + A2 egasi bot buyruqlari)

**Xulosa: A1 (admin API) va A2 (egasi bot buyruqlari) qurildi va o'lchandi. 57 ta amal, 5 rol, 3 xavf darajasi; rol x amal matritsasi qo'lda yozilgan va koddagi jadval bilan solishtiriladi. Natijalar (buyruq va son) pastdagi "Nima tekshirildi" jadvalida. Veb-panel (A3/A4), Telegram OIDC kirishi va TOTP bu ishga kirmaydi (TOTP egasi qarori bilan o'chirilgan).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm check` | PASSED: shared 82, content 85, db 39, bot 256, ledger 136 (+1 ataylab o'tkazilgan), worker 152, api 345 (+1 o'tkazilgan: kechikish testi); typecheck yashil |
| `pnpm ledger:coverage --strict` / `api:` / `bot:` / `shared:` / `admin:` | PASSED: 202/202, 229/229, 204/204, 223/223, 160/160 katak dalilli |
| `node packages/db/scripts/mutate-shared.mjs` | PASSED: 72/72 ushlandi |
| `node packages/db/scripts/mutate-bot.mjs` | 89/90, omon qolgani `B05-support-aad` (qidiruv matni yangi kodda 2 marta uchradi, matn aniqlashtirildi), `--only B05-support-aad` 1/1 ushlandi; hisobot shu natija bilan to'ldirildi (to'liq qayta yurgizilmadi) |
| `pnpm admin:mutate` | 60/61, omon qolgani `AD05-ban-self-allowed` (o'zini bloklash tekshiruvi ortiqcha: amal bajaruvchi doim xodim, `TARGET_IS_STAFF` uni ham ushlaydi); ortiqcha tekshiruv va mutatsiya olib tashlandi, hisobot 60/60 |
| `pnpm api:mutate` | 62/67, 5 tasi "find topilmadi" (sessiya tekshiruvi va HMAC kodi ko'chirilgan); mutatsiya matnlari yangilandi, `--only AP02` 8/8 va `--only AP20` 3/3 ushlandi; hisobot shu bilan to'ldirildi |
| `bash packages/db/scripts/run-sql-tests.sh` (hsm, vaqtinchalik baza) | PASSED (birinchi yurishda yiqildi: yangi SQL testlar analytics qatorlarini qoldirgan, tozalash qo'shildi) |
| OpenAPI | `docs/api/openapi.json` qayta yaratildi, drift testi o'tdi |
| ER diagramma | `docs/db/*.mmd` qayta yaratildi; PNG SKIPPED (`mermaid-cli` yo'q) |
| `pnpm --filter @archajon/bot smoke` | SKIPPED: haqiqiy test bot yo'q (token egasida) |

## Qanday ishlaydi
- **Bitta eshik:** `services/api/src/admin/runner.ts` (`runAdmin`). Ikki kirish yo'li bor: veb-panel sessiyasi `POST /v1/admin/actions` (rol `core.admin_users` dan o'qiladi) va egasi boti `POST /internal/admin/actions` (HMAC). Bot faqat "kim"ni aytadi; **API rolni o'zi bazadan o'qiydi va bot eshigidan faqat `owner` o'tadi**, shuning uchun noto'g'ri yoki buzilgan bot hech kimga ortiqcha huquq bera olmaydi.
- **Tartib:** rol (bazadan) -> bu rolga bu amal ruxsat etilganmi (matritsa) -> kirish sxemasi (qat'iy `strictObject`) -> sabab (o'rta/yuqori) -> yuqori xavfda ikki bosqichli tasdiq -> **ta'sir + audit qatori + ko'rish jurnali bitta tranzaksiyada**. Ta'sir bajarilmasa audit "bajarildi" qatori yozilmaydi; kutilmagan xato `admin.failed` qatori bilan qoladi.
- **Xavf darajalari:** past = o'qish (sabab shart emas); o'rta = sabab (3-300 belgi), botda doim tugma bilan tasdiqlanadi (`prepare`); yuqori = sabab + ikki bosqich: 1-chaqiruv hech narsa bajarmaydi, token (`core.admin_pending`), 5 daqiqa, **bir marta**, faqat tayyorlagan odam, 2-bosqichda faqat saqlangan parametrlar bajariladi (yangi kirish e'tiborga olinmaydi), rol 2-bosqichda qayta tekshiriladi.
- **Maxfiylik:** ism va username standart `A***` ko'rinishida; "ko'rsatish" amallari (`users.card_show`, `support.ticket_show`, `moderation.letter_show`, `moderation.media_show`) sabab talab qiladi va **ma'lumot chiqishidan oldin** `core.admin_view_log` ga (kim, qaysi rol, nima, qachon, sabab) yozadi. Jurnal xizmat roli uchun faqat qo'shish (UPDATE/DELETE/TRUNCATE ruxsat yo'q), 2 yildan keyin `core.purge_admin_view_log(730)` o'chiradi (muddatni qisqartirib bo'lmaydi), o'qish faqat `admin.view_log` (owner). Yopiq maktub/media faqat ochiq yoki ko'rib chiqilayotgan shikoyat bo'lsa va faqat moderator/owner o'qiydi (media'dan faqat tavsif: Telegram file id tashqariga chiqmaydi). Support matni audit qatoriga tushmaydi (faqat uzunlik).
- **Limitlar:** ban 50/soat (har bir odam alohida, ommaviy ban har odamni sanaydi), qo'lda ball: bir chaqiruvda <= 500, kun jami `ADMIN_ADJUST_DAILY_LIMIT` (standart 2000), ommaviy xabar kuniga 1. Limitga yetganda amal rad etiladi (hisobga olinmaydi) va **barcha owner'larga** `admin_alert` bildirishnomasi yuboriladi (oynada bir marta).
- **Support:** matn faqat botda (`bot.support_*`, shifrlangan), API uni `/internal/admin/support/*` (HMAC) orqali so'raydi, faqat ko'rish jurnali yozilgandan keyin; javob botdan foydalanuvchining tilida ketadi.
- **Narx katalogi:** `extras.prices_apply` katalogni faqat **kod bilan chiqarilgan** `PRICES_VERSION` ga tenglashtiradi (narx o'zgarishi avval kod: `packages/shared` + `docs/shared/prices.json`, keyin shu amal). Versiya mos kelmasa `PRICES_VERSION_MISMATCH`.
- **Ommaviy xabar:** `core.admin_broadcasts` + oddiy bildirishnoma navbati (tinch soatlar, kuniga 3 ta, `/stop`); taqiqlangan, o'chirilgan va `/stop` bosganlarga bormaydi.
- **Sessiyalarni bekor qilish:** tokenlar holatsiz edi (bekor qilib bo'lmasdi); `core.users.sessions_revoked_at` qo'shildi, middleware undan eski tokenni rad etadi.

## Rol x amal matritsasi (qo'lda yozilgan: `services/api/test/admin-matrix.test.ts`)
O = owner, M = moderator, S = support, V = viewer, F = finance. Bot eshigidan hamma amal faqat O uchun.
| Amal | Xavf | O | M | S | V | F |
|---|---|---|---|---|---|---|
| `users.search` | low | ha | ha | ha |  | ha |
| `users.card` | low | ha | ha | ha |  | ha |
| `users.card_show` | medium | ha | ha | ha |  |  |
| `users.ban` | medium | ha | ha |  |  |  |
| `users.unban` | medium | ha | ha |  |  |  |
| `users.requests` | low | ha | ha | ha |  |  |
| `users.force_deletion` | high | ha |  |  |  |  |
| `users.force_export` | medium | ha |  | ha |  |  |
| `users.revoke_sessions` | medium | ha | ha | ha |  |  |
| `finance.refunds_list` | low | ha |  | ha |  | ha |
| `finance.refund_approve` | high | ha |  |  |  | ha |
| `finance.refund_reject` | medium | ha |  |  |  | ha |
| `finance.flags_list` | low | ha |  |  |  | ha |
| `finance.flag_review` | medium | ha |  |  |  | ha |
| `finance.marathon_flag_review` | medium | ha |  |  |  | ha |
| `finance.report_revenue` | low | ha |  |  | ha | ha |
| `finance.report_subscriptions` | low | ha |  |  | ha | ha |
| `finance.points_adjust` | high | ha |  |  |  |  |
| `marketing.sources_report` | low | ha |  |  | ha | ha |
| `content.reports_list` | low | ha | ha | ha | ha |  |
| `content.report_status` | medium | ha | ha |  |  |  |
| `content.question_hide` | medium | ha | ha |  |  |  |
| `content.question_restore` | medium | ha | ha |  |  |  |
| `content.blocklist_list` | low | ha | ha | ha | ha |  |
| `content.blocklist_add` | medium | ha | ha |  |  |  |
| `content.blocklist_toggle` | medium | ha | ha |  |  |  |
| `content.legal_list` | low | ha | ha | ha | ha | ha |
| `content.legal_publish` | high | ha |  |  |  |  |
| `moderation.reports_list` | low | ha | ha |  |  |  |
| `moderation.appeals_list` | low | ha | ha |  |  |  |
| `moderation.appeal_decide` | medium | ha | ha |  |  |  |
| `moderation.history` | low | ha | ha | ha |  |  |
| `moderation.letter_show` | medium | ha | ha |  |  |  |
| `moderation.media_show` | medium | ha | ha |  |  |  |
| `moderation.bulk_ban` | high | ha | ha |  |  |  |
| `system.status` | low | ha | ha | ha | ha | ha |
| `system.flags_list` | low | ha | ha | ha | ha | ha |
| `system.flag_set` | medium | ha |  |  |  |  |
| `system.config_list` | low | ha |  |  | ha |  |
| `system.config_set` | high | ha |  |  |  |  |
| `support.tickets_list` | low | ha |  | ha |  |  |
| `support.ticket_show` | medium | ha |  | ha |  |  |
| `support.reply` | medium | ha |  | ha |  |  |
| `support.link_charge` | medium | ha |  | ha |  |  |
| `support.close` | medium | ha |  | ha |  |  |
| `incidents.list` | low | ha |  |  |  |  |
| `incidents.get` | low | ha |  |  |  |  |
| `incidents.ack` | low | ha |  |  |  |  |
| `extras.owner_stats` | low | ha |  |  | ha |  |
| `extras.promo_list` | low | ha |  |  |  | ha |
| `extras.promo_create` | medium | ha |  |  |  |  |
| `extras.promo_deactivate` | medium | ha |  |  |  |  |
| `extras.broadcast` | high | ha |  |  |  |  |
| `extras.prices_apply` | high | ha |  |  |  |  |
| `admin.view_log` | low | ha |  |  |  |  |
| `admin.audit` | low | ha |  |  |  |  |
| `admin.roles_list` | low | ha |  |  |  |  |
| `admin.role_set` | high | ha |  |  |  |  |
| `admin.role_remove` | high | ha |  |  |  |  |
| `inbox.poll` | low | ha |  |  |  |  |
| `inbox.summary` | low | ha |  |  |  |  |

## Imkoniyatlar x qatlamlar (`docs/admin/coverage.json`)
Qatlamlar: amal (action), ruxsat (permission), tasdiq/sabab (confirm), maxfiylik (privacy), audit, limit, chaqiruvchi (caller), test, mutatsiya, hujjat. `$` = xavfsizlik/pul qatori: mutatsiya isboti majburiy.

| Id | Imkoniyat |
|---|---|
| AD01 | Ruxsat: rol x amal matritsasi, ikki eshik (veb-sessiya va botning HMAC eshigi, faqat owner) $ |
| AD02 | Sabab va tasdiq: o'rta = sabab, yuqori = ikki bosqich (5 daqiqa, bir marta, shaxsga bog'liq, o'zgarmas parametr) $ |
| AD03 | Audit va ko'rish jurnali: maskalash, "ko'rsatish" jurnali, 2 yil, faqat owner o'qiydi $ |
| AD04 | Limitlar va ogohlantirish: ban 50/soat, qo'lda ball kunlik jami, ommaviy xabar kuniga 1 $ |
| AD05 | Foydalanuvchilar: qidirish, karta, ban/unban, so'rovlar, majburan bajarish, sessiyalarni bekor qilish $ |
| AD06 | Moliya: qaytarish, firibgarlik bayroqlari, hisobotlar, qo'lda ball (root) $ |
| AD07 | Kontent: report navbati, savolni yashirish, taqiqlangan so'zlar, huquqiy hujjat versiyalari |
| AD08 | Moderatsiya: e'tirozlar, tarix, yopiq maktub/media (faqat shikoyatda), ommaviy ban $ |
| AD09 | Tizim: servis/jadval/backup holati, feature flag, `app_config` (oq ro'yxat, ikki bosqich) $ |
| AD10 | Support: matn faqat "ko'rsatish" bilan, bot orqali javob, charge bilan bog'lash $ |
| AD11 | Qo'shimcha: owner statistikasi, promo kod, ommaviy xabar, narx katalogi $ |
| AD12 | Rollar va jurnallar: rol berish/olish, oxirgi owner himoyasi, ko'rish jurnali va audit, bot kirish qutisi $ |
| AD13 | Bot A2: faqat `OWNER_CHAT_ID`, faqat shaxsiy chat, tugma bilan tasdiq $ |
| AD14 | Bot pushlari: yangi qaytarish/bayroq/report/bajarilmagan jadval va kunlik xulosa |
| AD15 | Botning ichki support marshrutlari (API orqali, HMAC, shifrlangan matn) $ |
| AD16 | Ledger admin tomoni: promo kod, obuna hisoboti, narx katalogi sinxroni $ |
| AD17 | Sessiyalarni bekor qilish $ |
| AD18 | Ma'lumotlar bazasi (migratsiya 0026) $ |
| AD19 | **marketing.sources_report**: manba kodi bo'yicha start / archa / xarid (migratsiya 0032 `core.source_report`), risk low, owner+finance+viewer, audit bilan; ta'rif `docs/api/STATUS.md` 5-band | |

## Bot buyruqlari (A2, faqat `OWNER_CHAT_ID`, faqat shaxsiy chat)
`/admin` (menyu), `/refunds`, `/flags` (firibgarlik), `/user <id|@username>` (maskalangan karta + "ko'rsatish" tugmasi), `/ban <id|@u> <soat|perm> <sabab>`, `/unban <id|@u> <sabab>`, `/reports`, `/appeals`, `/support [id]`, `/reply <id> <matn>`, `/charge <id> <chargeId>`, `/stats`, `/flags_on|/flags_off <kalit> <sabab>`, `/promo [new KOD ball [maks [kun]] | off KOD]`, `/broadcast <matn>`, `/adjust <id> <±ball> <sabab>`, `/prices`, `/system`. O'zgartiruvchi har buyruq avval API'dan tayyorlashni so'raydi (`prepare`), "Tasdiqlash / Bekor qilish" tugmalari API'ning o'z tokenini tashiydi. Egasi bo'lmagan odamga bu buyruqlar oddiy "noma'lum buyruq". Egasi chatda tezlik chegarasi va ban tekshiruvidan ozod.
Pushlar (har daqiqada API'dan so'raladi, kursor `bot.user_state.data.adminCursor` da): yangi qaytarish so'rovi, firibgarlik bayrog'i, kontent report (tugmalar bilan), bajarilmagan jadval, kunlik xulosa (`ADMIN_SUMMARY_HOUR_UTC`, standart 04:00 UTC = 09:00 Toshkent). Birinchi o'tish faqat holatni eslab qoladi (eski ishlar chatga to'kilmaydi).

## Muhit o'zgaruvchilari (yangi)
| Servis | O'zgaruvchi | Ma'nosi |
|---|---|---|
| bot | `OWNER_CHAT_ID` | egasining Telegram id'si; yo'q bo'lsa admin vositalari botda yo'q |
| bot | `ADMIN_SUMMARY_HOUR_UTC` | kunlik xulosa soati (standart 4) |
| bot | `START_ANIMATION` | birinchi xabar animatsiyasi (file_id yoki https), standart yo'q |
| api | `BOT_URL` | botning ichki marshrutlari (standart `http://127.0.0.1:8032`) |
| api | `ADMIN_ADJUST_DAILY_LIMIT` | qo'lda ball kunlik jami (standart 2000) |
| api | `ANON_PEPPER` | voronka hodisalari uchun anonim id (yo'q bo'lsa hodisalar yozilmaydi) |

## Topilgan va tuzatilgan xatolar
1. **Taqiqlangan so'z qoidasi takrorlanardi:** `UNIQUE (kind, pattern, lang)` ikkita `NULL` tilni teng deb hisoblamaydi, shuning uchun bir xil qoidani qayta qo'shish dublikat yaratardi (`content.blocklist_add`). Endi `is not distinct from` bilan qidiriladi (test: `admin-domain.test.ts`).
2. **Sessiyalarni bekor qilib bo'lmasdi:** tokenlar holatsiz imzolangan, "bekor qilish" hech narsa qilmasdi. `sessions_revoked_at` + middleware qo'shildi (test: `admin-flow.test.ts`).
3. **`/internal/funnel` da `__proto__`** hodisa nomi oq ro'yxatdan o'tib 500 berardi (`in` o'rniga `Object.hasOwn`), ARCHA.32 qismida topildi.
4. **Mavjud `security.test.ts` "tanasi imzodan keyin o'zgargan" tekshiruvi** tanadagi '2' belgisini almashtirardi: '2' yo'q tanalarda tekshiruv hech narsa o'zgartirmay o'tib ketardi. Endi tanaga bo'sh joy qo'shiladi.

## Ochiq ishlar (turi bo'yicha)
| # | Ish | Turi | Nima kerak |
|---|---|---|---|
| 1 | `core.purge_admin_view_log(730)` ni jadval bo'yicha chaqirish va eski `core.admin_pending` qatorlarini tozalash | kod (worker) | `services/worker` ga tegilmadi: `jobs.schedules` qatori + handler worker sessiyasida |
| 2 | Veb-panel (A3 Mini App bo'limi, A4 alohida panel), Telegram OIDC kirishi, qisqa sessiya | kod | API tayyor (`/v1/admin/actions`, `GET /v1/admin/actions` rol bo'yicha katalog); TOTP egasi qarori bilan o'chirilgan |
| 3 | Qo'lda zaxira ("backup") ishga tushirish | kod (worker) | hozir faqat holat ko'rinadi (`system.status`); ishga tushiruvchi mexanizm yo'q |
| 4 | Javob shablonlari (uz/ru/en) va "bitta foydalanuvchiga rasmiy xabar" | kod | `support.reply` bor; shablonlar va alohida rasmiy xabar amali qurilmagan |
| 5 | Yopiq media'ni ko'rish | kod | hozir faqat tavsif (tur, davomiylik, hajm); faylni bot orqali moderatorga uzatish qurilmagan |
| 6 | Ommaviy xabar bir million foydalanuvchida | kod | hozir bitta SQL ifoda (`statement_timeout` 300 s); katta auditoriyada bo'laklarga bo'lish kerak |
| 7 | Voronka hodisalarini kunlik jamlash | kod (worker) | `analytics.rollup_day` hozir faqat `dau`; `extras.owner_stats` xom hodisalarni (90 kun) sanaydi |
| 8 | ER diagramma PNG | muhit | `docs/db/erd-core.mmd` yangilandi; `mermaid-cli` yo'q, PNG qayta yaratilmadi |
| 9 | Doimiy bazaga migratsiya 0025 va 0026 | tashqi (egasi) | zaxiradan keyin; bu sessiya doimiy bazaga tegmadi |
| 10 | `OWNER_CHAT_ID`, `ANON_PEPPER`, `BOT_URL` muhitda; haqiqiy test botda admin buyruqlari smoke testi | tashqi (egasi) | `BOT_SMOKE` hali admin buyruqlarini qamramaydi |
| 11 | Egasi qarorlari | egasi | qo'lda ball chegaralari (500/2000), kunlik xulosa soati, "o'chirish" = yashirish (savol FK tufayli), barcha owner'larga ogohlantirish |

## Cheklovlar (halol)
- Mutatsiya isboti shu qoidalarni qamraydi (`docs/admin/mutations.json`, `docs/bot/mutations.json` B19-*); u har bir mumkin bo'lgan xatoni isbotlamaydi.
- Haqiqiy Telegram bilan hech narsa tekshirilmadi (soxta port va qo'lda yozilgan namunalar). Ledger bilan API testlarda soxta (`FakeLedgerAdmin`); haqiqiy ledger ilovasi bilan alohida tekshirilgan faqat ledger tomoni (`services/ledger/test/admin-endpoints.test.ts`). API <-> ledger HTTP shartnomasi `ports.ts` ichida zod bilan, ammo uchidan-uchigacha testi yo'q.
- Doimiy baza (hsm) ga tegilmadi; SQL testlar vaqtinchalik bazalarda.

## AD20: kunlik hisobot (W4, ARCHA.47, migratsiya 0035)
`inbox.summary` endi `report` ham qaytaradi (faqat owner). Bot egasiga `ADMIN_SUMMARY_HOUR_UTC` dan keyin kuniga **bir marta** (kun xabar yuborilishidan OLDIN saqlanadi, shuning uchun xato qayta yuborishga olib kelmaydi) avval mavjud xulosani, keyin hisobotni yuboradi (uz, `adminDailyReport` 7 tilda). Mazmun: oxirgi 24 soat / jami: yangi foydalanuvchilar, archalar, taxminlar; faol (kamida 1 amal: archa, taxmin yoki tilak) va **2+ kun faol** (Go/No-Go 4-mezon, Toshkent kunlari); sotib olishlar (kecha+bugun / jami: soni va Stars), qaytarishlar va kutilayotgan so'rovlar (ledger); tilaklar (yozilgan, kutilmoqda, ochilgan) va ochilish push'i (yuborilgan, navbatda, xato); bajarilmagan jadvallar, 24 soatlik bildirishnoma xatolari, to'lov navbati (kutmoqda / xato, eng eskisi); `src` bo'yicha jadval (beta_* birinchi, `-` = manbasiz, eng ko'pi 25 ta, matn 3900 belgidan oshsa "…" bilan kesiladi). **Sinov hisoblari chiqarilmaydi** (ARCHA.46): hammasi sanaladi. Hech qanday ism, matn yoki id yo'q.
**Cheklov:** pul "kecha+bugun" (ledger kunlari bo'yicha, 24 soat emas); "xatolar soni" = bajarilmagan jadvallar + muvaffaqiyatsiz bildirishnomalar (ilova ichidagi 500 xatolar jurnalda, bazada emas).

## AD21: retention.daily sozlamasi (W7, ARCHA.51c)
`system.config_set` / `system.config_list` endi `retention.daily` ni ham biladi (kunlik sovg'a ballari, seriya bonuslari, vazifa maqsad va ballari, yoqish/o'chirish). Faqat egasi, ikki bosqichli; chegaralar ledger zaxira limitlari ichida (sovg'a <= 5+7, vazifa <= 2, maqsad 1-10). Admin UI da alohida ekran yo'q: ro'yxat/tahrir mavjud umumiy sozlamalar amali orqali.

**Bundle (W7):** admin asosiy JS chegarasi 200 -> **203 kB** (umumiy lug'atga 32 retention matni x 7 til, o'lchangan 202.2 kB).

- Bundle budget (Stitch P1-P10 merge): main `index-*.js` limit 205 -> 220 kB gzip. Cause: about 120 new texts in 7 languages, all bundled in the main chunk (the dictionary ships every language), plus new screens. Follow-up that removes the cost for good: load only the active language's dictionary.

- Bundle budget (ARCHA.63): admin `index-*.js` 224 -> 240 kB gzip, shared dictionary growth (see docs/miniapp/STATUS.md).

- 2026-12-19: entry bundle budget 256 -> 260 kB. The shared dictionary that every app bundles got 24 texts x 7 languages for the Mini App's tree ribbon, glass places, home buttons and notifications centre (owner decisions 11-23); measured 257.9 kB.
- Bundle budget (decision 101, 2026-12-20): admin entry `index-*.js` 170 -> 171 kB gzip. Cause: the shared dictionary (bundled in every language here) got new Mini App topic-picker and question-step texts in 7 languages (uz alone measured 170.009 kB against 170.000). No admin code changed.
- Bundle budget (Qorbobo, PR #226, 2026-12-21): admin entry `index-*.js` 171 -> 172 kB gzip. Cause: the shared package (bundled in every app) got the Qorbobo error codes and 38 Mini App texts in 7 languages; measured 171.593 kB against 171.000. No admin code changed.
- Bundle budget (Qurilmalar, PR #235, 2026-12-21): admin entry `index-*.js` 172 -> 173 kB gzip. Cause: the shared package (bundled in every app) got the Qurilmalar texts in 7 languages and one error code; measured 172.033 kB against 172.000. No admin code changed.
