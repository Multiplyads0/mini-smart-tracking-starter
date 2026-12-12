# Mini Smart Tracking Starter

Independent client-wise tracking app. It is separate from the legacy SMART TRACKING app and smarttracker.online.

## Live architecture
- Admin dashboard: Vercel Next.js app, protected by Vercel SSO.
- Public tracking, redirects and Telegram webhooks: Supabase Edge Function, so ad visitors do not hit the admin SSO gate.
- Supabase PostgreSQL with RLS and server-only service-role access.
- Telegram Bot and Meta CAPI tokens encrypted at rest using AES-GCM; encryption key is derived inside the Edge Function from the Supabase service-role key.
- Client create/list/soft-deactivate, tracking short link, dynamic tracking script, browser PageView + TelegramJoinClick Meta Pixel events.
- Telegram invite links with join requests and webhook processing; one Subscribe per unique Telegram user on first join request.
- Meta CAPI Subscribe and retry queue; pg_cron calls the retry worker every five minutes.

## URLs
- Admin dashboard: https://mini-smart-tracking-starter.vercel.app
- Supabase Edge Function: https://kbqbnlhbabengznzntop.supabase.co/functions/v1/mini-api
- Health check: /health

## Client setup
1. Open the admin dashboard while signed into the authorized Vercel team account.
2. Add Client Name, Landing Page URL, Telegram Bot Token, Telegram Channel/Group ID, and optional Meta Pixel ID + CAPI token.
3. Add the Telegram bot as an administrator in the target channel/group with invite-link permissions.
4. Click **Connect Telegram** once to register the webhook.
5. Click **Generate Join Link** and use the returned join-request URL as the landing page's Telegram CTA.
6. Copy the tracking script from the client card and add it to the landing page. The public script is served by Supabase and is not blocked by admin SSO.
7. Use the short tracking link in Meta ads if ad-click redirect tracking is needed.

## Notes
- Each Telegram bot has one active webhook URL; use a dedicated bot per client.
- Meta Subscribe fires on the first unique chat_join_request, not on approval.
- Failed Meta CAPI sends are retried by the scheduled worker with exponential backoff; after eight attempts the event is marked failed.
- PageView and TelegramJoinClick are recorded in Supabase. The browser script also sends Meta Pixel PageView and custom TelegramJoinClick when a Pixel ID is configured.
- Test with a private Telegram group and Meta Events Manager test events before sending live ad traffic.
- Do not place service-role keys, bot tokens, or Meta CAPI tokens in browser HTML.
