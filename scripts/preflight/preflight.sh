#!/bin/bash
# MHC Streaming pre-push checks. Run before EVERY push:   npm run preflight
#
# It tests exactly what is committed (git archive HEAD), the way Render builds it:
#   1. every service's render-build.sh, from an empty tree, on Node 20
#   2. the auth-service build command from render.yaml
#   3. every service starts and answers /health with 200 (database stubbed)
#   4. access-control checks (login/role/ownership), upload-quota rules
#   5. gateway forwards GET/POST to every mount; frontend calls match real routes
#   6. frontend clean build + start + page statuses
# Any failure exits non-zero. Do not push until it prints PREFLIGHT PASSED.
#
# In a sandbox where Prisma engines cannot be downloaded, set PREFLIGHT_FAKE_ENGINE=1.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
NODE_WANT=20

if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != "$NODE_WANT" ] && [ -z "${PREFLIGHT_INNER:-}" ]; then
  echo "Re-running under Node $NODE_WANT (Render's version)..."
  PREFLIGHT_INNER=1 exec npx -y -p node@$NODE_WANT -- bash "${BASH_SOURCE[0]}" "$@"
fi

if [ -n "$(git -C "$REPO" status --porcelain)" ]; then
  echo "WARNING: uncommitted changes exist. Preflight tests what is COMMITTED (HEAD); commit first."
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ROOT="$WORK/repo"
mkdir -p "$ROOT"
git -C "$REPO" archive HEAD | tar -x -C "$ROOT"
echo "Testing commit $(git -C "$REPO" rev-parse --short HEAD) in $ROOT (Node $(node -v))"

if [ "${PREFLIGHT_FAKE_ENGINE:-}" = "1" ]; then
  touch "$WORK/fake.so.node"
  export PRISMA_QUERY_ENGINE_LIBRARY="$WORK/fake.so.node" PRISMA_SCHEMA_ENGINE_BINARY=/bin/true PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1
fi
export NODE_ENV=production

FAILS=0
fail() { echo "  FAIL: $1"; FAILS=$((FAILS+1)); }

# Render-style services (each has its own render-build.sh). media first: it is the most type-sensitive.
SERVICES="media-service stream-service analytics-service moderation-service chat-service ai-service pod premium-gen admin-service payment-service royalty-service"

echo "== 1. Render-style builds from an empty tree"
for s in $SERVICES; do
  # a fresh Render build has no generated Prisma client and no dist output
  rm -rf "$ROOT/node_modules/.prisma" "$ROOT/node_modules/@prisma/client/.prisma" \
         "$ROOT/packages/database/dist" "$ROOT/packages/common/dist" "$ROOT/services/$s/dist"
  if [ "$s" = "media-service" ]; then rm -rf "$ROOT/node_modules" "$ROOT"/packages/*/node_modules "$ROOT"/services/*/node_modules; fi
  if bash "$ROOT/services/$s/render-build.sh" > "$WORK/build-$s.log" 2>&1; then echo "  ok   $s"
  else fail "build $s"; grep -n "error TS\|npm error\|Error:" "$WORK/build-$s.log" | head -5 | cut -c1-200; fi
done

echo "== 2. Auth service build command (render.yaml)"
AUTH_CMD="$(tr -d '\r' < "$ROOT/render.yaml" | awk '/name: mhc-auth-service/{f=1} f&&/buildCommand:/{sub(/.*buildCommand: /,""); print; exit}')"
if [ -z "$AUTH_CMD" ]; then fail "could not read auth buildCommand from render.yaml"
else
  rm -rf "$ROOT/node_modules/.prisma" "$ROOT/node_modules/@prisma/client/.prisma" "$ROOT/packages/database/dist" "$ROOT/packages/common/dist" "$ROOT/services/auth-service/dist"
  # the migrate step needs a real database; everything before it is what must build
  BUILD_ONLY="${AUTH_CMD%% && npx prisma migrate deploy*}"
  if (cd "$ROOT" && bash -c "$BUILD_ONLY") > "$WORK/build-auth.log" 2>&1; then echo "  ok   auth-service"
  else fail "build auth-service"; grep -n "error TS\|npm error" "$WORK/build-auth.log" | head -5 | cut -c1-200; fi
fi

