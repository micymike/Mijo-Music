#!/usr/bin/env bash
# setup-vps.sh - One-time VPS bootstrap for MiJo Music
# Target: Ubuntu VPS (root user)
# Domain: mijo.semestra.co.ke (web + API on one origin)
set -euo pipefail

REPO_DIR="/root/mijo"
APP_DIR="/root/mijo/server"
DOMAIN="mijo.semestra.co.ke"
# SSH + a repo-scoped read-only deploy key (never an account key on a server).
# On the VPS: ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_mijo_ro -N "" then add the
# PUBLIC key at micymike/Mijo-Music -> Settings -> Deploy keys (read-only,
# "Allow write access" unchecked).
REPO_URL="git@github.com:micymike/Mijo-Music.git"

echo "=== MiJo Music VPS Setup ==="
echo "Repo dir: $REPO_DIR"
echo "App dir:  $APP_DIR"
echo "Domain:   $DOMAIN"
echo ""

# --- Step 1: Verify repo exists ---
if [ ! -d "$REPO_DIR/.git" ]; then
    echo "ERROR: Repository not found at $REPO_DIR"
    echo "Clone it first: git clone $REPO_URL $REPO_DIR"
    exit 1
fi
echo "[1/6] Repository found at $REPO_DIR"

# Scripts must be executable even if git did not preserve the bit (Windows clones).
chmod +x "$APP_DIR/deploy/"*.sh

# --- Step 2: Install Docker (if needed) ---
if ! command -v docker &> /dev/null; then
    echo "[2/6] Installing Docker..."
    curl -fsSL https://get.docker.com | sh
    echo "Docker installed."
else
    echo "[2/6] Docker already installed: $(docker --version)"
fi

# Verify Docker Compose (v2 plugin)
if ! docker compose version &> /dev/null; then
    echo "Installing Docker Compose plugin..."
    apt-get update && apt-get install -y docker-compose-plugin
fi

# --- Step 3: Install nginx + certbot ---
if ! command -v nginx &> /dev/null; then
    echo "[3/6] Installing nginx + certbot..."
    apt-get update && apt-get install -y nginx certbot python3-certbot-nginx
else
    echo "[3/6] nginx already installed"
fi

# --- Step 4: Configure nginx ---
echo "[4/6] Configuring nginx for $DOMAIN..."
cp "$APP_DIR/nginx/$DOMAIN.conf" "/etc/nginx/sites-available/$DOMAIN"
ln -sf "/etc/nginx/sites-available/$DOMAIN" "/etc/nginx/sites-enabled/$DOMAIN"
# Our catch-all default_server (444 for unknown hosts) replaces nginx's
# stock default site. Named vhosts for other apps on this VPS are untouched.
echo "Removing the stock nginx default site (named vhosts are unaffected)..."
rm -f /etc/nginx/sites-enabled/default

nginx -t && systemctl reload nginx

# --- Step 5: Set up .env ---
if [ ! -f "$APP_DIR/.env" ]; then
    echo "[5/6] Creating .env from template..."
    cp "$APP_DIR/deploy/.env.example" "$APP_DIR/.env"
    echo ""
    echo "  >>> EDIT $APP_DIR/.env with your production values <<<"
    echo "  >>> Then re-run this script to finish setup <<<"
    echo ""
    exit 0
else
    echo "[5/6] .env exists, building and starting services..."
fi

# --- Step 6: Build and start ---
echo "[6/6] Building and starting services..."
cd "$APP_DIR"
docker compose build
docker compose up -d

# Publish the web client now (non-fatal) so the domain never serves stale output.
echo ""
echo "=== Publishing web client ==="
(bash "$APP_DIR/deploy/publish-web.sh") || {
    echo "Web publish failed. Retry later with:"
    echo "  bash $APP_DIR/deploy/publish-web.sh"
}

# --- Step 7: TLS certificates ---
echo ""
echo "=== Requesting TLS certificate for $DOMAIN ==="
echo "(Only succeeds once DNS for $DOMAIN points at this server.)"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --email "admin@semestra.co.ke" || {
    echo "Certbot failed for $DOMAIN (DNS may not point here yet). Retry later with:"
    echo "  certbot --nginx -d $DOMAIN"
}

# --- Step 8: Install systemd auto-deploy timer ---
echo ""
echo "=== Installing auto-deploy systemd timer ==="
cp "$APP_DIR/deploy/mijo-deploy-pull.service" /etc/systemd/system/
cp "$APP_DIR/deploy/mijo-deploy-pull.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable mijo-deploy-pull.timer
systemctl start mijo-deploy-pull.timer

echo ""
echo "=== Setup complete! ==="
echo "Web:    https://$DOMAIN"
echo "Health: https://$DOMAIN/api/health"
echo ""
echo "Timer status: systemctl status mijo-deploy-pull.timer"
echo "Logs:         docker compose logs -f"
echo "Deploy logs:  journalctl -u mijo-deploy-pull.service -f"
