#!/usr/bin/env bash
#
# Set up the worker on a fresh Ubuntu box. Run it as root on the server:
#
#   ssh root@<ip> 'bash -s' < scripts/worker-server.sh
#
# Then put the secrets in /etc/truckmates.env and start it. The script does
# not take them as arguments on purpose: an argument ends up in the shell
# history of two machines and in the process list of one.
#
# What it installs: Node, pnpm, the repository, and a systemd service that
# starts on boot and restarts if the worker falls over. Nothing else — this
# box has one job.
#
# Why there is a box at all: the worker waits. It watches a queue all day and
# acts when something happens — a POD arrives and an invoice drafts itself,
# Monday comes and the settlements build, a phone reports a position and a
# stop closes. Vercel runs responses, not programs, so a thing that waits
# cannot live there.
set -euo pipefail

REPO="${REPO:-https://github.com/IBR0521/TMV2.git}"
BRANCH="${BRANCH:-main}"
HOME_DIR=/opt/truckmates
ENV_FILE=/etc/truckmates.env

echo "==> Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git ca-certificates >/dev/null

# Corepack fetches the pnpm version package.json names; never stop to ask.
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

echo "==> Node"
if ! command -v node >/dev/null || [ "$(node -v | cut -c2-3)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
corepack enable
node -v

echo "==> The code"
if [ -d "$HOME_DIR/.git" ]; then
  git -C "$HOME_DIR" fetch --quiet origin "$BRANCH"
  git -C "$HOME_DIR" reset --hard --quiet "origin/$BRANCH"
else
  git clone --quiet --branch "$BRANCH" --depth 50 "$REPO" "$HOME_DIR"
fi
cd "$HOME_DIR"
pnpm install --frozen-lockfile --silent

echo "==> A user that owns nothing else"
id -u truckmates >/dev/null 2>&1 || useradd --system --home "$HOME_DIR" --shell /usr/sbin/nologin truckmates
chown -R truckmates:truckmates "$HOME_DIR"

echo "==> Somewhere for the secrets"
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<'ENVFILE'
# The worker's environment. Root-only; nothing here belongs in the repository
# or on Vercel.
#
# The two that matter most are the ones the website deliberately does not
# have: the service-role key bypasses every tenant wall, and DATABASE_URL is
# the job queue. Keeping them here, on the one machine that needs them, is
# the whole reason this box exists separately.

# Supabase. DATABASE_URL is the queue: use the session pooler (port 5432),
# the same value as in .env.production.local. Not the transaction pooler on
# 6543 — the job runner listens for new jobs and prepares statements, and
# that mode allows neither.
NEXT_PUBLIC_SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=

# Where the app lives, for links inside emails and notifications.
NEXT_PUBLIC_APP_URL=https://www.truckmates-logistic.com

# Reading documents. Empty means the stand-in reader, which invents a draft
# and says so on every screen that shows one.
ANTHROPIC_API_KEY=

# Email. Empty means the stand-in sender, which sends nothing and writes that
# on the record rather than letting anybody believe a bill went out.
RESEND_API_KEY=
RESEND_FROM=TruckMates <noreply@truckmates-logistic.com>

# Alerts to a driver's phone. The public half is also on Vercel; the private
# half is only ever here.
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:noreply@truckmates-logistic.com

# Push to the installed Android app. The whole service-account JSON on one
# line. Empty means the Android app gets no notifications; browsers still do.
FCM_SERVICE_ACCOUNT=
ENVFILE
  chmod 600 "$ENV_FILE"
  echo "    made $ENV_FILE — fill it in before starting"
else
  echo "    $ENV_FILE is already there, left alone"
fi

echo "==> The service"
cat > /etc/systemd/system/truckmates-worker.service <<UNIT
[Unit]
Description=TruckMates worker
Documentation=https://github.com/IBR0521/TMV2
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=truckmates
WorkingDirectory=$HOME_DIR
EnvironmentFile=$ENV_FILE
Environment=COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ExecStart=/usr/bin/env pnpm worker

# It waits for work, so it should always be waiting. Ten seconds between
# tries, so a database that is briefly unreachable does not become a restart
# loop that hides the reason.
Restart=always
RestartSec=10

# The box has one job, so the service gets nothing it does not need.
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$HOME_DIR

StandardOutput=journal
StandardError=journal
SyslogIdentifier=truckmates-worker

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable truckmates-worker >/dev/null

# Run again to update: the new code takes over at once.
if systemctl is-active --quiet truckmates-worker; then
  systemctl restart truckmates-worker
  echo "    restarted on the new code"
fi

cat <<'DONE'

==> Installed.

Next, on this box:

  nano /etc/truckmates.env          fill in the blanks
  systemctl start truckmates-worker
  systemctl status truckmates-worker
  journalctl -u truckmates-worker -f

To update it later, run this script again: it pulls the branch, reinstalls,
restarts the worker and leaves /etc/truckmates.env alone.
DONE