echo "== 3. Services start and answer /health"
port=10600
for s in $SERVICES auth-service; do
  port=$((port+1))
  (cd "$ROOT/services/$s" && PORT=$port DATABASE_URL=postgresql://u:p@127.0.0.1:1/x JWT_SECRET=preflight AUDIT_IP_SALT=preflight \
     timeout 12 node -r "$HERE/mockdb.js" dist/index.js > "$WORK/start-$s.log" 2>&1 &)
  code=000
  for i in 1 2 3 4 5 6 7 8; do sleep 1; code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health"); [ "$code" = "200" ] && break; done
  if [ "$code" = "200" ]; then echo "  ok   $s"; else fail "start $s (health=$code)"; grep -v "Deprecation\|trace-dep" "$WORK/start-$s.log" | head -4 | cut -c1-200; fi
done

echo "== 4. Access control + upload-quota checks"
if ROOT="$ROOT" PREFLIGHT_DIR="$HERE" TMPDIR="$WORK" bash "$HERE/guardtest.sh" 2>&1 | tee "$WORK/guard.log" | tail -3 | grep -q "bad=0"; then echo "  ok   access-control checks"; else fail "access-control checks"; tail -5 "$WORK/guard.log"; fi
if ROOT="$ROOT" node "$HERE/quota-unit.js" | tail -3 | grep -q "fails= 0"; then echo "  ok   upload-quota rules"; else fail "upload-quota rules"; fi
if ROOT="$ROOT" node "$HERE/rights-unit.js" | tail -3 | grep -q "rights fails= 0"; then echo "  ok   AI-disclosure rules"; else fail "AI-disclosure rules"; fi
if ROOT="$ROOT" node "$HERE/playlists-test.js" 2>/dev/null | tail -3 | grep -q "playlists fails= 0"; then echo "  ok   playlists and library"; else fail "playlists and library"; fi
if ROOT="$ROOT" node "$HERE/account-test.js" 2>/dev/null | tail -3 | grep -q "account fails= 0"; then echo "  ok   password reset, change, profile"; else fail "password reset, change, profile"; fi
if ROOT="$ROOT" node "$HERE/purchases-test.js" 2>/dev/null | tail -3 | grep -q "purchases fails= 0"; then echo "  ok   albums, prices, purchases, downloads"; else fail "albums, prices, purchases, downloads"; fi
if ROOT="$ROOT" node "$HERE/artists-test.js" 2>/dev/null | tail -1 | grep -q "artists fails= 0"; then echo "  ok   public artists (hidden stay hidden)"; else fail "public artists (hidden stay hidden)"; fi
if ROOT="$ROOT" node "$HERE/reports-test.js" 2>/dev/null | tail -1 | grep -q "reports fails= 0"; then echo "  ok   reports and fair-process rules"; else fail "reports and fair-process rules"; fi
if ROOT="$ROOT" node "$HERE/safety-test.js" 2>/dev/null | tail -1 | grep -q "safety fails= 0"; then echo "  ok   illegal-content safety"; else fail "illegal-content safety"; fi
if ROOT="$ROOT" node "$HERE/margin-unit.js" 2>/dev/null | tail -1 | grep -q "fails= 0"; then echo "  ok   margin floor on every payment"; else fail "margin floor on every payment"; fi
if ROOT="$ROOT" node "$HERE/support-test.js" 2>/dev/null | tail -1 | grep -q "support fails= 0"; then echo "  ok   tips and artist subscriptions"; else fail "tips and artist subscriptions"; fi
if ROOT="$ROOT" node "$HERE/licensing-unit.js" 2>/dev/null | tail -1 | grep -q "licensing-unit fails= 0"; then echo "  ok   licensing rules (70/30, pool split)"; else fail "licensing rules (70/30, pool split)"; fi
if ROOT="$ROOT" node "$HERE/licensing-test.js" 2>/dev/null | tail -1 | grep -q "licensing fails= 0"; then echo "  ok   licensed downloads and monthly artist pool"; else fail "licensed downloads and monthly artist pool"; fi
if ROOT="$ROOT" node "$HERE/easypay-test.js" 2>/dev/null | tail -1 | grep -q "easypay fails= 0"; then echo "  ok   easy pay: split lines, dollar fields, who is paid"; else fail "easy pay: split lines, dollar fields, who is paid"; fi
if ROOT="$ROOT" node "$HERE/prorights-test.js" 2>/dev/null | tail -1 | grep -q "prorights fails= 0"; then echo "  ok   PRO-registered pause (one tap, nothing deleted, burst alert)"; else fail "PRO-registered pause (one tap, nothing deleted, burst alert)"; fi
if ROOT="$ROOT" node "$HERE/signup-test.js" 2>/dev/null | tail -1 | grep -q "signup fails= 0"; then echo "  ok   sign-up form says exactly what is wrong"; else fail "sign-up form says exactly what is wrong"; fi
if ROOT="$ROOT" node "$HERE/register-test.js" 2>/dev/null | tail -1 | grep -q "register fails= 0"; then echo "  ok   sign-up: new people get in, clear messages"; else fail "sign-up: new people get in, clear messages"; fi
if ROOT="$ROOT" node "$HERE/intake-test.js" 2>/dev/null | tail -1 | grep -q "intake fails= 0"; then echo "  ok   creator application"; else fail "creator application"; fi
if ROOT="$ROOT" node "$HERE/reserve-unit.js" 2>/dev/null | tail -1 | grep -q "reserve fails= 0"; then echo "  ok   operating reserve"; else fail "operating reserve"; fi
if ROOT="$ROOT" node "$HERE/payouts-test.js" 2>/dev/null | tail -3 | grep -q "payouts fails= 0"; then echo "  ok   creator payouts (Stripe Connect)"; else fail "creator payouts (Stripe Connect)"; fi
if ROOT="$ROOT" node "$HERE/alerts-unit.js" 2>/dev/null | tail -3 | grep -q "alerts fails= 0"; then echo "  ok   operator alerts"; else fail "operator alerts"; fi
if ROOT="$ROOT" PREFLIGHT_DIR="$HERE" bash "$HERE/payments-guard.sh" 2>&1 | tail -3 | grep -q "payments-guard bad=0"; then echo "  ok   payments never free in production"; else fail "payments never free in production"; fi

