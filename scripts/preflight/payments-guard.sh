#!/bin/bash
# In production with no Stripe key, no payment route may hand out a plan or license for free.
cd "${ROOT:-.}"
export JWT_SECRET=preflight AUDIT_IP_SALT=x NODE_ENV=production
TOK=$(cd services/stream-service && node -e "const j=require('jsonwebtoken');console.log(j.sign({userId:'u1',email:'a@b.c',role:'USER'},'preflight'))")
(cd services/payment-service && PORT=10690 DATABASE_URL=postgresql://u:p@127.0.0.1:1/x timeout 14 node -r "${PREFLIGHT_DIR}/mockdb.js" dist/index.js >/dev/null 2>&1 &)
sleep 5
bad=0
chk() { code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:10690$1" -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d "$2"); [ "$code" = "503" ] || { bad=$((bad+1)); echo "MISMATCH $1 got $code expect 503"; }; }
chk /api/payments/subscribe '{"tier":"INFERNO"}'
chk /api/payments/production-house/subscribe '{"tier":"basic","companyName":"Acme"}'
chk /api/payments/sync/checkout '{"trackId":"abc","scope":"web_social","projectTitle":"x"}'
echo "payments-guard bad=$bad"
