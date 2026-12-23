#!/usr/bin/env bash
# TauAppAll — казахстанский сервер для домена tauappall.kz.
# Посетитель открывает https://tauappall.kz → этот сервер (IP в Казахстане) → сайт на Vercel.
# Код и база остаются на Vercel и Supabase, сервер только пропускает запросы.
#
# Что делает скрипт (Ubuntu 22.04 / 24.04, запуск от root):
#   1) ставит nginx, certbot (бесплатный HTTPS Let's Encrypt), файрвол и автообновления безопасности;
#   2) проверяет, что tauappall.kz (и www) уже указывают на этот сервер;
#   3) получает сертификат HTTPS и включает пересылку на Vercel;
#   4) проверяет, что сайт открывается.
# Запускать можно сколько угодно раз — повторный запуск ничего не ломает.
# Получая сертификат, скрипт принимает условия Let's Encrypt от имени владельца домена.

set -euo pipefail

DOMAIN="tauappall.kz"
WWW="www.tauappall.kz"
UPSTREAM="tauappall-t8g5.vercel.app"   # адрес сайта на Vercel
EMAIL="admin@example.com"  # сюда Let's Encrypt напишет, если с сертификатом что-то не так
SITE="/etc/nginx/sites-available/tauappall"
WEBROOT="/var/www/html"

say() { printf '\n\033[1;32m== %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m!! %s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" = 0 ] || fail "Запустите от root (или через sudo)."

say "1/5 Устанавливаю nginx, certbot и файрвол (1–3 минуты)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -q
apt-get install -y -q nginx certbot ufw unattended-upgrades curl dnsutils
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
mkdir -p "$WEBROOT"

say "2/5 Файрвол: открыты только SSH, 80 и 443"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
ufw status | head -n 8

say "3/5 Проверяю, куда указывает домен"
MYIP="$(curl -4 -s --max-time 10 https://api.ipify.org || true)"
[ -n "$MYIP" ] || MYIP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')"
A_MAIN="$(dig +short A "$DOMAIN" @1.1.1.1 | tail -n1)"
A_WWW="$(dig +short A "$WWW" @1.1.1.1 | tail -n1)"
echo "IP этого сервера:       ${MYIP:-не определён}"
echo "$DOMAIN указывает на:    ${A_MAIN:-ничего}"
echo "$WWW указывает на: ${A_WWW:-ничего}"

NAMES=("$DOMAIN")
[ "$A_WWW" = "$MYIP" ] && NAMES+=("$WWW")

# Пока сертификата нет — простой сайт на 80 порту: его проверит Let's Encrypt
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  cat > "$SITE" <<NGINX
server {
    listen 80;
    server_name $DOMAIN $WWW;
    location /.well-known/acme-challenge/ { root $WEBROOT; }
    location / { default_type 'text/plain; charset=utf-8'; return 200 'TauAppAll: сервер настраивается'; }
}
NGINX
  ln -sf "$SITE" /etc/nginx/sites-enabled/tauappall
  rm -f /etc/nginx/sites-enabled/default
  nginx -t && systemctl reload nginx
fi

if [ "$A_MAIN" != "$MYIP" ]; then
  fail "Домен $DOMAIN пока не указывает на этот сервер ($MYIP).
   В панели ps.kz → домен → DNS добавьте A-записи: @ → $MYIP и www → $MYIP.
   Обновление DNS занимает от 15 минут до нескольких часов. Потом запустите снова:  bash /root/setup-proxy.sh"
fi
[ "${#NAMES[@]}" -eq 2 ] || echo "Внимание: $WWW ещё не указывает на этот сервер — пока настраиваю только $DOMAIN. Запустите скрипт ещё раз позже."

say "4/5 Получаю сертификат HTTPS для: ${NAMES[*]}"
CERT_ARGS=()
for n in "${NAMES[@]}"; do CERT_ARGS+=(-d "$n"); done
certbot certonly --webroot -w "$WEBROOT" "${CERT_ARGS[@]}" --cert-name "$DOMAIN" \
  --email "$EMAIL" --agree-tos --non-interactive --expand --keep-until-expiring \
  --deploy-hook "systemctl reload nginx"

SSL="ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;"

WWW_BLOCK=""
if [ "${#NAMES[@]}" -eq 2 ]; then
  WWW_BLOCK="server {
    listen 443 ssl http2;
    server_name $WWW;
    $SSL
    return 301 https://$DOMAIN\$request_uri;
}"
fi

cat > "$SITE" <<NGINX
# TauAppAll: https://$DOMAIN → https://$UPSTREAM (Vercel). Создано setup-proxy.sh.
map \$http_upgrade \$tau_connection {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name $DOMAIN $WWW;
    location /.well-known/acme-challenge/ { root $WEBROOT; }
    location / { return 301 https://$DOMAIN\$request_uri; }
}

$WWW_BLOCK

server {
    listen 443 ssl http2;
    server_name $DOMAIN;
    $SSL
    add_header Strict-Transport-Security "max-age=86400" always;

    client_max_body_size 10m;          # фото до 4 МБ + запас
    resolver 1.1.1.1 8.8.8.8 valid=300s ipv6=off;
    resolver_timeout 5s;
    set \$tau_upstream $UPSTREAM;      # адрес Vercel перепроверяется каждые 5 минут

    location / {
        proxy_pass https://\$tau_upstream;
        proxy_http_version 1.1;
        proxy_ssl_server_name on;
        proxy_ssl_name \$tau_upstream;
        proxy_set_header Host \$tau_upstream;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$tau_connection;
        proxy_connect_timeout 10s;
        proxy_send_timeout 90s;
        proxy_read_timeout 90s;        # бот разбирает фото panic до 60 секунд
        proxy_redirect https://$UPSTREAM/ https://$DOMAIN/;
    }
}
NGINX

ln -sf "$SITE" /etc/nginx/sites-enabled/tauappall
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

say "5/5 Проверяю сайт"
sleep 2
CODE="$(curl -s -o /tmp/tau_version.json -w '%{http_code}' --max-time 20 "https://$DOMAIN/api/version" || true)"
if [ "$CODE" = "200" ]; then
  echo "✅ https://$DOMAIN работает. Версия: $(cat /tmp/tau_version.json)"
  echo "Сертификат продлевается сам (certbot.timer):"; systemctl list-timers certbot.timer --no-pager | head -n 3 || true
  echo
  echo "Дальше: Vercel → APP_URL = https://$DOMAIN → Redeploy → откройте https://$DOMAIN/api/setup?key=ВАШ_BOT_WEBHOOK_SECRET"
else
  fail "Сайт ответил кодом ${CODE:-нет ответа}. Пришлите этот вывод в чат — разберёмся."
fi
