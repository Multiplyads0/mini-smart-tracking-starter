# Mini Smart Tracking Starter

Independent project; does not touch the legacy SMART TRACKING app.

- Client setup page at root; Vercel SSO deployment protection is enabled.
- Supabase database uses RLS and server-only service-role access.
- Telegram Bot and Meta CAPI tokens are AES-GCM encrypted at rest using a key derived inside the Edge Function from the Supabase service-role key.
- Client CRUD (soft deactivate), short tracking redirect, browser PageView/Telegram CTA events, Telegram join-request invite links and webhook, unique first-join Subscribe event, Meta CAPI attempt.

## Deployment
Set Vercel environment variables SUPABASE_URL and MINI_ADMIN_API_KEY. Deploy the Supabase Edge Function mini-api, then deploy this Next.js app. Keep Vercel SSO protection enabled. Bot must be administrator with invite-link permissions. A Telegram bot has one active webhook, so use a dedicated bot per client.

Install script from the client card. Test with a private Telegram test group and Meta test events before running ads. PageView/TelegramJoinClick are logged in Supabase. Meta Subscribe is sent for the first unique join request, not approval. Failed CAPI sends are queued; a retry worker still needs to be scheduled before production use.
