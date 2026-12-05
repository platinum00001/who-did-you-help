# Who Did You Help? — Plan (v1)

**Tagline:** Count the people you help. Every deed adds up for Cape Cod.

## Core features
1. **Submit a deed** — who you helped (first name or "my neighbor", no private details), how (Food, Ride, Listened, Chores, Donation, Kindness, Other), how many people, town, date.
2. **"How many people did I help?" counter** — big personal total plus a community total.
3. **Points and levels** — 10 points per person helped, streak and first-deed-of-the-day bonuses, badges (First Deed, 10 Helped, Helper of the Week).
4. **Donations tie-in** — community points goal; milestones unlock or match donations to Root to Rise / Inspiration Is Everywhere (Falmouth, MA). Sponsors and amounts stay placeholder until James approves real partners.
5. **Request help** — anyone can ask for what they need; public help board shows the need without contact details; "I can help" button; a coordinator connects people.
6. **Kindness wall** — recent deeds feed, family-friendly and easy to moderate.

## Free stack
- **Code:** GitHub repo `platinum00001/who-did-you-help`.
- **Hosting:** GitHub Pages (static HTML/CSS/JS, no build step).
- **Data v1:** browser localStorage behind one swappable store module.
- **Data v2 (shared totals and requests):** Supabase free tier (Postgres + row-level security). GitHub-only fallback: requests filed as GitHub Issues via a form, but that exposes contact info and needs a GitHub login, so Supabase is the better fit.
- **Moderation:** new deeds and help requests start hidden until approved once shared data is on.

## Facebook later?
Yes, as an optional extra, not a requirement. Facebook Login (via James's Meta developer account) makes sign-up one tap and lets people share deeds to their feed. It needs a privacy policy page, a data-deletion URL and Meta app review before the public can use it. Supabase Auth supports Facebook as a provider, so it slots in after v2. Email magic-link login is the free default meanwhile.

## Rules
Nothing goes public to outside people, sponsors or funders without James's OK.
