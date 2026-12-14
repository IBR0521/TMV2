#!/usr/bin/env bash
#
# Run the worker on this laptop, against the live site.
#
#   pnpm worker:live:migrate   once, to install the job queue schema
#   pnpm worker:live           and then this, to run it
#
# A stop-gap with its eyes open. The worker is the half of TruckMates that
# waits: it watches a queue and acts when something happens — a POD arrives
# and an invoice drafts itself, Monday comes and the settlements build, a
# phone reports a position and a stop closes. None of that happens while it
# is not running, and a laptop that sleeps is a laptop that is not running.
#
# Fine while the owner is the only person using the live site. Not fine the
# day a carrier is, because a dispatcher watching a board that quietly
# stopped updating is worse off than one who can see it is down. By then it
# belongs on a server: scripts/worker-server.sh does that in one command.
#
# The credentials come from .env.production.local, which is kept apart from
# .env.local on purpose — that one points at the local stack and the test
# suites read it, and production credentials in there would mean the RLS
# tests creating and deleting carriers in the real database.
set -euo pipefail

cd "$(dirname "$0")/.."

ENV_FILE=.env.production.local

if [ ! -f "$ENV_FILE" ]; then
  echo "No $ENV_FILE. It holds the live database and keys, and is never committed." >&2
  exit 1
fi

# Exported before pnpm runs, because dotenv does not overwrite a variable
# that is already set — so these win over .env.local without touching it.
set -a
# shellcheck disable=SC1090
. "./$ENV_FILE"
set +a

case "${1:-run}" in
  migrate)
    echo "Installing the job queue schema in the live database."
    exec pnpm worker:migrate
    ;;
  run)
    # Not 8081, which is the port the end-to-end suite looks at to decide
    # whether a worker is already running. This one is pointed at the live
    # database, so Playwright reusing it means every local test uploads a rate
    # con that nothing local ever processes — the tests then fail in a way
    # that looks like a bug in whatever was just changed. Cost an hour twice
    # in one evening before anybody noticed the port was the whole story.
    export WORKER_HEALTH_PORT="${WORKER_HEALTH_PORT:-8082}"

    echo "Worker → ${NEXT_PUBLIC_SUPABASE_URL}"
    echo "Reading documents: $([ -n "${ANTHROPIC_API_KEY:-}" ] && echo "the real reader" || echo "the stand-in")"
    echo "Email:             $([ -n "${RESEND_API_KEY:-}" ] && echo "Resend" || echo "the stand-in")"
    echo
    echo "This is the live site. Closing this window stops every automatic step."
    echo "Health on ${WORKER_HEALTH_PORT}, so the test suite starts its own worker."
    echo
    exec pnpm worker
    ;;
  *)
    echo "usage: $0 [run|migrate]" >&2
    exit 1
    ;;
esac
