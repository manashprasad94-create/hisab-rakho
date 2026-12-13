# Admin Console (`/admin`)

The `/admin` route activates a password-gated operations console directly on the existing app URL (for example, `https://your-app.vercel.app/admin` or `http://localhost:5173/admin`).

## Security Model

- The admin password is **never** bundled into the frontend (`VITE_*`).
- Password verification happens server-side in the `admin-console` Supabase Edge Function (`supabase/functions/admin-console/index.ts`) using `ADMIN_PANEL_PASSWORD`.
- Brute-force protection locks login attempts per IP for 15 minutes after 5 consecutive failures (`admin_login_attempts`).
- Successful unlock issues an HMAC-SHA256 signed session token (`x-admin-token`, valid for 4 hours) kept strictly in React memory (never persisted to `sessionStorage`, `localStorage`, or browser password managers).
- All administrative mutations are bounded, validated, and recorded in `public.admin_audit_logs` with `before_state`, `after_state`, and a mandatory `reason`.

## Deployment Checklist

1. **Apply the database migrations:**
   Run `supabase/migrations/20261213000000_admin_console.sql` and `supabase/migrations/20261213000001_user_suspension_enforcement.sql` in your Supabase SQL Editor or via `supabase db push`.

2. **Set the Edge Function secret(s):**
   ```bash
   supabase secrets set ADMIN_PANEL_PASSWORD="your-strong-admin-password"
   # Optional separate signing key (falls back to service role key-derived secret if omitted)
   supabase secrets set ADMIN_SESSION_SECRET="another-long-random-secret"
   ```

3. **Deploy the Edge Function:**
   ```bash
   supabase functions deploy admin-console
   ```

4. **Open `/admin`:**
   Navigate to `/admin` on your app URL and enter `ADMIN_PANEL_PASSWORD`.
