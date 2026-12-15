#!/bin/bash
# MHC Streaming pre-push checks. Run before EVERY push:   npm run preflight
#
# It tests exactly what is committed (git archive HEAD), the way Render builds it:
#   1. every service's render-build.sh, from an empty tree, on Node 20
#   2. the auth-service build command from render.yaml
#   3. every service starts and answers /health with 200 (database stubbed)
#   4. access-control checks (login/role/ownership), upload-quota rules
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

echo
if [ "$FAILS" -eq 0 ]; then echo "PREFLIGHT PASSED - safe to push."; exit 0; else echo "PREFLIGHT FAILED ($FAILS problem(s)) - DO NOT PUSH."; exit 1; fi
