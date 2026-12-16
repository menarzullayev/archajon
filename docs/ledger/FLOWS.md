# Ledger: pul oqimlari (amalda ishlaydiganlari)

Bu hujjat faqat **kodda bor va testlangan** oqimlarni tasvirlaydi. Reja: `PLAN.md`. Qamrov o'lchovi: `pnpm ledger:coverage`.

## Sotib olish (ball paketi, Pro, sovg'a)
1. Mini App `POST /v1/invoices {itemId, treeId?}` (API, sessiya bilan). API foydalanuvchi tilini qo'shadi, sovg'a uchun daraxt egasini topadi (o'z daraxtiga sovg'a: `GIFT_TO_SELF`), ledger'ni imzo (HMAC) bilan chaqiradi.
2. Ledger `POST /v1/invoices`: narxni **o'zi** bazadan oladi (`price_catalog` yoki `gift_catalog`; chaqiruvchi narx yubora olmaydi), `ledger.invoices` qatorini yozadi (`status=created`, 60 daqiqa, `meta`: paket ballari yoki sovg'a nishoni), payload = `inv:<uuid>` (40 bayt, Telegram limiti 128), Telegram `createInvoiceLink` (XTR; Pro uchun `subscription_period` 30 kun). Bir xil ochiq so'rov bir xil invoice'ni qaytaradi (parallel 20 so'rov = 1 invoice); foydalanuvchida ko'pi bilan 10 ochiq invoice; Telegram rad etsa invoice `cancelled`, 502.
3. Mini App `Telegram.WebApp.openInvoice(link)`. Telegram -> bot `pre_checkout_query` -> ledger `POST /v1/stars/pre-checkout`: invoice mavjud, foydalanuvchi va summa mos, muddati o'tmagan, `created` holatda (to'langan/bekor qilingan/muddati o'tgan = rad).
4. `successful_payment` -> bot -> ledger `POST /v1/stars/paid`: bitta tranzaksiyada `stars_payments` (charge id UNIQUE) + natija (paket: `apply_entry` ball; Pro: obuna 30 kun; sovg'a: `ledger.record_gift_order` + `gift.paid.v1`) + `payment.paid.v1` + invoice `paid` + `payment_events`. **Pul olingan bo'lsa invoice holatidan qat'i nazar yetkaziladi.** Takror = `duplicate: true`, hech narsa ikkilanmaydi.
5. Eski (stateless JSON) payload faqat paketlar va Pro uchun qo'llab-quvvatlanadi.

## Qaytarish (admin)
`POST /v1/stars/refund {telegramChargeId}`: Telegram `refundStarPayment`, so'ng paket uchun **shu to'lov kreditlagan ball** (`tgcharge:<id>` yozuvi) qolgan balans doirasida qaytarib olinadi (manfiy bo'lmaydi, kamomad ko'rsatiladi); Pro tugatiladi; sovg'a `refunded` va `gift.refunded.v1` -> worker daraxtdan olib tashlaydi.

## Sovg'a ko'rinishi
`gift.paid.v1` (ledger outbox) -> worker -> `core.record_gift` -> daraxtda bezak + egasiga bildirishnoma.

## Ball sarfi (F2)
- `POST /v1/spend {userId, itemId, idempotencyKey, ref?}`: narx **ledger katalogidan** (`price_catalog`, hozir amaldagi qator); sabab mahsulotga qarab belgilanadi (`design` -> `spend_design`, `video_greeting` -> `spend_video`, `ai_image`, `ai_video`, `retry`, `letter_unlock`). Bir foydalanuvchining sarflari ketma-ket (advisory lock), shuning uchun egalik, bepul tabrik va balans bitta suratda hal qilinadi.
- Dizayn mahsulotlari egalik beradi (`ledger.entitlements`: `design:<ref>`, `design3d:<ref>`, `all_tree_designs`, `all_card_designs`); ikkinchi marta sotib olish `409 ALREADY_OWNED`, pul olinmaydi. Foydalanuvchining **birinchi** video tabrigi bepul (`video_greeting_free_used`).
- Har sarf `ledger.spend_log` da bitta qator (kalit PRIMARY KEY): takror = `duplicate: true`, boshqa foydalanuvchi/mahsulot bilan bir xil kalit = `409 KEY_REUSED`. Balans yetmasa `409 INSUFFICIENT_POINTS`, hech narsa yozilmaydi.
- `POST /v1/spend/refund {userId, idempotencyKey}`: ish bajarilmasa kompensatsiya (kalit bilan idempotent); egalik va bepul tabrik ham qaytariladi.
- `POST /v1/entries` endi faqat `admin_adjust` (ikki yo'nalishda, har biri `audit_log` ga yoziladi) va kreditli `signup_bonus`, `daily_marathon`, `achievement` ni qabul qiladi; qolgan sabablar `422 RESERVED_REASON`; daromad limiti oshsa `429 EARN_LIMIT`.
- API: `POST /v1/letters/:id/unlock` (daraxt egasi, 3 ball): ledger'da yechadi, so'ng `core.letter_unlocks` ga yozadi. Ish (AI buyurtma) uchun kompensatsiya chaqiruvi `LedgerClient.refundSpend` tayyor; ishni yaratadigan yo'l hali qaror qilinmagani uchun worker'ga ulanmagan.

## Pro obuna hayoti (F3)
- Birinchi to'lov: `subscriptions` qatori + `subscription_events('started')` + oddiy dizaynlar (`all_tree_designs`, `all_card_designs`, manba `subscription`, D3). Yangilash: `renewed`; takror charge hech narsa qo'shmaydi.
- `POST /v1/subscriptions/cancel {userId}`: Telegram `editUserStarSubscription(is_canceled)`, holat `cancelled` (Pro to'langan davr oxirigacha amal qiladi), `cancelled` hodisasi; takror = Telegram'ga qayta chaqirilmaydi.
- Davr tugaganda `ledger.expire_due_subscriptions()` (worker har 10 daqiqada): `expired` hodisasi va **faqat** obuna bergan dizaynlar olib tashlanadi (ball bilan olinganlari qoladi). Refund: `refunded` hodisasi va Pro dizaynlari qaytariladi.
- `GET /v1/entitlements/:userId`: Pro (obunadan hisoblanadi, saqlanmaydi) va egaliklar. API: `GET /v1/me/entitlements`, `DELETE /v1/me/subscription`.
- Yagona dizayn sotib olish: "hammasi" yoki Pro egalik qilsa `409 ALREADY_OWNED` (pul olinmaydi); premium 3D dizayn alohida.

## Yaxlitlik nazorati (F4)
- **Soatlik** `ledger.run_reconciliation()` (worker, har soat): 6 tekshiruv (balans = yozuvlar yig'indisi; to'langan paketning yozuvi; to'langan sovg'aning buyurtmasi; to'langan obunaning qatori; to'langan invoice'ning to'lovi; sarf yozuvi = ledger yozuvi). Natija `reconciliation_runs` da; nosozlik bo'lsa egasiga Telegram xabari (faqat soni va tekshiruv nomi, 6 soatda bir marta).
- **Kunlik** Telegram bilan solishtirish (worker, `getStarTransactions`): Telegram qabul qilgan, lekin ledger'da yo'q to'lov (eng xavfli), ledger'da bor, Telegram'da yo'q, summa farqi, refund yozilmagan/tasdiqlanmagan. Natija `telegram_vs_ledger` nomi bilan jurnalga; farq bo'lsa ogohlantirish. Ro'yxat 50 sahifadan oshsa natija "to'liq emas" deb belgilanadi.
- **Firibgarlik** `ledger.scan_fraud()` (har 30 daqiqa): referral halqa (24 soatda 30+ referral), tezlik (1 soatda 30+ daromad yozuvi), bir qabul qiluvchiga 3+ jo'natuvchidan 5+ o'tkazma. Bayroq faqat belgi; hech narsa bloklanmaydi (D4). `GET /v1/fraud-flags`, `POST /v1/fraud-flags/:id/review` (kim, qaror; `audit_log` ga yoziladi).
- **Audit**: `admin_adjust`, `refund`, `spend_refund`, `fraud_review`. **Foydalanuvchiga xabar**: refund -> `payment.refunded.v1` -> worker -> `core.notifications` -> bot.
- Sozlama: worker'da `OWNER_CHAT_ID` va `BOT_TOKEN`. Ular yo'q bo'lsa reconciliation/fraud jadvallari **yiqiladi** (`jobs.schedules.last_error` da ko'rinadi), ogohlantirish jimgina yo'qolmaydi.

## Qaytarish so'rovi (F5, D7)
`POST /v1/me/refund-requests` (API) -> `POST /v1/refund-requests` (ledger): faqat **ball paketi**, **to'lovdan 7 kun ichida** (`REFUND_WINDOW_DAYS`), ball **ishlatilmagan** (to'lov yozuvidan keyin hech qanday manfiy yozuv yo'q), bitta to'lovga bitta faol so'rov. Xatolar: `PAYMENT_NOT_FOUND`, `NOT_REFUNDABLE`, `REFUND_WINDOW_CLOSED`, `POINTS_USED`, `ALREADY_REQUESTED`.
Admin: `GET /v1/refund-requests?status=`, `POST /v1/refund-requests/:id/decision {decidedBy, decision: approve|reject}`.
- `requested -> rejected` (xabar `refund.rejected.v1`, audit `refund_reject`) yoki `requested -> refund_pending` (satr qulfi ostida, bir marta; audit `refund_approve`) -> Telegram refund -> `refunded` yoki `failed` (Telegram xatosi; ball olinmaydi, foydalanuvchi qayta so'rashi mumkin).
- Tasdiqlash paytida ball ishlatilgan bo'lsa `POINTS_USED`, so'rov ochiq qoladi (admin rad etadi).
- `refund_pending` da qolib ketgan so'rov (jarayon yiqilishi) qayta tasdiqlash bilan tugallanadi; refund o'zi idempotent.

## Promo, o'tkazma, mukofot, o'qish (F6)
- **Promo**: `POST /v1/me/promo {code}` (API; foydalanuvchi davlati yuboriladi) -> ledger `POST /v1/promo/redeem`; kalit `promo:<KOD>:<user>` (bir foydalanuvchi bir marta). Xatolar: `PROMO_INVALID` 404, `PROMO_EXHAUSTED` 409, `PROMO_REGION` 403, `EARN_LIMIT` 429.
- **O'tkazma (D6)**: `POST /v1/me/transfers {toUserId, amount 1..50, key}`; API qabul qiluvchi mavjud va banlanmaganini tekshiradi, kalit jo'natuvchiga bog'lanadi (`tr:<from>:<key>`); ledger kuniga 50 ball chegarasini bazada ushlaydi. Firibgarlik: bir qabul qiluvchiga ko'p jo'natuvchi -> `multi_account` bayrog'i (bloklamaydi).
- **Mukofot**: yutuq va marafon sovrinini worker (`ledger.pay_rewards`, har 10 daqiqa) ledger orqali beradi: `core.pending_rewards()` -> ledger `/v1/entries` (kalit `ach:<user>:<kod>` / `marathon:<id>:<user>`) -> `core.mark_reward_paid()`. Ledger "yozilgan, core'da belgilanmagan" holatini kalit orqali o'zi tuzatadi. Kunlik daromad limiti (429) bitta sovrinni keyingi ishga qoldiradi, qolganlarini to'xtatmaydi. **Ochiq qoldi**: marafon natijalarini (rank/score) hisoblash va `closed` holatiga o'tkazish o'yin logikasi; bu reja doirasida emas.
- **O'qish**: `GET /v1/prices`, `GET /v1/rates`, `GET /v1/reports/revenue?from&to` (daromad va refund kunlar/turlar bo'yicha).

## Balans va daromad limitlari (F7 yopilishi)
- **Balans**: `GET /v1/me/balance` (API, faqat o'z balansi) -> ledger `GET /v1/balance/:userId`. Balans faqat `apply_entry` orqali o'zgaradi va har doim `ledger.entries` yig'indisiga teng (soatlik reconciliation tekshiradi).
- **Qaytarish tanlovi** (W1-4): `GET /v1/me/payments?limit&cursor` (API, faqat sessiya foydalanuvchisi) -> ledger `GET /v1/payments/:userId?limit&cursor` (HMAC): odamning o'z to'langan, hali qaytarilmagan ball paketlari, eng yangisi birinchi (`id` bo'yicha keyset); qator `id, stars, points, requested (ochiq so'rov bor), createdAt`; Telegram `chargeId` ledgerdan chiqmaydi. `POST /v1/refund-requests` endi `telegramChargeId` YOKI `paymentId` oladi (aynan bittasi, egasi tekshiriladi). W1-3: Telegram `createInvoiceLink` bir marta qayta uriniladi (har urinish 5 s), shunda bitta uzilish invoysni `cancelled` qilib qoldirmaydi.
- **Hisob tarixi** (API-GAPS #13): `GET /v1/me/transactions?limit&cursor` (API, faqat sessiya foydalanuvchisi) -> ledger `GET /v1/entries/:userId?limit&cursor` (HMAC). Eng yangisi birinchi, `id` bo'yicha keyset (`nextCursor` = sahifadagi oxirgi `id`, yangi yozuv sahifalarni siljitmaydi), `limit` 1..50 (20). Qator: `id, delta, balanceAfter, reason, chargeId, createdAt`; `chargeId` faqat `tgcharge:` kalitli xaridda (qaytarish so'rovi shuni so'raydi), xom kalit va `ref` ledgerdan chiqmaydi.
- **Daromad limitlari** (`ledger.earn_limits`): har sabab uchun bir hodisaga va bir kunga (UTC) chegara; `apply_entry` musbat yozuvda tekshiradi, oshsa `EARN_LIMIT` (429). Chaqiruvchilar: referral, promo, yutuq/marafon to'lovi (worker). Hozirgi chegaralar: referral 50/kun, yutuq 5 bir hodisaga va 20/kun, marafon 50/kun, promo 100/kun.
- Telegram bilan muammo belgisi: 10 daqiqadan ortiq havolasiz qolgan 5+ invoice -> `invoices_got_links` tekshiruvi yiqiladi va egaga xabar boradi.

## Pro ball bilan (ARCHA.62 B3)
- `POST /v1/spend {itemId: 'pro_30d'}`: katalog narxi **60 ball** (`price_catalog`, `PRO_POINTS` in `packages/shared/src/prices.ts`), sabab `spend_pro`. Bir martalik: `ledger.subscriptions` qatoriga bitta 30 kunlik davr qo'shiladi (hozirgi tugash sanasi yoki hozirdan keyingisi — Stars davri bilan bir xil qoida), holat `cancelled` (avto-yangilanish yo'q, Pro tugash sanasigacha amal qiladi), standart dizaynlar ham beriladi, `subscription_events` ga `started`/`renewed` yoziladi.
- Faol Stars obunasi bor odamga `409 PRO_SUBSCRIPTION_ACTIVE`, ball yechilmaydi (Telegram tugash sanasini o'zi belgilaydi, ustiga qo'shilgan kunlar yo'qolardi). Obunasi o'chirilgan (`cancelled`) yoki tugagan odam ball bilan uzaytira oladi.
- Qaytarib bo'lmaydi: `POST /v1/spend/refund` shu sarfga `409 NOT_REFUNDABLE`. Bir kalit — bitta yechish (`spend_log`).
- Stars obunasi ⭐59/30 kun o'zgarmaydi. `marathon_invites`: "eng ko'p taklif" marafoni sovrini o'z sababi va o'z kunlik limiti (50) bilan, `daily_marathon` bilan hisoblanmaydi (ikkalasini yutgan odam 100 oladi).
## Maktubni oldindan ochish (ARCHA.63)
- Ball: `POST /v1/letters/:id/unlock` (`letter_unlock`, 3 ball) va `POST /v1/letters/unlock-all` (`letters_unlock_all`, 10 ball) -> ledger `POST /v1/spend` (sabab `spend_letter_unlock`) -> `core.letter_unlocks`.
- Stars (XTR): `POST /v1/letters/:id/unlock-invoice` yoki `unlock-all-invoice` -> ledger `POST /v1/invoices` (`letter_unlock_stars` ⭐15 / `letters_unlock_all_stars` ⭐39) -> to'lov `POST /v1/stars/paid` -> outbox `letter.unlock_paid.v1` -> worker `core.unlock_letters_paid`. O'ziga yozilgan maktub hech qaysi yo'l bilan ochilmaydi.
