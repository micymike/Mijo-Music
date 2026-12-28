#!/usr/bin/env bash
# deploy-pull.sh - Auto-deploy script for MiJo Music
# Runs on VPS via systemd timer. Pulls latest code, rebuilds containers, restarts services.
set -euo pipefail

# One deploy at a time: the 3-minute timer must not overlap a manual run.
exec 9>/var/lock/mijo-deploy.lock 2>/dev/null || exec 9>/tmp/mijo-deploy.lock
if ! flock -n 9; then
    echo "[$(date -Is)] Deploy: another deploy is already running, skipping."
    exit 0
fi

REPO_DIR="/root/mijo"
APP_DIR="/root/mijo/server"
BRANCH="main"

cd "$APP_DIR"

echo "[$(date -Is)] Deploy: starting pull from origin/$BRANCH"

# Pull latest code
git fetch origin "$BRANCH"
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse "origin/$BRANCH")

if [ "$LOCAL" != "$REMOTE" ]; then
    # The VPS checkout is disposable: never edit tracked files on the server,
    # they are discarded here. (.env is untracked and survives.)
    git reset --hard "origin/$BRANCH"
    echo "[$(date -Is)] Deploy: updated to $(git rev-parse --short HEAD)"
    DEPLOY_NEEDED=1
else
    echo "[$(date -Is)] Deploy: code already up to date ($LOCAL)"
    DEPLOY_NEEDED=0
fi

if [ "$DEPLOY_NEEDED" -eq 0 ]; then
    echo "[$(date -Is)] Deploy: no application changes to publish."
    exit 0
fi

# Rebuild Docker images
echo "[$(date -Is)] Deploy: building Docker images..."
docker compose build

# Restart services
echo "[$(date -Is)] Deploy: restarting services..."
docker compose up -d --force-recreate

# Publish the web client (runs in a subshell and must never fail the deploy —
# web issues are reported as warnings only). Shared logic lives in publish-web.sh.
publish_web() {
    bash "$APP_DIR/deploy/publish-web.sh"
}

# Wait for health checks
echo "[$(date -Is)] Deploy: waiting for health checks..."
for i in $(seq 1 30); do
    if curl -sf http://127.0.0.1:5000/api/health > /dev/null 2>&1 \
        && curl -sf http://127.0.0.1:3000/ > /dev/null 2>&1; then
        echo "[$(date -Is)] Deploy: services are healthy!"
        docker image prune -f > /dev/null 2>&1 || true
        (publish_web) || echo "[$(date -Is)] Web: WARNING - web publish failed (services unaffected)."
        exit 0
    fi
    sleep 2
done

echo "[$(date -Is)] Deploy: WARNING - health checks did not pass within 60s"
docker compose logs --tail=50
exit 1