echo "== 5. Gateway forwards every mount (GET + POST bodies) and frontend calls match real routes"
if (cd "$ROOT/services/api-gateway" && npm run build) > "$WORK/build-gateway.log" 2>&1; then
  if ROOT="$ROOT" node "$HERE/gateway-test.js" 2>/dev/null | tail -2 | grep -q "gateway checks= [0-9]* fails= 0"; then echo "  ok   gateway proxies"; else fail "gateway proxies (a POST through the gateway failed or hung)"; fi
else fail "build api-gateway"; grep -n "error TS" "$WORK/build-gateway.log" | head -3 | cut -c1-200; fi
if ROOT="$ROOT" node "$HERE/contract-check.js" > "$WORK/contract.log" 2>&1; then echo "  ok   frontend-to-gateway contract"; else fail "frontend-to-gateway contract"; grep FAIL "$WORK/contract.log" | head -8; fi

echo "== 6. Frontend: clean build, start, pages answer"
if (cd "$ROOT/frontend" && npm install --include=dev --no-audit --no-fund && npm run build) > "$WORK/build-frontend.log" 2>&1; then
  echo "  ok   frontend build"
  (cd "$ROOT/frontend" && PORT=10699 timeout 40 npx next start -p 10699 > "$WORK/start-frontend.log" 2>&1 &)
  sleep 6
  bad=""
  for pth in / /login /register /library /upload /founders /artists /artist/bezalel-collective /ism /browse /albums /releases /payouts /admin/safety /admin/reports /appeals /my-support /account-review /apply /fees /registering-your-work /settings /settings/profile /settings/account /settings/subscription /support/success /support/cancel /admin/payouts /admin/licensing /forgot-password /reset-password /verify-email /purchases/success /albums/abcdefgh1 /watch/abcdefgh1 /playlists/abcdefgh1; do
    code=000; for i in 1 2 3 4 5; do code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:10699$pth"); [ "$code" = "200" ] && break; sleep 1; done
    [ "$code" = "200" ] || bad="$bad $pth($code)"
  done
  if [ -z "$bad" ]; then echo "  ok   frontend pages"; else fail "frontend pages:$bad"; fi
else fail "frontend build"; grep -n "Error\|error" "$WORK/build-frontend.log" | head -6 | cut -c1-200; fi

echo
if [ "$FAILS" -eq 0 ]; then echo "PREFLIGHT PASSED - safe to push."; exit 0; else echo "PREFLIGHT FAILED ($FAILS problem(s)) - DO NOT PUSH."; exit 1; fi
