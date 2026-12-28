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

# Install + enable the vhost. Certbot edits the installed file in place to
# add the TLS block, so NEVER overwrite it wholesale on deploy — that would
# delete the 443 block on every auto-deploy. Install fresh only if missing;
# otherwise sync just the upstream port from the repo conf.
INSTALLED="/etc/nginx/sites-available/$VHOST"
if [ ! -f "$INSTALLED" ]; then
    cp "$APP_DIR/nginx/$DOMAIN.conf" "$INSTALLED"
else
    REPO_PORT=$(grep -oE 'server 127\.0\.0\.1:[0-9]+' "$APP_DIR/nginx/$DOMAIN.conf" | head -1 | grep -oE '[0-9]+$')
    if [ -n "$REPO_PORT" ]; then
        # Range-limited to the mijo_web upstream block ONLY. A plain
        # substitution also rewrites mijo_api (5000 -> web port), looping
        # /api/* into the Next app whose rewrites send it back to nginx.
        sed -i -E "/upstream mijo_web \{/,/\}/ s/server 127\\.0\\.0\\.1:[0-9]+;/server 127.0.0.1:${REPO_PORT};/" "$INSTALLED"
    fi
fi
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
