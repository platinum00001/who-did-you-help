# Who Did You Help? — Plan (v1)

**Tagline:** Count the people you help. Every deed adds up for Cape Cod.

## Core features
1. **Submit a deed** — who you helped (first name or "my neighbor", no private details), how (Food, Ride, Listened, Chores, Donation, Kindness, Other), how many people, town, date.
2. **"How many people did I help?" counter** — big personal total plus a community total.
3. **Points and levels** — 10 points per person helped, streak and first-deed-of-the-day bonuses, badges (First Deed, 10 Helped, Helper of the Week).
4. **Donations tie-in** — community points goal; milestones unlock or match donations to Root to Rise / Inspiration Is Everywhere (Falmouth, MA). Sponsors and amounts stay placeholder until James approves real partners.
5. **Request help** — anyone can ask for what they need; public help board shows the need without contact details; "I can help" button; a coordinator connects people.
6. **Charity spotlights** — anyone can spotlight a charity or group doing good locally. Spotlights appear right away (no approval hold), with length limits, a report button and an admin hide switch.
7. **One live newsfeed** — a single newest-first stream mixing deeds, charity spotlights, help requests (never with contact details) and milestones ("Community just passed 100 people helped"), updating live, with filter chips.
8. **Facebook auto-posting (off by default)** — major milestones and new charity spotlights queue up and post to James's Facebook Page through the Meta developer app. It stays switched off until James approves it. Meta no longer allows apps to post into Groups, so the target is a Page.

## Free stack
- **Code:** GitHub repo `platinum00001/who-did-you-help`.
- **Hosting:** GitHub Pages (static HTML/CSS/JS, no build step).
- **Personal data (day one):** each person's own deed count, points and badges stay on their device (browser localStorage).
- **Shared data (day one):** a free Supabase database (`wdyh_` tables in the existing james-sites project) records every deed anonymously, so the community total is live for everyone from launch. Help requests go there too; contact details are never publicly readable.
- **Moderation:** every deed counts toward the community total right away, but it shows on the public kindness wall and help board only after approval.
- **Fallback:** if the database is unreachable, the site still works with local data.

## Facebook
Auto-posting runs from a Supabase Edge Function holding the Page token server-side, gated by an off-by-default switch. Facebook Login is optional and hidden until enabled. Facebook Login (via James's Meta developer account) makes sign-up one tap and lets people share deeds to their feed. It needs a privacy policy page, a data-deletion URL and Meta app review before the public can use it. Supabase Auth supports Facebook as a provider, so it slots in later. Email magic-link login is the free default meanwhile.

## Rules
Nothing goes public to outside people, sponsors or funders without James's OK. The site goes live on GitHub Pages and Facebook auto-posting gets switched on only after James approves each one.
