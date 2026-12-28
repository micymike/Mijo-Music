#!/usr/bin/env bash
# publish-web.sh - Rebuild the Next.js web client container and restart it.
# Can be run manually (sudo bash deploy/publish-web.sh), from setup-vps.sh, or
# from deploy-pull.sh on every auto-deploy. Never touches the API container.
set -euo pipefail

APP_DIR="/root/mijo/server"
DOMAIN="mijo.semestra.co.ke"
VHOST="$DOMAIN"

echo "[$(date -Is)] Web: rebuilding web client container..."
cd "$APP_DIR"

# The client bakes NEXT_PUBLIC_API_URL into the bundle at build time, so the
# server .env has to carry it. Fail loudly rather than shipping a bundle
# pointed at a placeholder or missing backend.
if [ ! -f "$APP_DIR/.env" ]; then
    echo "[$(date -Is)] Web: ERROR - $APP_DIR/.env is missing."
    echo "  Copy deploy/.env.example to .env and fill in APP_URL."
    exit 1
fi

if ! grep -q "^APP_URL=https\?://..*" "$APP_DIR/.env"; then
    echo "[$(date -Is)] Web: ERROR - APP_URL is not set in $APP_DIR/.env"
    exit 1
fi

docker compose build web
docker compose up -d --force-recreate web

# Install + enable the vhost (idempotent; always refresh so upstream/port
# changes from the repo reach the running nginx on every deploy)
cp "$APP_DIR/nginx/$DOMAIN.conf" "/etc/nginx/sites-available/$VHOST"
ln -sf "/etc/nginx/sites-available/$VHOST" "/etc/nginx/sites-enabled/$VHOST"

echo "[$(date -Is)] Web: waiting for the client to answer..."
for i in $(seq 1 30); do
    if curl -sf http://127.0.0.1:3010/ > /dev/null 2>&1; then
        echo "[$(date -Is)] Web: published and healthy."
        nginx -t && systemctl reload nginx
        exit 0
    fi
    sleep 2
done

echo "[$(date -Is)] Web: ERROR - client did not answer within 60s"
docker compose logs --tail=50 web
exit 1
