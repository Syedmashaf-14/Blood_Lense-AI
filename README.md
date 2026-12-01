# Blood Lense AI

Clinical hematopathology workspace powered by **Uni-Hema** (CVPR 2026), **React + Vite**, **Supabase**, and **FastAPI**.

## Repository Branches

| Branch | Purpose |
|---|---|
| `frontend` | Vercel-ready React + Vite frontend (`src/`, `api/auth/`, `supabase/schema.sql`, `vercel.json`) |
| `uni-hema-modified` | Patched Uni-Hema backend with FastAPI (`api.py`), Step 4 & Step 4b fixes (no Gradio required) |
| `colab-notebook` | Google Colab GPU execution notebook (`Blood_Lense_Colab_FastAPI.ipynb`) that clones `uni-hema-modified` and exposes FastAPI via HTTPS tunnel |

## Quick Deployment Overview

1. **Deploy Frontend to Vercel (`frontend` branch):**
   - Import this repository in Vercel and select the **`frontend`** branch.
   - Set environment variables in Vercel Project Settings (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY`).
2. **Run GPU Model Backend in Google Colab (`colab-notebook` branch):**
   - Open `Blood_Lense_Colab_FastAPI.ipynb` from the **`colab-notebook`** branch in Google Colab (T4 GPU).
   - Run all cells; copy the printed `https://xxxx.trycloudflare.com` URL into `VITE_API_BASE_URL` in Vercel (or local `.env`).
