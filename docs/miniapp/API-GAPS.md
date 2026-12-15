# API bo'shliqlari (apps/miniapp -> services/api)

Mini App faqat `docs/api/openapi.json` dagi marshrutlarni chaqiradi. Quyidagilar yo'q yoki yetarli emas; prod kodida soxta narsa yo'q, har biri bitta joyda ushlab turilgan.

| # | Nima kerak | Hozir Mini App nima qiladi | Qayerda almashtiriladi |
|---|---|---|---|
| 1 | ~~Rozilik va yosh marshrutlari~~ **YOPILDI (ARCHA.32, `main` da)**: `GET|POST /v1/me/consents`, `PUT /v1/me/age`. Eski izoh: | `localStorage` ga yozadi; <13 hech narsa saqlanmaydi | `src/state/compliance.ts` (`recordConsent`, `recordAge`): faqat shu ikki funksiya tanasi; ekranlar allaqachon `await` qiladi |
| 2 | ~~Ismni yashirish bayrog'i~~ **YOPILDI (ARCHA.35)**: `POST /v1/trees/{id}/guess` da `hideName: true`; o'qishda `displayName` o'quvchi tilidagi "Anonim" belgisi + `hidden: true`. Eski izoh: | `displayName` ga mahalliy "Anonim" yozuvi yuboriladi (haqiqiy ism hech qachon ketmaydi) | `src/flows/guess.ts` `guessBody` |
| 3 | ~~Archa maxfiylik tanlovi~~ **YOPILDI (ARCHA.35)**: `POST /v1/trees` da ixtiyoriy `visibility`, `PUT /v1/trees/{id}/visibility` (`link` / `unlisted` / `closed`), `TREE_CLOSED`. Eski izoh: | UI da maxfiylik tanlovi yo'q; faqat nom + mavzu | `src/screens/Create.tsx` |
| 4 | **O'z savoli bilan archa**: API `{ body, options[4], correct }` ni qabul qiladi | UI yo'q, faqat bazadagi 10 ta savol (4 variantli); "javob turi" ko'p tanlovdan boshqasi API da yo'q | `src/flows/draft.ts` (`Question`) + Create |
| 5 | **Hudud tanlash** (`PUT /v1/me` bor, lekin ekran 6 "davlat" hali yo'q) | Reyting "Hudud" bo'limi hudud berilmaguncha bo'sh/xato bo'lishi mumkin | `src/screens/Board.tsx` |
| 6 | **Hikoya (story) uchun rasm/video URL** | `VITE_STORY_MEDIA_URL` bo'lmasa "Hikoyada ulashish" tugmasi yashirin | `src/config.ts`, `src/flows/share.ts` |
| 7 | **To'lovdan keyin ball** ledger/bot webhook orqali kechikib tushadi; Mini App uchun "kutilmoqda" holatida qayta so'rash marshruti/signal yo'q | to'lovdan keyin balansni bir marta qayta so'raydi | `src/screens/Store.tsx` |
| 8 | **Savollar tili**: `lang` faqat `uz`/`ru`/`en` | `kk`, `tg` tanlanganda `uz` savollari so'raladi | `src/screens/Create.tsx` |
| 9 | **Bot username** build vaqtida (`VITE_BOT_USERNAME`) | bo'lmasa ulashish bo'limi chiqmaydi (noto'g'ri havola bermaydi) | `src/config.ts` |
| 10 | **Savol banki**: mavzu bo'yicha 10 tadan kam savol qaytsa Mini App "texnik ishlar" ko'rsatadi | — | `src/screens/Create.tsx` |
| 11 | **Shar tafsiloti (ornament sheet, Stitch 20)**: do'stning savol-savol javoblari (to'g'ri/noto'g'ri), "necha soat oldin osdi", "tilak qoldirdi" | `GET /v1/trees/me` faqat `displayName`, `score`, `slot` beradi; sheet ismni, ballni va halqa-foizni ko'rsatadi, qator-qator javoblar yo'q | `src/screens/Home.tsx` (Sheet), kerak: ornament tafsiloti endpoint'i |
| 12 | **Reyting/natija ekranlari uchun**: daraja ("Oltin do'st"), seriya x6, `+90 ball`, "3-o'rin" (Stitch 21, 25, 27) | `POST /v1/trees/{id}/guess` `level`, `guessCount` qaytaradi; seriya/ball/o'rin yo'q, shuning uchun natija ekrani faqat ball + kubok + konfetti | `src/screens/Guess.tsx` |
