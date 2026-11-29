#!/usr/bin/env bash
# ==============================================================================
# Villa Layla — Self-Healing Healthcheck & Telegram Alert Monitor
# Location: /opt/villa-laila/scripts/healthcheck-direct.sh
# Cron:     */10 * * * * /opt/villa-laila/scripts/healthcheck-direct.sh >> /var/log/vl-healthcheck.log 2>&1
# ==============================================================================

set -u

APP_DIR="/opt/villa-laila"
ENV_FILE="${APP_DIR}/.env"
STATE_FILE="/tmp/villa_layla_health_state"
COOLDOWN_SEC=1800 # 30 minutes cooldown between repeated alerts of the same issue

cd "$APP_DIR" || exit 1

# Load environment variables safely (extract ADMIN_BOT_TOKEN)
if [ -f "$ENV_FILE" ]; then
  ADMIN_BOT_TOKEN=$(grep -E '^ADMIN_BOT_TOKEN=' "$ENV_FILE" | tail -n 1 | cut -d '=' -f2- | tr -d '\r"'"'")
else
  ADMIN_BOT_TOKEN=""
fi

# Fallback: read token and chat_ids from PostgreSQL settings table if not in .env
DB_CONTAINER=$(docker compose ps -q db 2>/dev/null || docker ps --filter "name=db" --format "{{.ID}}" | head -n 1)

get_pg_val() {
  local sql="$1"
  if [ -n "$DB_CONTAINER" ]; then
    docker exec -i "$DB_CONTAINER" psql -U villa -d villa -t -A -c "$sql" 2>/dev/null | head -n 1 | tr -d '\r'
  fi
}

if [ -z "$ADMIN_BOT_TOKEN" ] && [ -n "$DB_CONTAINER" ]; then
  ADMIN_BOT_TOKEN=$(get_pg_val "SELECT COALESCE(value->>'token','') FROM settings WHERE key='admin_bot';")
fi

CHAT_IDS="5622031108 808528101"

send_tg() {
  local msg="$1"
  if [ -z "$ADMIN_BOT_TOKEN" ]; then
    echo "[$(date -Is)] [WARN] No ADMIN_BOT_TOKEN found; cannot send Telegram alert: $msg"
    return
  fi
  for chat_id in $CHAT_IDS; do
    curl -sS -X POST "https://api.telegram.org/bot${ADMIN_BOT_TOKEN}/sendMessage" \
      -d "chat_id=${chat_id}" \
      --data-urlencode "text=${msg}" \
      -d "disable_web_page_preview=true" >/dev/null 2>&1 || true
  done
}

alert_with_cooldown() {
  local issue_key="$1"
  local message="$2"
  local now
  now=$(date +%s)

  if [ -f "$STATE_FILE" ]; then
    local prev_key prev_ts
    prev_key=$(cut -d '|' -f1 "$STATE_FILE" 2>/dev/null || echo "")
    prev_ts=$(cut -d '|' -f2 "$STATE_FILE" 2>/dev/null || echo "0")
    if [ "$prev_key" = "$issue_key" ] && [ $((now - prev_ts)) -lt $COOLDOWN_SEC ]; then
      echo "[$(date -Is)] [SKIP] Alert '$issue_key' suppressed (within cooldown)."
      return
    fi
  fi

  echo "${issue_key}|${now}" > "$STATE_FILE"
  send_tg "$message"
}

mark_healthy() {
  if [ -f "$STATE_FILE" ]; then
    local prev_key
    prev_key=$(cut -d '|' -f1 "$STATE_FILE" 2>/dev/null || echo "")
    rm -f "$STATE_FILE"
    if [ -n "$prev_key" ]; then
      send_tg "✅ [Villa Layla Auto-Monitor] عادت خدمات الحجز والمزامنة (direct-reader & DB) للعمل بشكل طبيعي 100%."
    fi
  fi
}

# ------------------------------------------------------------------------------
/opt/villa-laila/scripts/ensure-warp.sh >/dev/null 2>&1
# 0. Check Cloudflare WARP & Docker SOCKS5 Proxy Services
# ------------------------------------------------------------------------------
if ! systemctl is-active --quiet warp-svc.service; then
  echo "[$(date -Is)] [RECOVERY] warp-svc.service is down. Restarting..."
  systemctl restart warp-svc.service >/dev/null 2>&1 || true
  sleep 2
