#!/bin/sh
# Start-up for the image. Our hosted service (deploy/compose.yaml) sets every value itself, so this only
# runs the command. With SELF_HOST=true (compose.yaml in the repository root) it fills in what a first
# start needs, so that `docker compose up -d` works with no configuration:
# secrets are generated once and kept in the /data volume.
set -eu
if [ "${SELF_HOST:-}" = "true" ]; then
  umask 077
  # secret NAME LENGTH-IN-BYTES: the environment wins, then the stored file, then a new random value.
  secret() {
    eval "now=\${$1:-}"
    if [ -z "$now" ]; then
      if [ ! -s "/data/$1" ]; then
        node -e "process.stdout.write(require('crypto').randomBytes($2).toString('$3'))" > "/data/$1.new"
        mv "/data/$1.new" "/data/$1"
      fi
      now=$(cat "/data/$1")
    fi
    export "$1=$now"
  }
  secret BETTER_AUTH_SECRET 32 hex
  secret SECRETS_KEY 32 base64
  if [ "${SIGNUP_CLOSED:-}" = "true" ]; then SIGNUP_INVITE_CODE=''; export SIGNUP_INVITE_CODE
  else secret SIGNUP_INVITE_CODE 6 hex; fi
  # Browsers keep a "secure" cookie only over HTTPS.
  if [ -z "${COOKIE_SECURE:-}" ]; then
    case "${PUBLIC_APP_URL:-}" in https://*) COOKIE_SECURE=true ;; *) COOKIE_SECURE=false ;; esac
    export COOKIE_SECURE
  fi
  case "$*" in *apps/api/*)
    echo "BimbelDesk: open ${PUBLIC_APP_URL:-the app}/daftar"
    [ -z "$SIGNUP_INVITE_CODE" ] && echo "Sign-up is closed." || echo "Invite code for sign-up: $SIGNUP_INVITE_CODE" ;;
  esac
fi
exec "$@"
