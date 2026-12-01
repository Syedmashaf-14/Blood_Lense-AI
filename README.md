# Blood Lense AI — Frontend (Vercel Deployment)

React + Vite + Tailwind + Supabase + 6-Digit Gmail OTP Verification + FastAPI Integration.

## Deploy on Vercel

1. Select the **`frontend`** branch in Vercel (`Framework Preset: Vite`, `Build Command: npm run build`, `Output Directory: dist`).
2. Add these Environment Variables in **Vercel → Settings → Environment Variables**:
   - `VITE_API_BASE_URL` — Public HTTPS URL from the Colab FastAPI notebook (or `http://localhost:8000`)
   - `VITE_SUPABASE_URL` — Your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` — Your Supabase publishable/anon key
   - `GMAIL_USER` — Gmail address for 6-digit OTP verification emails
   - `GMAIL_APP_PASSWORD` — Gmail App Password for `GMAIL_USER`
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase `service_role` key (server-side only, used by `/api/auth/verify-otp`)
