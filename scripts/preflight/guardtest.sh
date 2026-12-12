#!/bin/bash
cd "${ROOT:-.}"
PIDFILE="${TMPDIR:-/tmp}/guardpids.$$"
export JWT_SECRET=testsecret AUDIT_IP_SALT=x NODE_ENV=test
mk() { (cd services/stream-service && node -e "const j=require('jsonwebtoken');console.log(j.sign({userId:'$2',email:'a@b.c',role:'$1'},'testsecret'))"); }
USER=$(mk USER u1); ADMIN=$(mk ADMIN a1); OWNER=$(mk CREATOR owner)
PIDS=""
start() { (cd services/$1 && PORT=$2 node -r ${PREFLIGHT_DIR}/mockdb.js dist/index.js >"${TMPDIR:-/tmp}/guard-$1.log" 2>&1 & echo $! >> $PIDFILE); }
: > $PIDFILE
start stream-service 4105; start analytics-service 4106; start moderation-service 4107; start pod 4110; start premium-gen 4111; start royalty-service 4103; start media-service 4104; start payment-service 4112; start ai-service 4109
sleep 6
pass=0; bad=0
DEFBODY='{}'
t() {
  body="$DEFBODY"; [ -n "$6" ] && body="$6"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X "$1" "http://127.0.0.1:$2$3" -H "Authorization: Bearer $4" -H 'Content-Type: application/json' -d "$body")
  if [ "$code" = "$5" ]; then pass=$((pass+1)); else bad=$((bad+1)); echo "MISMATCH got $code expect $5  $1 :$2$3"; fi
}
DES='{"artistId":"ism","productType":"t","designUrl":"https://x/y.png","title":"t"}'
DES2='{"artistId":"other","productType":"t","designUrl":"https://x/y.png","title":"t"}'
BAD='{"artistId":"ism","productType":"t","designUrl":"javascript:alert(1)","title":"t"}'
ART='{"artistId":"ism","prompt":"cover"}'
t POST 4105 /api/streams/start "" 401
t PATCH 4105 /api/streams/x/viewers "$USER" 403
t GET 4105 /api/streams/user/other/history "$USER" 403
t GET 4105 /api/streams/user/u1/history "$USER" 200
t POST 4106 /api/analytics/event "" 401
t GET 4106 /api/analytics/platform "$USER" 403
t GET 4106 /api/analytics/user/other "$USER" 403
t GET 4107 /api/moderation/reports "$USER" 403
t GET 4107 /api/moderation/reports "" 401
t POST 4107 /api/moderation/action "$USER" 403
t POST 4107 /api/moderation/action "" 401
t POST 4110 /api/pod/designs "" 401
t POST 4110 /api/pod/designs "$USER" 403 "$DES"
t POST 4110 /api/pod/designs "$OWNER" 200 "$DES"
t POST 4110 /api/pod/designs "$OWNER" 403 "$DES2"
t POST 4110 /api/pod/designs "$ADMIN" 200 "$DES2"
t POST 4110 /api/pod/designs "$OWNER" 400 "$BAD"
t GET 4110 /api/pod/orders/x "" 401
t POST 4111 /api/premium/generate/artwork "" 401
t POST 4111 /api/premium/generate/artwork "$USER" 403 "$ART"
t GET 4111 /api/premium/history/ism "$USER" 403
t GET 4111 /api/premium/history/ism "$OWNER" 200
t GET 4103 /api/royalty/admin/stats "$USER" 403
t GET 4103 /api/royalty/artist/ism/stats "" 401
t GET 4103 /api/royalty/artist/ism/payouts "$USER" 403
t GET 4103 /api/reports "$USER" 403
t GET 4103 /api/reports "" 401
t POST 4103 /api/reports/generate "$USER" 403
t POST 4103 /api/reports/x/deliver "$USER" 403
t GET 4103 /api/plays/isrc/USABC1234567/stats "$USER" 403
t GET 4103 /api/plays/artist/ism/stats "$USER" 403
t GET 4112 /api/payments/subscription "" 401
t POST 4112 /api/payments/subscribe "" 401
t POST 4112 /api/payments/cancel "" 401
t GET 4104 "/stream/..%2f..%2fetc%2fpasswd" "" 404
t GET 4104 /stream/ABC "" 404
t GET 4104 /info/%2e%2e "" 404
t POST 4109 /api/ai/auto-tag "" 401
for p in $(cat $PIDFILE); do kill $p 2>/dev/null; done
echo "pass=$pass bad=$bad"
