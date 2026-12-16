# BotFather: languages, commands and descriptions (docs only)

> **Superseded by ARCHA.65 (2026-12-16):** the menus, per-language command names, descriptions and the default menu button now live in `packages/shared/src/commands.ts` and `packages/shared/src/bot-profile.ts` and are applied by `services/bot/scripts/apply-profile.ts` (read back with getMy*). The lists below are the older hand-pasted draft.
Nothing here was sent to BotFather or the Bot API (no real calls). It is the list the owner pastes by hand, or a later setup script reads. Command names stay Latin in every language (Telegram requires `a-z0-9_`); only the descriptions are translated. Source of every description: the `help` text of `packages/shared/src/i18n/<lang>.ts` (one source).
## Languages
Telegram `language_code` values to register with `setMyCommands` / `setMyName` / `setMyDescription` / `setMyShortDescription`: `uz`, `ru`, `en`, `kk`, `tg`, `tr`, `ar`. A call without `language_code` is the default for every other language and should carry the Uzbek text (`uz`), the product's default.
`ar` is right to left: BotFather and the Telegram clients handle the direction themselves; do not add direction marks to the descriptions.

### uz: O'zbekcha

`setMyCommands` with `language_code: uz`:

```
start - archani ochish
archa - mening archam
top - reyting
karta - tabrik kartasi
video - video tabrik
maktub - tilaklar
qorbobo - guruhda o'yin
lang - til
paysupport - to'lov yordami
feedback - fikr bildirish
stop - bildirishnomalarni o'chirish
privacy - maxfiylik
```

### ru: Русский

`setMyCommands` with `language_code: ru`:

```
start - открыть ёлку
archa - моя ёлка
top - рейтинг
karta - открытка
video - видео
maktub - пожелания
qorbobo - игра в группе
lang - язык
paysupport - помощь по оплате
stop - выключить уведомления
privacy - приватность
```

### en: English

`setMyCommands` with `language_code: en`:

```
start - open the tree
archa - my tree
top - ranking
karta - greeting card
video - video greeting
maktub - wishes
qorbobo - group game
lang - language
paysupport - payment help
stop - turn notifications off
privacy - privacy
```

### kk: Қазақша

`setMyCommands` with `language_code: kk`:

```
start - шыршаны ашу
archa - менің шыршам
top - рейтинг
karta - құттықтау открыткасы
video - бейне құттықтау
maktub - тілектер
qorbobo - топтағы ойын
lang - тіл
paysupport - төлем бойынша көмек
stop - хабарландыруларды өшіру
privacy - құпиялылық
```

### tg: Тоҷикӣ

`setMyCommands` with `language_code: tg`:

```
start - кушодани арча
archa - арчаи ман
top - рейтинг
karta - откритка
video - табрики видеоӣ
maktub - орзуҳо
qorbobo - бозӣ дар гурӯҳ
lang - забон
paysupport - кумак оид ба пардохт
stop - хомӯш кардани огоҳиҳо
privacy - махфият
```

### tr: Türkçe

`setMyCommands` with `language_code: tr`:

```
start - ağacı aç
archa - ağacım
top - sıralama
karta - tebrik kartı
video - video tebrik
maktub - dilekler
qorbobo - grup oyunu
lang - dil
paysupport - ödeme yardımı
stop - bildirimleri kapat
privacy - gizlilik
```

### ar: العربية

`setMyCommands` with `language_code: ar`:

```
start - فتح الشجرة
archa - شجرتي
top - الترتيب
karta - بطاقة تهنئة
video - فيديو تهنئة
maktub - الأمنيات
qorbobo - لعبة جماعية
lang - اللغة
paysupport - مساعدة الدفع
stop - إيقاف الإشعارات
privacy - الخصوصية
```

## Checks

- `packages/shared/test/i18n.test.ts` keeps the same `/commands` in every language's `help`, so this list cannot drift in command names.
- Command description limit: 3-256 characters; command name 1-32 characters of `a-z0-9_`.
