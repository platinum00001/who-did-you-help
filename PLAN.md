# Who Did You Help? — Plan (v1, revised Dec 5, 2026)

**Tagline:** Count the people you help. Every deed adds up for Cape Cod.

Part of a two-site set with its sister project **Clubs for Love** (see below). Revised after Site Reviewer's review (`/workspace/site-review/who-did-you-help.md`, 32 items). Status: plan plus a prototype in progress. Nothing is live.

## Core features
1. **One-tap deed log**: a big "I helped someone" button, preset chips (from `content/deed-types.json`), a stepper for people helped (default 1, capped at 25 per deed), and town and date prefilled from your last entry. "Who" is optional, defaults to "a neighbor", and private details aren't allowed.
2. **Counters**: your own "How many people did I help?" total stays on your device. The community total comes from one server-side counter row that a trigger keeps up to date, so nobody can script it.
3. **Points that reward consistency**: points come mainly from separate deeds, with small bonuses for variety and your first deed of the day. The number of people helped carries little weight, and "people helped" shows separately from points. Streaks run weekly and forgive a missed week. Helper of the Week goes to the most separate days or deeds, not the biggest claimed number. The weights live in `content/points.json`.
4. **Donations, honestly**: picking a Donation or Food deed links to Root to Rise's real Give page (`https://roottorisema.org/give/?ref=wdyh`), its wish list, and its impact ladder (`content/impact-ladder.json`). The community-to-donation meter reads from `content/sponsors.json`, where each sponsor's status is placeholder or confirmed. A placeholder shows only "Sponsor coming soon", never a name or dollar amount. The site doesn't claim that points raise money until James confirms a sponsor.
5. **Request help**: town only, scrubbed of addresses, phone numbers and emails. Every request is screened before it goes public. "I can help" goes to a coordinator queue and never shows anyone's contact details. Requests move Open, then Matched, then Done, and expire after 14 days. A banner says "Not for emergencies" and points to 988, 211 and 911.
6. **Charity spotlights**: these go public right away, as James wants. Links, phone numbers and emails are stripped out, and there's a Report button. A spotlight hides itself after 3 reports until an admin reviews it, and admins have a hide switch.
7. **One live newsfeed**: deeds, spotlights, help requests, milestones and golf club handoffs in one newest-first stream, with filter chips. Each item type follows exactly one rule (below). New posts arrive in real time, with a check every 30 seconds as a fallback. Screen readers hear a polite "N new items" notice.
8. **Golf club handoffs**: a handoff through Clubs for Love counts as a deed and can show in the feed (see the sister project section).

## Moderation: one rule per feed type
| Type | Counts toward totals | Shows in feed | Facebook-eligible |
|---|---|---|---|
| Deed | Right away (validated) | Right away if it passes the auto-filter; held for approval if flagged | No |
| Golf club handoff | Right away, as a deed (validated) | Only once confirmed and opted in; town and optional first name only | Only after an admin approves it |
| Charity spotlight | No | Right away; hides after 3 reports; admin can hide | Only after an admin approves or stars it |
| Help request | No | Only after a coordinator approves; never with contact details | Never |
| Milestone | Made by the system | Right away | Yes, through the outbox |

The auto-filter catches links, emails, phone numbers, street addresses, words from a profanity list (kept in a JSON file) and all-caps spam. `admin.html` uses magic-link login, checks the existing `site_admins` table, and has Approve, Hide and Star buttons.

## Data and security
- **Own schema `wdyh`** in the shared james-sites Supabase project, matching the one-schema-per-app pattern (clubs4love, rtr_app and others), and exposed in the API settings.
- **Validated writes only**: the browser never inserts straight into tables. All writes go through database functions or one server-side function that validate and length-limit input, cap people helped per deed and deeds per device per day, rate-limit by device token, use a unique key per submission so retries don't double count, and check a hidden spam-trap field (Cloudflare Turnstile optional).
- **Reads**: the public can read only approved, redacted views. Nothing in a table that holds contact info is ever publicly readable.
- **Keeping it awake**: a free GitHub Action pings the database weekly so the free project doesn't pause. An offline queue retries failed submissions with the same per-submission key.
- Personal counts, points and badges stay in each person's browser.

