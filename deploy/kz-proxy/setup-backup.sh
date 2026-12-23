#!/usr/bin/env bash
# TauAppAll — ежедневные резервные копии базы и фото на сервер в Казахстане.
# На бесплатном тарифе Supabase сам копии не хранит — делаем их здесь.
#
# Что делает (Ubuntu 22.04 / 24.04, запуск от root):
#   1) ставит pg_dump 17 (под версию базы Supabase);
#   2) спрашивает строку подключения к базе (вводится скрыто, хранится только на этом сервере, доступ — только root);
#   3) каждую ночь в 02:30 по Алматы: копия базы (схема public — все данные приложения) + новые фото из хранилища;
#   4) хранит копии базы 30 дней, фото — все (они не меняются).
# Повторный запуск безопасен: можно заменить строку подключения.

set -euo pipefail

DIR="/var/backups/tauappall"
ENV_FILE="/etc/tauappall-backup.env"
BIN="/usr/local/bin/tauappall-backup"
PHOTOS_BASE="https://YOUR-PROJECT.supabase.co/storage/v1/object/public/photos"

say() { printf '\n\033[1;32m== %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m!! %s\033[0m\n' "$*"; exit 1; }
[ "$(id -u)" = 0 ] || fail "Запустите от root."

say "1/4 Ставлю pg_dump 17"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -q
apt-get install -y -q postgresql-common curl ca-certificates
if ! command -v /usr/lib/postgresql/17/bin/pg_dump >/dev/null 2>&1; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  apt-get install -y -q postgresql-client-17
fi
/usr/lib/postgresql/17/bin/pg_dump --version

say "2/4 Подключение к базе"
if [ -f "$ENV_FILE" ]; then
  read -r -p "Строка подключения уже сохранена. Заменить? (y/N): " ANS < /dev/tty || true
else
  ANS="y"
fi
if [ "${ANS:-N}" = "y" ] || [ "${ANS:-N}" = "Y" ]; then
  echo "Supabase → ваш проект → кнопка Connect → «Session pooler» → скопируйте строку (URI)"
  echo "и замените в ней [YOUR-PASSWORD] на пароль базы. Ввод не отображается."
  read -r -s -p "Строка подключения: " PGURL < /dev/tty; echo
  case "$PGURL" in postgres://*|postgresql://*) ;; *) fail "Строка должна начинаться с postgresql://";; esac
  case "$PGURL" in *YOUR-PASSWORD*) fail "Вы не заменили [YOUR-PASSWORD] на пароль базы.";; esac
  umask 077
  printf 'PGURL=%q\n' "$PGURL" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi
# shellcheck disable=SC1090
. "$ENV_FILE"
/usr/lib/postgresql/17/bin/psql "$PGURL" -At -c "select 'Подключение работает, пользователей: ' || count(*) from public.users" \
  || fail "Не удалось подключиться. Проверьте строку и пароль и запустите снова: bash /root/setup-backup.sh"

say "3/4 Создаю ежедневную копию"
mkdir -p "$DIR/db" "$DIR/photos"
chmod 700 "$DIR"
cat > "$BIN" <<'BACKUP'
#!/usr/bin/env bash
# Резервная копия TauAppAll: база (public) + новые фото. Запускается каждую ночь из /etc/cron.d/tauappall-backup.
set -uo pipefail
. /etc/tauappall-backup.env
DIR="/var/backups/tauappall"
PHOTOS_BASE="__PHOTOS_BASE__"
PG="/usr/lib/postgresql/17/bin"
STAMP="$(date -u +%Y-%m-%d_%H%M)"
echo "[$(date -u '+%F %T')] старт"

# База: только схема public — все таблицы приложения. Формат custom — для pg_restore.
if "$PG/pg_dump" "$PGURL" --schema=public --no-owner --no-privileges -Fc -f "$DIR/db/tauappall-$STAMP.dump.part"; then
  mv "$DIR/db/tauappall-$STAMP.dump.part" "$DIR/db/tauappall-$STAMP.dump"
  echo "база: $(du -h "$DIR/db/tauappall-$STAMP.dump" | cut -f1)"
else
  rm -f "$DIR/db/tauappall-$STAMP.dump.part"
  echo "ОШИБКА: копия базы не сделана"
fi
# Копии базы старше 30 дней удаляем
find "$DIR/db" -name 'tauappall-*.dump' -mtime +30 -delete

# Фото: скачиваем только новые (имена уникальные, файлы не меняются)
NEW=0
while IFS= read -r name; do
  [ -n "$name" ] || continue
  case "$name" in *..*) continue;; esac
  if [ ! -s "$DIR/photos/$name" ]; then
    mkdir -p "$(dirname "$DIR/photos/$name")"
    if curl -sf --max-time 60 -o "$DIR/photos/$name.part" "$PHOTOS_BASE/$name"; then
      mv "$DIR/photos/$name.part" "$DIR/photos/$name"; NEW=$((NEW+1))
    else
      rm -f "$DIR/photos/$name.part"
    fi
  fi
done < <("$PG/psql" "$PGURL" -At -c "select name from storage.objects where bucket_id = 'photos' order by created_at")
echo "фото: новых $NEW, всего $(find "$DIR/photos" -type f | wc -l), $(du -sh "$DIR/photos" | cut -f1)"
echo "[$(date -u '+%F %T')] готово"
BACKUP
sed -i "s#__PHOTOS_BASE__#$PHOTOS_BASE#" "$BIN"
chmod 700 "$BIN"

# 21:30 UTC = 02:30 по Алматы
cat > /etc/cron.d/tauappall-backup <<CRON
30 21 * * * root $BIN >> /var/log/tauappall-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/tauappall-backup

say "4/4 Первая копия прямо сейчас"
"$BIN" | tee -a /var/log/tauappall-backup.log
echo
ls -lh "$DIR/db" | tail -n 3
echo
echo "✅ Готово. Копии: $DIR (база — 30 дней, фото — все). Журнал: /var/log/tauappall-backup.log"
echo "   Следующая копия — каждую ночь в 02:30 по Алматы."
