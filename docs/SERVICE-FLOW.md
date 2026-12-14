# Servislar va ma'lumot oqimi

```mermaid
flowchart LR
  TG[Telegram] -->|"webhook + secret"| BOT
  MA["Mini App (Telegram ichida)"] -->|"initData -> Bearer"| API
  subgraph HOST[Server: 127.0.0.1, supervisord]
    BOT[services/bot :8032\nschema bot]
    API[services/api :8030\nschema core]
    LED[services/ledger :8031\nschema ledger]
    WRK[services/worker :8033\nschema jobs]
  end
  subgraph PG[PostgreSQL 18 :5993]
    BDB[(bot)]
    CDB[(core)]
    LDB[(ledger)]
    JDB[(jobs)]
  end
  BOT --- BDB
  API --- CDB
  LED --- LDB
  WRK --- JDB
  BOT -->|"HMAC HTTP: pre-checkout, paid"| LED
  API -->|"HMAC HTTP: referrals, entries"| LED
  BOT -->|"HMAC HTTP: tree summary"| API
  API -.->|"job so'rovi: jobs'ga yozish yoki HTTP, ochiq qaror"| WRK
  API -. "outbox: user.registered, tree.created, guess.submitted" .-> BOT
  LED -. "outbox: points.changed, payment.paid" .-> BOT
  WRK -. "outbox: job.finished" .-> BOT
  BOT -->|POST /internal/notify| TG
  WRK -->|HTTPS| AI[OpenAI / Gemini / Veo]
  LED -->|refundStarPayment| TG
  WRK --> MEDIA[(media fayllar\n~/apps/archajon/media)]
  API -. "outbox: user.deletion_requested, user.deleted" .-> WRK
  WRK -->|"process_deletion, erase_user_files"| CDB
  API -->|"request_export, export_user_data"| CDB
  API -->|"get_config: region > til > global"| CDB
  BOT -->|"anonymize_user"| BDB
```

Qoida: punktir chiziq = outbox hodisalari (asinxron, idempotent iste'molchi); to'liq chiziq = imzolangan ichki HTTP.
Ochiq nuqta: outbox iste'molchisi hali yozilmagan (hodisalar yoziladi, o'qilmaydi), API->worker so'rov yo'li tanlanmagan; o'chirish/eksport oqimi sxemada tayyor, servislar hali ishlatmaydi.
