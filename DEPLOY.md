# Deploying TradeCopilot AI (Vercel + Supabase + MT5 Bridge)

## 1. Set Up Supabase
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the contents of `supabase/schema.sql`.
3. Copy your **Project URL**, **anon key**, and **service_role key** from **Project Settings -> API**.

## 2. Push to GitHub
```bash
git init
git add .
git commit -m "feat: upgrade TradeCopilot to Next.js + Supabase + MT5 bridge"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

## 3. Deploy `/web` to Vercel
1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Set **Root Directory** to `web`.
3. Add Environment Variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `TWELVEDATA_API_KEY` *(optional — Yahoo Finance fallback works automatically)*
4. Click **Deploy**.

## 4. Run Local MT5 Sync Worker (Windows)
1. Open MetaTrader 5 (Exness) and log in to your account.
2. In `mt5-worker/`, copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`.
3. Install dependencies and start the worker:
```powershell
cd mt5-worker
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python sync.py
```
Your Vercel dashboard will now reflect live Exness MT5 balance, equity, daily PnL, and circuit-breaker status every 3 seconds.
