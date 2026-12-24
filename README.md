# Master ERP
One login (owner@gfpl.com or admin@gfpl.com) -> overview of everything + a card per app (Moulding, Finishing, Unit Transfer, Parda, Showroom, Fabric Catalogue).
Each card opens a live summary (today / 7 days / month) and a button that opens the real app to update data.
Uses the same Supabase project and logins as the other apps. Env vars: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY.
Render static site: build `npm install && npm run build`, publish `dist`.
