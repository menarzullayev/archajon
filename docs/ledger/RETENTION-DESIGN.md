# Retention iqtisodiyoti: kunlik sovg'a, kunlik vazifalar, seriya, referral hisoboti (ARCHA.51c, W7)

Holat: dizayn + amalga oshirish (migratsiya 0037). Manba: `docs/ledger/PLAN.md` (D2, D4, D8), `0008` (earn_limits), `0021` (core -> ledger mukofot yo'li), `0034` (vaqt zonasi).

## 1. Asosiy qoidalar (buzilmasligi kerak)

1. **Ball faqat ledger orqali beriladi (D8).** Yangi ikkita sabab: `daily_gift`, `daily_task`. Ikkalasi faqat kredit (`CREDIT_ONLY_ENTRY_REASONS`), `POST /v1/entries` orqali, `ledger.entries` append-only (o'zgartirish/o'chirish yo'q).
2. **Idempotentlik kaliti = foydalanuvchi + kun + tur (+ vazifa kodi):** `daily:gift:<user>:<yyyy-mm-dd>`, `daily:task:<user>:<yyyy-mm-dd>:<code>`. Kalit ledger'da `unique`; takroriy so'rov `duplicate:true` qaytaradi, ikki marta kredit bo'lmaydi.
3. **Miqdorlar kodda emas, `core.app_config` da** (`retention.daily`, tarixi `app_config_history`da, admin faqat egasi, ikki bosqichli). Kod faqat yetishmagan kalit uchun SQL ichida standart qiymatga tayanadi.
4. **Kun = foydalanuvchining saqlangan vaqt zonasi** (`core.users.timezone`) bo'yicha mahalliy sana. Server soati ishlatiladi, qurilma soati hech qachon.

## 2. Tarmoq: kim nimani yozadi

```
Mini App -> API (session) -> core.claim_daily_* (bitta tranzaksiya, user qatori `for update`)
                          -> core.daily_claims qatori (paid_at = null)   <- "egalik qilingan, hali to'lanmagan"
                          -> ledger POST /v1/entries (kalit yuqoridagidek)
                          -> core.mark_reward_paid(...)  (paid_at = now())
worker `ledger.pay_rewards` (har 10 daqiqa) -> core.pending_rewards() endi daily qatorlarni ham qaytaradi -> ledger -> mark paid
```
Ledger javob bermasa: da'vo saqlanadi, javobda `paid:false`; worker keyin to'laydi. Bir xil kalit tufayli ikki yo'lning birgalikda ishlashi zararsiz (achievement/marathon bilan bir xil yo'l).

## 3. Suiiste'molga qarshi

| Hujum | Himoya | Test |
|---|---|---|
| Bir kunda ikki marta olish | `daily_streaks.last_day >= bugun` -> `ALREADY_CLAIMED`; `daily_claims` unique `(user, kind, day, code)`; ledger kaliti | takroriy, 20 parallel |
| Bir vaqtda ikki so'rov | `core.users` qatori `for update` (bitta foydalanuvchi uchun hamma da'vo ketma-ket) | parallel |
| Vaqt zonasini o'zgartirib kunni qayta ochish | (a) kun faqat oldinga: `last_day >= bugun` rad; (b) zona **oxirgi da'vodan keyin** o'zgargan bo'lsa va oxirgi da'vodan 24 soat o'tmagan bo'lsa -> `CLAIM_TOO_SOON` (sovg'a), vazifalar uchun oxirgi 24 soatda `3` ta da'vo chegarasi; (c) zona o'zgartirish `core.set_user_timezone` da kuniga 5 martagacha | zona testi |
| Qurilma soatini o'zgartirish | ishlatilmaydi (serverning `now()`) | - |
| Seriyani soxtalashtirish | seriya faqat `last_day = bugun - 1` bo'lsa o'sadi, aks holda 1 ga qaytadi; kunlik 1 da'vo | seriya testi |
| Test (soxta) akkauntlar fermasi | sovg'a faqat **archasi bor** (tayyor harakat qilgan) akkauntga; vazifalar faqat tasdiqlangan hodisadan (taxmin/maktub). Bitta `(archa, taxminchi)` jufti umri bo'yi **bir marta** taxmin beradi (`unique`), shuning uchun akkauntlar orasida har kuni qayta ishlatib bo'lmaydi: ferma N^2 juftlik bilan tugaydi. Bloklangan/o'chirilgan akkaunt hodisasi hisobga olinmaydi | taxmin juftligi testi |
| Ledger orqali chetlab o'tish | ledger `earn_limits`: `daily_gift` 30/kun (bir yozuv <= 12), `daily_task` 12/kun (bir yozuv <= 2); UTC kun ikki mahalliy kunni sig'dirishi mumkin, shuning uchun zaxira bilan; xato bo'lsa himoya, asosiy chegara core'da; admin ro'yxati sozlamani shu chegaralar ichida ushlaydi; `/v1/entries` sababni tekshiradi (faqat kredit) | ledger testi |
| Mijoz progressni o'zi yozishi | progress API'da **hodisadan hisoblanadi** (`core.guesses`, `core.letters`), mijoz hech narsa yubormaydi; da'vo endpointi progressni serverda qayta o'qiydi | progress < maqsad -> `TASK_INCOMPLETE` |
| Vazifani "bugungi emas" kodi bilan olish | har kuni 3 vazifa serverda tanlanadi, boshqasi -> `TASK_NOT_TODAY` | ha |

