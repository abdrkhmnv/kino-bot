#!/usr/bin/env bash
# Mahalliy Cloudflare (wrangler dev) + soxta Telegram bilan toʻliq sinov
set -euo pipefail
cd "$(dirname "$0")/.."
export NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
rm -rf .wrangler/state && mkdir -p .wrangler && rm -f .wrangler/calls.json
printf 'BOT_TOKEN=123:TEST\nTG_API=http://127.0.0.1:8899\n' > .dev.vars
# AI bulutdagi akkaunt talab qiladi, mahalliy sinovda kerak emas
grep -v '"ai":' wrangler.jsonc > wrangler.e2e.jsonc
npx wrangler d1 migrations apply kino-bot --local > /dev/null
node test/mock-telegram.mjs & MOCK=$!
npx wrangler dev -c wrangler.e2e.jsonc --port 8787 --test-scheduled > .wrangler/dev.log 2>&1 & DEV=$!
trap 'rm -f wrangler.e2e.jsonc; kill $MOCK $DEV 2>/dev/null; pkill -f workerd 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -s localhost:8787/ > /dev/null && break; sleep 1; done
node test/e2e.mjs
