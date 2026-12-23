# Security

## Reporting a vulnerability

Please report security issues privately — do not open a public issue.

- Telegram: send `/security <your message>` to the bot [@tauappall_bot](https://t.me/tauappall_bot) — it is forwarded to the administrators, or
- use the contact address in the privacy policy of the service (`/privacy`).

Include what you found, how to reproduce it, and what data or accounts could be affected. We aim to answer within a few days. Please do not access other people's data, do not run automated scans against production, and give us reasonable time to fix the issue before disclosing it.

## What is in place

- No credentials in the repository: all secrets are environment variables (see `.env.example`).
- Telegram `initData` is validated on every request; sessions outside Telegram are HMAC-signed tokens.
- Webhooks are authenticated (Telegram secret token, Meta `X-Hub-Signature-256`, `CRON_SECRET`); checks are constant-time and fail closed.
- Supabase: Row Level Security on every table with no policies — the database is reachable only from the server; privileged SQL functions are not executable by the public API roles.
- Uploads are authenticated, size-limited and checked by file signature; user-supplied URLs are fetched with SSRF protection (`lib/safe-fetch.ts`).
- Phone numbers are shown only with the owner's consent; users can delete their account themselves.

## If a secret leaks

Rotate it at the provider first (BotFather, Supabase, Anthropic, Google Cloud, Meta), then update the value in the hosting environment and redeploy. Removing the secret from the code or the commit history is not enough.

---

## Безопасность (кратко по-русски)

Нашли уязвимость — отправьте боту [@tauappall_bot](https://t.me/tauappall_bot) команду `/security текст` (сообщение уйдёт администраторам) или напишите на адрес из политики конфиденциальности (`/privacy`); не публикуйте её открыто. Ключей и паролей в репозитории нет: все они хранятся в настройках хостинга. Если ключ где-то засветился, его нужно сразу перевыпустить у того, кто его выдал, и обновить в настройках — удалить из кода недостаточно.
