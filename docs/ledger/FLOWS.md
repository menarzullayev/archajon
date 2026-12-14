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