Cheklov (halol): 24 soatlik "zona o'zgargan" qoidasi sayohat qilgan odamni bir kun kutdirishi mumkin; shuning evaziga zona orqali ko'paytirish yo'q. Vazifalar taxminchi juftligiga bog'liq: yangi archa kam bo'lsa, vazifa bajarib bo'lmaydi (ilova "do'stlarni taklif qil" tugmasini ko'rsatadi).

## 4. Bepul va sotib olingan ball

Ledger'da **bitta balans** (`ledger.accounts.balance`); bepul/pullik alohida hisoblanmaydi. Farq **sabab** orqali o'qiladi: pullik = `purchase_pack`, `subscription_grant`; bepul = `referral`, `signup_bonus`, `daily_marathon`, `achievement`, `promo_redeem`, **`daily_gift`, `daily_task`**. Qoida: **bepul ball pulga qaytarilmaydi.** Refund faqat `ledger.stars_payments` da `kind='points_pack'` bo'lgan to'langan qator uchun (D7: 7 kun, balli ishlatilmagan, admin tasdig'i) va faqat shu paketning ballini qaytarib oladi; bepul yozuv hech qachon Stars'ga aylanmaydi. Yangi sabablar `pointsUsed` tekshiruviga ta'sir qilmaydi (u faqat manfiy yozuvga qaraydi). Soxta fermada yig'ilgan ball `transfer` orqali boshqa akkauntga o'tishi mumkin (D6, kuniga 50): bu mavjud xavf, `multi_account` belgisi bor; **CTO qarori kerak:** transferni faqat sotib olingan ball bilan cheklash (sabablar bo'yicha hisob, alohida PR).

## 5. Qaytarish (clawback)

Berilgan yozuv o'zgarmaydi. Noto'g'ri berilgan bo'lsa: `admin_adjust` (manfiy, audit_log yoziladi) bilan ayiriladi; `daily_claims` qatori qoladi (isbot). Foydalanuvchi o'chirilsa: `daily_claims`, `daily_streaks`, `tree_opens` qatorlari o'chiriladi (xuddi `user_sources` kabi), ledger yozuvlari qoladi (moliyaviy yozuv).

## 6. Kunlik sovg'a va seriya

Bugungi mahalliy sana `D`. Oxirgi da'vo kuni `L`. `D <= L` -> rad. `D = L+1` -> seriya +1, aks holda 1. Mukofot = `gift.points` + `gift.milestones[((seriya-1) mod cycle_days)+1]` (standart: 1; 3-kun +1, 7-kun +2, 14-kun +3, 30-kun +5; 30 kundan keyin sikl qaytadi). **Grace qoidasi yo'q** (tanlov: oddiy va tekshiriladigan; o'tkazib yuborilgan kundan keyin seriya 1 ga qaytadi). `best` = eng uzun seriya, faqat ko'rsatish uchun.

## 7. Kunlik vazifalar

Katalog (6 ta, serverda): `guess_1`, `guess_3`, `friend_guessed`, `friends_guessed_3`, `wish_1`, `high_score`. Har kuni 3 tasi aylanma tanlanadi (`kun_raqami mod 6` dan boshlab, qadam 0/1/3: doim yakka va ijtimoiy aralash). Maqsad va mukofot configda. Progress mahalliy kun oralig'ida `core.guesses` (o'chirilmagan, bloklanmagan odamlardan) va `core.letters` (boshqa archaga, har xil archa) dan sanaladi.

## 8. Referral hisoboti (faqat sonlar)

`opened` (havolani ochgan har xil odam; **0037 dan boshlab** `core.tree_opens`), `joined` (`referrer_id` = men; `ref_`/`beta_` manbalari global, kimga tegishli ekani saqlanmaydi, shuning uchun foydalanuvchi bo'yicha hisob `referrer_id` dan), `guessed` (ulardan kamida bitta taxmin berganlar), `treeLevels` (ularning archa darajalari bo'yicha sonlar), `rewards` (ledger: `referral` yozuvlari soni va ballari; ledger javob bermasa `null`). Boshqa odamning ismi, id'si qaytmaydi.

## 9. Konfig (`retention.daily`)

```json
{"enabled":true,
 "gift":{"points":1,"milestones":{"3":1,"7":2,"14":3,"30":5},"cycle_days":30,"require_tree":true},
 "tasks":{"points":1,"targets":{"guess_1":1,"guess_3":3,"friend_guessed":1,"friends_guessed_3":3,"wish_1":1,"high_score":1}}}
```
`enabled:false` -> hamma yangi endpoint `FEATURE_OFF`. Iqtisod: to'liq faol odam kuniga <= 1 + 3 = 4 bepul ball (+ seriya bonusi). **Egasi sozlaydi** (paketlar narxi: 5 ball = 19 Stars).

## 10. Tekshiruvlar

SQL/API testlari: takroriy, kun chegarasi (mahalliy yarim tun, UTC bilan farq), zona o'zgarishi, 20 parallel, vazifa tugamagan, bugungi emas, o'chirilgan taxmin hisobga olinmaydi, ledger yiqilishi (`paid:false` -> worker to'laydi), ledger limiti. Ledger: yangi sabablar faqat kredit, takroriy kalit. Mutatsiya: `docs/api`, `docs/ledger`, `docs/worker` (qarang STATUS.md).
