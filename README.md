# Who Did You Help?

Log good deeds, count the people you've helped, and see Cape Cod's kindness add up. Sister project to Clubs for Love; a companion to Root to Rise / Inspiration Is Everywhere (Falmouth, MA).

Not live yet. See [PLAN.md](PLAN.md).

Points are a personal record of showing up. They are not a donation, a match, or a promise that anyone will give money. Sponsor slots say “Sponsor coming soon” until a sponsor is confirmed. Nothing here names a sponsor or a dollar amount.

## Run it locally

Open the folder with any static file server, then visit the site:

```bash
python3 -m http.server 8080
```

`index.html` also opens directly in a browser. Content is loaded from `js/content-data.js`, which is generated from `content/*.json`.

A Clubs for Love thank-you page can open the one-tap log already filled in:

`index.html?deed=golf-clubs&town=Falmouth`

Give & Get Cape Cod uses the same shape for a usable item:

`index.html?deed=gave-items&town=Falmouth,%20MA&key=<uuid>`

Add `&key=` with a UUID if the same handoff might also be recorded through the database, so it is not counted twice. Add `?theme=harbour` (or `night` or `clubs`) to switch palettes. The default palette is Root to Rise.

## What lives where

- Your own count, points, badges, and who you helped stay in this browser.
- The shared community total is one counter row in the `wdyh` schema. A database trigger updates it. The page does not sum the feed.
- Deeds that pass the filter show right away. Rough language is held. Phone numbers, email addresses, street addresses, and links are refused and not stored.
- Spotlights show immediately. Three reports from different devices hide one until an admin clears it.
- Help requests show only after a coordinator approves them, expire after 14 days, and never ask for a phone number or email. “I can help” goes to a coordinator queue.
- A golf-club handoff counts as a deed (one person per set). The public handoff card shows the town and, only with opt-in, a first name or a role. It appears after it is confirmed.
- Facebook posts sit in `wdyh.outbox` until a person approves each one. They still do not send unless `wdyh.settings.fb_autopost_enabled` is true. That switch defaults to false. The Page token is a server secret. Meta no longer lets apps post into Groups, so the target is a Page.

## Edit copy and colors without hunting through the code

| Path | What it is |
|---|---|
| `content/*.json` | Deed types, points, badges, sponsors, strings, sites |
| `js/content-data.js` | The same content, for opening the file directly |
| `theme/themes.json` | Palette values |
| `theme/tokens.css` | The CSS variables components actually use |
| `js/config.js` | Supabase URL and anon key, and the Facebook login flag |

After editing JSON, run:

```bash
node scripts/check-content.js --write
```

The content check refuses a placeholder sponsor that has a name or an amount. It also checks that a separate deed is worth more points than one extra person helped.

## Supabase (shared project, schema `wdyh`)

This is the same Supabase project as the other sites. Do not create tables in `public` with a `wdyh_` prefix.

1. Open the SQL editor and run `supabase/schema.sql`. It is safe to run again.
2. In Project Settings → API → Exposed schemas, add `wdyh`. Leave `public` and the other app schemas in the list.
3. Put the project URL and the anon key in `js/config.js`. Leave them empty and the site keeps using sample stories on this device.
4. Do not put the service-role key, a Facebook token, or any other secret in the repo.
5. Optional: add GitHub Actions secrets `SUPABASE_URL` and `SUPABASE_ANON_KEY` so the weekly ping in `.github/workflows/keep-awake.yml` can keep the free project awake.

Writes from the browser call functions (`log_deed`, `submit_spotlight`, `submit_help`, `offer_help`, `report_spotlight`, `record_handoff`). Those functions check lengths, cap people helped at 25, rate-limit each device per day, ignore a filled honeypot, and treat a repeated idempotency key as the same submission. The public can read `wdyh.feed`, `wdyh.community_totals`, and `wdyh.public_help` only.

`python3 supabase/tests/anon_security.py` reloads the schema on local Postgres 17 and checks that `anon` cannot write tables, read device hashes or helper labels, or approve the outbox. The daily cap follows a browser-made device token. A new token gets a new cap. A server-checked challenge such as Cloudflare Turnstile would close that hole; the database cannot.

`admin.html` sends a magic link, then calls `wdyh.admin_queue` if that user is in the existing `public.site_admins` table (matched on `user_id` or `email`). Approve, hide, and star live there. Starring a spotlight or confirming a handoff only queues an outbox row. It does not post.

To let a confirmed Clubs for Love handoff count without a second deed, call `wdyh.record_handoff` with the same idempotency key used in the prefilled link. Anonymous callers cannot mark a handoff confirmed.

## Facebook later

1. Create a Meta app and a Facebook Page. App review needs `pages_manage_posts` (and the usual Page permissions), this privacy policy, and the data-deletion page.
2. Privacy: `privacy.html`. Data deletion: `data-deletion.html`.
3. Put `FB_PAGE_ID` and `FB_PAGE_TOKEN` in Edge Function secrets. Deploy `supabase/functions/fb-post`.
4. Schedule that function with the service-role key. It refuses browser callers.
5. Leave `fb_autopost_enabled` false until you want sending. Even then, only outbox rows you have marked approved are eligible. Deeds are not posted. Help requests are never posted.

`FACEBOOK_LOGIN_ENABLED` in `js/config.js` stays false until Supabase Auth’s Facebook provider is configured. The button is hidden until then.

## GitHub Pages

Not enabled from this repo. The live copy is served from a subfolder of Health and Wellness Maps: `https://healthandwellnessmaps.com/who-did-you-help/`. A sync workflow in `platinum00001/healthandwellnessmaps.com` copies these files there. Paths inside the site are relative, so the same files also work at `https://platinum00001.github.io/who-did-you-help/`. There is no `CNAME` in this repo and no build step. Privacy: `https://healthandwellnessmaps.com/who-did-you-help/privacy.html`. Data deletion: `https://healthandwellnessmaps.com/who-did-you-help/data-deletion.html`.

## Fonts

Fraunces and Figtree are included under the SIL Open Font License. See `fonts/OFL-Fraunces.txt` and `fonts/OFL-Figtree.txt`.