## Facebook: an outbox with human approval
- An `outbox` table (channel, payload, status, approved_by, approved_at) feeds one server-side function that does the posting.
- The on/off switch is a server-side settings row, off by default, not just a flag in the site's code. The Page token lives only in server secrets.
- Only major milestones, challenge launches and admin-approved spotlights get queued. James approves or skips each one on a review page. Even after auto-posting is turned on, approving each post stays the default, unless he switches a type to automatic.
- The target is James's Facebook Page, since Meta no longer lets apps post into Groups. The outbox can add Buffer, X or email later.
- Facebook Login stays hidden until it's enabled. Meta's app review needs the privacy policy and data-deletion pages, which get built anyway.

## Sister project: Clubs for Love
- **What it is:** Clubs for Love finds new homes for donated **golf clubs**. James's tagline: *"Giving someone's golf clubs away can be personal. Let us find a home for your golf clubs."*
- **Live:** https://platinum00001.github.io/clubs-for-love/ (repo `platinum00001/clubs-for-love`, Supabase schema `clubs4love`, planned email clubs4lovema@gmail.com, with a Facebook Page). Its repo has a CNAME file set to `clubsforlove.com`.
- **Tone:** warm and personal. These may be a loved one's clubs, so the copy honors the person and the story ("Dad's clubs found a new home"), never sounds transactional, and lets donors share as much or as little as they want.
- **How the two sites connect:**
  - **A handoff counts as a deed.** Donating or rehoming a set of golf clubs counts as a Who Did You Help deed (type `golf-clubs`, counted as 1 person helped per set). Clubs for Love's thank-you page offers "Count this as a deed" and opens the one-tap deed log, prefilled. Once both sites share the database, a confirmed handoff can record the deed automatically, through the same validated write path, so it can't be double counted.
  - **Cross-links:** both sites share an "Our sites" header and footer link. Who Did You Help's `golf-clubs` deed chip links to Clubs for Love's donate page, and Clubs for Love links back to "See all the good happening on Cape Cod".
  - **Club handoffs in the feed:** a new `handoff` feed type shows posts like "A set of clubs found a new home in Mashpee". By default it shows only the town and an optional first name or role ("in memory of her dad"), and only with the donor's opt-in. No addresses, contacts or last names. A handoff appears only once it's confirmed in Clubs for Love's records. Handoffs are Facebook-eligible only after an admin approves them, through the same outbox.

## Shared theme and design tokens
- One `theme/tokens.css` defines every color, font, radius, shadow and spacing step as a CSS variable. Component styles use no hard-coded colors.
- `theme/themes.json` defines `rtr` (the default: moss #2f5c40, cream #f4efe4, gold focus #f0c75e, Fraunces and Figtree), `harbour` (slate and teal, with the teal darkened to #2f6f6a so it passes contrast), `night`, and a `clubs` variant for Clubs for Love.
- A tiny script in the page head applies `?theme=`, then the saved choice, then the default from config, before the page draws, so there's no flash.
- Both sites load the same tokens file, either copied in by a small GitHub Action or served from one shared repo (for example `platinum00001/site-theme` on GitHub Pages). Restyling both sites means editing one file.
- `styleguide.html` shows every component in every theme with a contrast readout. `compare.html` shows two themes side by side at phone width.

## Content and config, kept out of the code
`content/*.json` holds the deed types, badges, levels, milestones, challenges, sponsors, impact ladder, points, strings and feed types, plus a `config.json` of feature flags, so adding a badge or changing copy never touches the code. A GitHub Action checks the JSON files on every push.

## Free stack
GitHub repo, GitHub Pages (static, no build step), Supabase free tier, and GitHub Actions. No Netlify or Vercel.

## Build order
Foundations first (tokens and theme, content and config, validated writes, moderation rules, schema hygiene), then the quick wins (one-tap log, seeded feed and goals, "your impact" line, Give link), then the feed, sharing and the golf club handoff link, then the rest. Validated writes and moderation must land before any public launch or Facebook post.

## Open questions for James
1. Clubs for Love is confirmed as golf clubs. Should the README's "a first bag for someone in recovery" angle stay? (Asked; waiting on the answer.)
2. Keep the repo public (free Pages needs that) or make it private until launch?

## Rules
Nothing goes public to outside people, sponsors or funders without James's OK. The site goes live on GitHub Pages, and Facebook posting gets switched on, only after James approves each one.
