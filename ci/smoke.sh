#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${IMAGE_TAG:?Supply the full Git commit SHA}"
[[ "$IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]] || exit 2
random_hex() { node -p 'require("node:crypto").randomBytes(32).toString("hex")'; }
project="smartlogixci-$(random_hex | cut -c1-16)"
override=$(mktemp)
unset SIGNALR_ENDPOINT SIGNALR_KEY SERVICE_BUS_CONNECTION SERVICE_BUS_QUEUE
unset COMMUNICATION_CONNECTION EMAIL_SENDER ENABLE_NOTIFICATION_EMAIL BLOB_CONNECTION BLOB_CONTAINER
unset AZURE_MAPS_KEY APPLICATIONINSIGHTS_CONNECTION_STRING PACKING_TIMER_MODE PACKING_TIMER_SECRET
export DB_NAME=logitrack_test DB_USER=ci_user FRONTEND_PORT=0
DB_PASSWORD=$(random_hex)
MYSQL_ROOT_PASSWORD=$(random_hex)
JWT_SECRET=$(random_hex)
export DB_PASSWORD MYSQL_ROOT_PASSWORD JWT_SECRET
cat > "$override" <<EOF
services:
  backend:
    image: smartlogix-api:$IMAGE_TAG
  frontend:
    image: smartlogix-web:$IMAGE_TAG
EOF
# Use only the checked-in Compose file, never a developer override or .env.
compose() {
  docker compose --env-file /dev/null -p "$project" -f docker-compose.yml -f "$override" "$@"
}
cleanup() {
  compose down --volumes --timeout 10 || echo "Check leftover CI project $project" >&2
  rm -f "$override"
}
trap cleanup EXIT
compose config --quiet
compose up -d --no-build --wait --wait-timeout 210
for attempt in {1..15}; do
  if compose exec -T frontend wget -qO /dev/null http://127.0.0.1/ &&
     compose exec -T frontend wget -qO /dev/null http://127.0.0.1/ready; then
    echo "Frontend and proxied API ready for $IMAGE_TAG"
    exit 0
  fi
  sleep 2
done
compose ps
exit 1
