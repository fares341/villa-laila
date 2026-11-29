#!/usr/bin/env bash
# ==============================================================================
# Villa Layla — Self-Updating & Self-Healing Cloudflare WARP Proxy Guardian
# Location: /opt/villa-laila/scripts/ensure-warp.sh
# Ensures warp-svc, warp-docker-proxy (port 40000 -> 40001), and the WARP
# tunnel ("warp=on") are healthy 24/7, and automatically upgrades cloudflare-warp
# whenever an update is available or required by Cloudflare.
# ==============================================================================

set -u

LOG_PREFIX="[$(date -Is)] [ensure-warp]"

upgrade_warp_package() {
  echo "$LOG_PREFIX Checking/installing latest cloudflare-warp package..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -o Dir::Etc::sourcelist="sources.list.d/cloudflare-client.list" \
                 -o Dir::Etc::sourceparts="-" -o APT::Get::List-Cleanup="0" -qq 2>/dev/null || apt-get update -qq 2>/dev/null || true
  apt-get install --only-upgrade -y cloudflare-warp 2>/dev/null || true
}

configure_and_connect() {
  systemctl restart warp-svc.service >/dev/null 2>&1 || true
  sleep 3
  if ! warp-cli --accept-tos registration show >/dev/null 2>&1; then
    echo "$LOG_PREFIX Registering new WARP client..."
    warp-cli --accept-tos registration new >/dev/null 2>&1 || true
    sleep 2
  fi
  warp-cli --accept-tos mode proxy >/dev/null 2>&1 || true
  warp-cli --accept-tos proxy port 40000 >/dev/null 2>&1 || true
  warp-cli --accept-tos connect >/dev/null 2>&1 || true
  sleep 4
  systemctl restart warp-docker-proxy.service >/dev/null 2>&1 || true
}

test_tunnel() {
  # Verify both warp-cli status AND actual SOCKS5 traffic through port 40000
  local st
  st=$(warp-cli --accept-tos status 2>&1 || echo "")
  if ! echo "$st" | grep -qi "Connected"; then
    return 1
  fi
  if curl -x socks5h://127.0.0.1:40000 -sS --max-time 10 https://cloudflare.com/cdn-cgi/trace 2>/dev/null | grep -q "warp=on"; then
    return 0
  fi
  return 1
}

# 1. If called with --upgrade (daily proactive maintenance), check if a newer package exists
if [ "${1:-}" = "--upgrade" ]; then
  INSTALLED=$(dpkg-query -W -f='${Version}' cloudflare-warp 2>/dev/null || echo "")
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq 2>/dev/null || true
  CANDIDATE=$(apt-cache policy cloudflare-warp 2>/dev/null | awk '/Candidate:/ {print $2}')
  if [ -n "$CANDIDATE" ] && [ "$CANDIDATE" != "$INSTALLED" ]; then
    echo "$LOG_PREFIX Proactive upgrade: $INSTALLED -> $CANDIDATE"
    apt-get install --only-upgrade -y cloudflare-warp >/dev/null 2>&1 || true
    configure_and_connect
  fi
fi

# 2. Ensure systemd services are active
if ! systemctl is-active --quiet warp-svc.service; then
  echo "$LOG_PREFIX warp-svc.service is not active. Starting..."
  systemctl restart warp-svc.service >/dev/null 2>&1 || true
  sleep 3
fi

if ! systemctl is-active --quiet warp-docker-proxy.service; then
  echo "$LOG_PREFIX warp-docker-proxy.service is not active. Starting..."
  systemctl restart warp-docker-proxy.service >/dev/null 2>&1 || true
  sleep 1
fi

# 3. Test live tunnel health
if test_tunnel; then
  exit 0
fi

echo "$LOG_PREFIX WARP tunnel check failed ($(warp-cli --accept-tos status 2>&1 | tr '\n' ' ')). Attempting fast reconnect..."
warp-cli --accept-tos mode proxy >/dev/null 2>&1 || true
warp-cli --accept-tos proxy port 40000 >/dev/null 2>&1 || true
warp-cli --accept-tos disconnect >/dev/null 2>&1 || true
sleep 1
warp-cli --accept-tos connect >/dev/null 2>&1 || true
sleep 5
systemctl restart warp-docker-proxy.service >/dev/null 2>&1 || true

if test_tunnel; then
  echo "$LOG_PREFIX Fast reconnect succeeded (warp=on)."
  exit 0
fi

# 4. Still failing -> likely a mandatory client update or corrupted daemon state: upgrade & re-initialize
echo "$LOG_PREFIX Fast reconnect did not restore tunnel. Upgrading cloudflare-warp and resetting daemon..."
upgrade_warp_package
configure_and_connect

if test_tunnel; then
  echo "$LOG_PREFIX Full upgrade & reconnect succeeded (warp=on)."
  exit 0
fi

# 5. Last resort: re-register WARP identity fresh
echo "$LOG_PREFIX Re-registering WARP client identity..."
warp-cli --accept-tos registration delete >/dev/null 2>&1 || true
sleep 1
warp-cli --accept-tos registration new >/dev/null 2>&1 || true
sleep 2
configure_and_connect

if test_tunnel; then
  echo "$LOG_PREFIX Fresh registration & reconnect succeeded (warp=on)."
  exit 0
fi

echo "$LOG_PREFIX ERROR: WARP tunnel still unreachable after all recovery steps."
exit 1
