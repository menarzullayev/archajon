# Holat: admin UI (`apps/admin`, ARCHA.30 + ARCHA.33 + ARCHA.34)

**Xulosa: bitta moslashuvchan React ilovasi Mini App ichidagi admin (mobil, pastki navigatsiya) va 1440 px veb-panel (yon panel, jadval) uchun qurildi; ruxsat API katalogidan (`GET /v1/admin/actions`) olinadi, UI yashiradi, API hal qiladi. Telegram OIDC kirishining klient qismi tayyor, lekin API tomoni (`POST /v1/auth/oidc`) va egasining Client ID'si yo'q: haqiqiy veb-kirish tekshirilmadi. Haqiqiy Telegram, haqiqiy API va haqiqiy qurilmada hech narsa sinalmadi (hammasi soxta API bilan).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm --filter @archajon/admin typecheck` | PASSED |
| `pnpm --filter @archajon/admin test` (vitest, 8 fayl) | PASSED, 30 test: OIDC (PKCE RFC 7636 vektori, state, bir martalik), tasdiq oynasi (sabab, 2 bosqich, bekor, muddat, limit xatosi, yashirin tugma), nav rol bo'yicha, sahifalash, i18n to'liqligi va xato matnlari (uz/ru/en), matritsa == `STATUS.md`, bundle byudjet, tokens/schema drift |
| `pnpm --filter @archajon/admin build` (+ bundle byudjet) | PASSED: kirish JS 157 kB gzip (limit 170), CSS 8 kB (10), har ekran alohida chunk (<= 2 kB) |
| `pnpm --filter @archajon/admin e2e` (Playwright, Chromium, soxta Telegram + soxta API) | PASSED, 11 test: veb OIDC aylanishi (PKCE challenge == sha256(verifier), nonce, kod manzildan ketadi), soxta state rad, Telegram initData kirishi (390 px, pastki panel), rol bo'yicha nav (support, viewer, owner) va yozilgan URL rad, yuqori xavfli refund (sabab -> tayyorlash -> 2-bosqich -> bajarish, hech narsa 2-bosqichgacha bajarilmaydi), bekor qilish, maskalangan ma'lumot + "Ko'rsatish" (sabab, ko'rish jurnali eslatmasi), sahifalash (limit 20 -> 40), 1440 px da jadval + yon panel |
| `pnpm check` (hamma paket: typecheck + test + build) | PASSED (exit 0): shared 82, content 85, miniapp 81, db 46, ledger 136 (+1 o'tkazilgan), bot 256, worker 247, api 345 (+1 o'tkazilgan), admin 30; admin build + bundle byudjet ok |
| Haqiqiy Telegram OIDC kirishi | SKIPPED: Client ID/Secret yo'q, API endpoint yo'q (UI-GAPS #1) |
| Haqiqiy API bilan uchidan-uchigacha | SKIPPED: soxta API (rol/tasdiq mantig'i `harness.ts` da `services/api/src/admin/runner.ts` tartibiga qarab qayta yozilgan; haqiqiyligini api testlari beradi) |
| Vizual solishtirish (Stitch B01-B03) | NOT DONE: skrinshotlar bo'yicha qo'lda tuzilma/rang tokenlari; piksel solishtirish yo'q |
| Kontrast (WCAG AA) | tokenlar miniapp bilan bir xil (`contrast.test.ts` miniapp'da); admin'da alohida tekshiruv qo'shilmadi |

## Ekranlar (brief B1 15 + B2 11 ga moslik)
Hamma ekran bitta kod: telefon (<768 px) da pastki navigatsiya + kartochkali ro'yxat, kompyuterda yon panel + jadval.
| Bo'lim | Nima bor | Brief |
|---|---|---|
| Kirish | Telegram initData (Mini App) yoki OIDC tugmasi (sozlanmasa o'chirilgan + sabab); "Ruxsat yo'q" ekrani (403) | B1 #15, B2 #16 |
| Bosh | KPI, metrika grafigi (7/30/90 kun), voronka, servislar va bajarilmagan jadvallar | B1 #1, B2 #17 |
| Foydalanuvchilar | qidirish, maskalangan karta, "Ko'rsatish" (sabab + ko'rish jurnali), ban/unban, ball tuzatish, sessiyalar, majburiy eksport/o'chirish, so'rovlar, tarix | B1 #2,3,13, B2 #18 (jadval/ommaviy filtr: UI-GAPS #1) |
| Moliya | refundlar (tasdiq = yuqori xavf, 2 bosqich), fraud, daromad + obunalar, ball tuzatish, promo kodlar | B1 #4,5,10,13, B2 #19 |
| Kontent | shikoyatlar (sahifalangan), taqiqlangan so'zlar, huquqiy hujjatlar, savol yashirish/qaytarish | B1 #6, B2 #20 |
| Moderatsiya | apellyatsiyalar, shikoyatlar, tarix, maktub/media (ko'rsatish), ommaviy ban | B1 #7,8, B2 #21 |
| Support | ikki ustun (ro'yxat + suhbat), matn faqat "ko'rsatish" bilan, javob, shablonlar, to'lovni bog'lash, yopish | B1 #9, B2 #22 |
| Tizim | holat, jadvallar, zaxira, flag'lar, sozlamalar (JSON, yuqori xavf), ommaviy xabar, narx katalogi | B1 #11,12, B2 #23 |
| Jurnallar | audit + ko'rish jurnali (faqat owner), filtr | B1 #14, B2 #24 |
| Rollar | xodimlar, rol berish/olish, rol x amal matritsasi | B2 #25 |
| Holatlar | yuklanish (shimmer), xato (offline/server/xaritalangan kod), bo'sh, ruxsat yo'q, tasdiq muddati tugadi | B1 #15, B2 #26 |

## Qanday ishlaydi
- **Kirish:** Mini App ichida `POST /v1/auth` (initData), brauzerda OIDC code + PKCE (`src/auth/oidc.ts`); token faqat xotirada. So'ng `GET /v1/admin/actions` rol va amallar ro'yxatini beradi; 403 = xodim emas.
- **Ruxsat:** navigatsiya, tablar va tugmalar katalogda bo'lgan amalga qarab chiqadi; `Act` komponenti ro'yxatda bo'lmagan amal tugmasini umuman chizmaydi. Haqiqiy tekshiruv API'da (`FORBIDDEN` xatosi ko'rsatiladi). Rollar sahifasidagi matritsa `STATUS.md` jadvali bilan testda solishtiriladi.
- **Xavf darajalari:** xavf API katalogidan olinadi. O'rta: sabab (3-300) majburiy. Yuqori: sabab -> API `pending` token qaytaradi -> 2-bosqich oynasi (parametrlar ko'rinadi, 5 daqiqalik hisoblagich, "Bajarish" / "Bekor qilish"); `CONFIRM_INVALID` = "tasdiq muddati tugadi". Shaxsiy ma'lumotni ochuvchi amallarda ko'rish jurnali haqida ogohlantirish.
- **Xatolar:** API kodi -> `@archajon/shared` xato matni (uz/ru/en); tarmoq xatosi alohida "aloqa yo'q".
- **Til/tema:** uz (asosiy), ru, en; Telegram tili/brauzer tili, rejim Telegram yoki tizimdan. Matn: `src/i18n/dict.ts` (faqat admin matnlari), xatolar umumiy lug'atdan.
- **Sahifalash:** UI-GAPS #2.

## Cheklovlar (halol)
- Veb-kirish haqiqiy Telegram bilan hech qachon ishlatilmagan (UI-GAPS #1). Egasi Client ID yaratgunga va API endpoint qurilgunga qadar tugma o'chirilgan.
- Maydon tekshiruvlari (ball chegarasi, kod regex'i...) API sxemasidan qo'lda ko'chirilgan; API baribir rad etadi (UI-GAPS #11).
- Bundle byudjeti miniapp'dagi 180 kB o'rniga 170 kB: kirish chunk'i 157 kB, asosan React + router + query + Telegram SDK + umumiy 5 tilli lug'at (`@archajon/shared/i18n` bo'laklab olinmaydi).
- Qo'lda ko'chirilgan bog'liqliklar `@archajon/shared/prices` (narx versiyasi) dan; boshqa umumiy kod o'zgarmagan.
- Litsenziya: yangi bog'liqlik qo'shilmadi (miniapp bilan bir xil to'plam); litsenziyalar: owner checks.
- Ochiq ishlar: UI-GAPS.md.