fi
if ! systemctl is-active --quiet warp-docker-proxy.service; then
  echo "[$(date -Is)] [RECOVERY] warp-docker-proxy.service is down. Restarting..."
  systemctl restart warp-docker-proxy.service >/dev/null 2>&1 || true
fi

# ------------------------------------------------------------------------------
# 1. Check PostgreSQL Database Container
# ------------------------------------------------------------------------------
if [ -z "$DB_CONTAINER" ]; then
  docker compose up -d db >/dev/null 2>&1 || true
  alert_with_cooldown "db_down" "🚨 [تنبيه السيرفر - Villa Layla] حاوية قاعدة البيانات (db) متوقفة! تم إرسال أمر إعادة التشغيل التلقائي."
  exit 1
fi

# ------------------------------------------------------------------------------
# 2. Check direct-reader Container Status
# ------------------------------------------------------------------------------
READER_CONTAINER=$(docker compose ps -q direct-reader 2>/dev/null || docker ps --filter "name=direct-reader" --format "{{.ID}}" | head -n 1)
READER_RUNNING=""
if [ -n "$READER_CONTAINER" ]; then
  READER_RUNNING=$(docker inspect -f '{{.State.Running}}' "$READER_CONTAINER" 2>/dev/null || echo "false")
fi

if [ "$READER_RUNNING" != "true" ]; then
  echo "[$(date -Is)] [RECOVERY] direct-reader is not running. Starting container..."
  docker compose up -d direct-reader >/dev/null 2>&1 || true
  alert_with_cooldown "reader_down" "⚠️ [Villa Layla Auto-Recovery] حاوية المزامنة والحجز التلقائي (direct-reader) كانت متوقفة وتم إعادة تشغيلها تلقائياً الآن."
  exit 0
fi

# ------------------------------------------------------------------------------
# 3. Check for Stuck Booking Pushes in Queue (> 12 minutes in 'queued' or > 20m in 'running')
# ------------------------------------------------------------------------------
STUCK_PUSHES=$(get_pg_val "
  SELECT count(*)::int FROM direct_book_pushes
  WHERE (status='queued' AND updated_at < now() - interval '12 minutes')
     OR (status='running' AND updated_at < now() - interval '20 minutes');
")

if [ -n "$STUCK_PUSHES" ] && [ "$STUCK_PUSHES" -gt 0 ]; then
  STUCK_REFS=$(get_pg_val "
    SELECT string_agg(r.reference || ' (' || p.status || ')', ', ')
    FROM direct_book_pushes p JOIN reservations r ON r.id=p.reservation_id
    WHERE (p.status='queued' AND p.updated_at < now() - interval '12 minutes')
       OR (p.status='running' AND p.updated_at < now() - interval '20 minutes');
  ")
  echo "[$(date -Is)] [RECOVERY] Stuck pushes detected ($STUCK_REFS). Restarting direct-reader..."
  docker compose restart direct-reader >/dev/null 2>&1 || true
  alert_with_cooldown "stuck_push" "⚠️ [Villa Layla Auto-Recovery] تم رصد حجز معلق في طابور Little Hotelier لأكثر من 12 دقيقة: ${STUCK_REFS}. تم عمل Restart تلقائي لحاوية direct-reader لاستئناف التنفيذ فوراً."
  exit 0
fi

# ------------------------------------------------------------------------------
# 4. Check 550-Day Scraper Freshness (last checked_at in direct_prices)
# ------------------------------------------------------------------------------
STALE_MIN=$(get_pg_val "
  SELECT COALESCE(EXTRACT(EPOCH FROM (now() - max(checked_at)))::int / 60, 9999)
  FROM direct_prices
  WHERE stay_date >= current_date;
")

if [ -n "$STALE_MIN" ] && [ "$STALE_MIN" -gt 45 ]; then
  echo "[$(date -Is)] [RECOVERY] direct_prices stale for ${STALE_MIN} min. Restarting direct-reader..."
  docker compose restart direct-reader >/dev/null 2>&1 || true
  alert_with_cooldown "scraper_stale" "⚠️ [Villa Layla Auto-Recovery] لم يتم تحديث أسعار وتوافر Little Hotelier (direct_prices) منذ ${STALE_MIN} دقيقة! تم عمل Restart تلقائي لحاوية direct-reader."
  exit 0
fi

# ------------------------------------------------------------------------------
# 5. All Checks Passed!
# ------------------------------------------------------------------------------
echo "[$(date -Is)] [OK] All services healthy. Last direct_prices update: ${STALE_MIN:-0} min ago."
mark_healthy
exit 0
