/* Data access for Who Did You Help?
   The page should call window.WDYHStore only.

   Personal deeds, points, and badges stay in localStorage.
   The name of who you helped is never sent to Supabase.

   When js/config.js has a URL and anon key, shared writes go through
   wdyh RPC functions (never a direct table insert) and reads use the
   redacted views. Empty config uses this browser and the sample stories. */
(function (global) {
  "use strict";

  var STORAGE_KEY = "wdyh.personal.v1";
  var DEVICE_KEY = "wdyh.device";
  var SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js";

  var memory = null;
  var client = null;
  var mode = hasRemoteConfig() ? "loading" : "local";
  var remoteFeed = [];
  var remoteTotals = null;
  var remoteError = "";
  var live = "off";
  var bootPromise = Promise.resolve();
  var listeners = [];
  var pollTimer = 0;
  var channel = null;

  function content() {
    return global.WDYH_CONTENT || {};
  }

  function rules() {
    var points = content().points || {};
    var flags = content().config || {};
    return {
      perDeed: Number(points.perDeed) || 10,
      perPerson: Number(points.perPerson) || 1,
      peoplePointCap: Number(points.peoplePointCap) || 3,
      firstOfDay: Number(points.firstOfDay) || 5,
      varietyBonus: Number(points.varietyBonus) || 3,
      weeklyStreakBonus: Number(points.weeklyStreakBonus) || 5,
      helperDays: Number(points.helperOfWeekDistinctDays) || 3,
      tenPeople: Number(points.tenPeopleBadge) || 10,
      maxPeople: Number(flags.maxPeople) || 25,
      deedsPerDay: Number(flags.deedsPerDevicePerDay) || 10,
      pollSeconds: Number(flags.pollSeconds) || 30,
      defaultTown: flags.defaultTown || "Falmouth, MA"
    };
  }

  function cfg() {
    var raw = global.WDYH_CONFIG || {};
    return {
      url: String(raw.SUPABASE_URL || "").trim(),
      anonKey: String(raw.SUPABASE_ANON_KEY || "").trim(),
      facebookLogin: raw.FACEBOOK_LOGIN_ENABLED === true
    };
  }

  function hasRemoteConfig() {
    var c = cfg();
    return !!(c.url && c.anonKey);
  }

  function emit() {
    var snap = getSnapshot();
    listeners.forEach(function (fn) {
      try { fn(snap); } catch (_err) { /* keep going */ }
    });
  }

  function uid() {
    if (global.crypto && global.crypto.randomUUID) return global.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (ch) {
      var n = Math.random() * 16 | 0;
      return (ch === "x" ? n : (n & 0x3 | 0x8)).toString(16);
    });
  }

  function deviceToken() {
    try {
      var existing = global.localStorage.getItem(DEVICE_KEY);
      if (existing && existing.length >= 20) return existing;
      var created = uid() + uid();
      global.localStorage.setItem(DEVICE_KEY, created.slice(0, 72));
      return global.localStorage.getItem(DEVICE_KEY);
    } catch (_err) {
      return uid() + uid();
    }
  }

  function isoDate(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, "0");
    var d = String(date.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function todayIso() { return isoDate(new Date()); }

  function parseIso(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) return null;
    return date;
  }

  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function startOfWeek(date) {
    var day = date.getDay();
    var offset = day === 0 ? -6 : 1 - day;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  }

  function trim(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function keepLines(value) {
    return String(value == null ? "" : value).replace(/\r\n/g, "\n").trim();
  }

  function piiProblem(value) {
    var text = String(value || "");
    if (!text) return "";
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) return "email";
    if (/https?:\/\//i.test(text) || /\bwww\./i.test(text) || /javascript:|data:/i.test(text)) return "link";
    if (/\d(?:[\s().-]*\d){6,}/.test(text)) return "phone";
    if (/\d{1,6}\s+\S+(?:\s+\S+){0,3}\s+(street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct)\b/i.test(text)) return "address";
    if (/\bP\.?\s*O\.?\s*Box\b/i.test(text)) return "address";
    return "";
  }

  function isBlocked(value) {
    var text = String(value || "").toLowerCase();
    var terms = (content().profanity && content().profanity.terms) || [];
    return terms.some(function (term) {
      var pattern = new RegExp("\\b" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
      return pattern.test(text);
    });
  }

  function isShouting(value) {
    var letters = String(value || "").replace(/[^A-Za-z]/g, "");
    if (letters.length < 12) return false;
    var upper = letters.replace(/[^A-Z]/g, "").length;
    return upper / letters.length >= 0.8;
  }

  function privacyMessage() {
    return "Leave out phone numbers, email addresses, street addresses, and web links. “A neighbor” is enough.";
  }

  function emptyState() {
    return {
      deeds: [],
      spotlights: [],
      requests: [],
      offers: {},
      reports: {},
      queue: [],
      preferences: { town: rules().defaultTown, displayName: "" }
    };
  }

  function loadState() {
    if (memory) return memory;
    memory = emptyState();
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return memory;
      var parsed = JSON.parse(raw);
      ["deeds", "spotlights", "requests", "queue"].forEach(function (key) {
        if (Array.isArray(parsed[key])) memory[key] = parsed[key];
      });
      if (parsed.offers) memory.offers = parsed.offers;
      if (parsed.reports) memory.reports = parsed.reports;
      if (parsed.preferences) memory.preferences = Object.assign(memory.preferences, parsed.preferences);
    } catch (_err) {
      memory = emptyState();
    }
    return memory;
  }

  function saveState() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function personalDeeds() {
    return loadState().deeds.filter(function (deed) { return deed && !deed.sample; });
  }

  function isEarlier(a, b) {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt;
    return String(a.id) < String(b.id);
  }

  function weeklyStreak(deeds, now) {
    var active = {};
    deeds.forEach(function (deed) {
      var parsed = parseIso(deed.date);
      if (parsed) active[isoDate(startOfWeek(parsed))] = true;
    });
    var cursor = startOfWeek(now || new Date());
    if (!active[isoDate(cursor)]) cursor = addDays(cursor, -7);
    var streak = 0;
    var forgave = false;
    var guard = 0;
    while (guard < 120) {
      guard += 1;
      var key = isoDate(cursor);
      if (active[key]) {
        streak += 1;
        forgave = false;
        cursor = addDays(cursor, -7);
        continue;
      }
      if (!forgave) {
        forgave = true;
        cursor = addDays(cursor, -7);
        continue;
      }
      break;
    }
    return streak;
  }

  function pointsFor(deed, allDeeds) {
    var rule = rules();
    var prior = allDeeds.filter(function (other) {
      return other.id === deed.id || isEarlier(other, deed);
    });
    var points = rule.perDeed + Math.min(deed.peopleCount, rule.peoplePointCap) * rule.perPerson;
    var lines = [
      { label: "This deed", points: rule.perDeed },
      { label: "People helped (small weight)", points: Math.min(deed.peopleCount, rule.peoplePointCap) * rule.perPerson }
    ];
    var earlierToday = prior.some(function (other) {
      return other.id !== deed.id && other.date === deed.date;
    });
    if (!earlierToday) {
      points += rule.firstOfDay;
      lines.push({ label: "First deed of the day", points: rule.firstOfDay });
    }
    var parsed = parseIso(deed.date);
    var sameType = prior.some(function (other) {
      if (other.id === deed.id || other.category !== deed.category) return false;
      var otherDate = parseIso(other.date);
      if (!parsed || !otherDate) return false;
      var gap = Math.round((parsed - otherDate) / 86400000);
      return gap >= 0 && gap <= 7;
    });
    if (!sameType) {
      points += rule.varietyBonus;
      lines.push({ label: "A different kind of help", points: rule.varietyBonus });
    }
    if (weeklyStreak(prior, parsed || new Date()) >= 2) {
      points += rule.weeklyStreakBonus;
      lines.push({ label: "Weekly streak", points: rule.weeklyStreakBonus });
    }
    return { points: points, lines: lines };
  }

  function badgeState(deeds) {
    var list = content().badges || [];
    var people = deeds.reduce(function (sum, deed) { return sum + (Number(deed.peopleCount) || 0); }, 0);
    var bounds = startOfWeek(new Date());
    var end = addDays(bounds, 6);
    var days = {};
    deeds.forEach(function (deed) {
      var parsed = parseIso(deed.date);
      if (parsed && parsed >= bounds && parsed <= end) days[deed.date] = true;
    });
    var earned = {
      first: deeds.length >= 1,
      ten: people >= rules().tenPeople,
      week: Object.keys(days).length >= rules().helperDays
    };
    return list.map(function (badge) {
      return {
        id: badge.id,
        name: badge.name,
        detail: badge.detail,
        earned: !!earned[badge.id]
      };
    });
  }

  function levelFor(count) {
    var levels = (content().levels || []).slice().sort(function (a, b) { return a.minDeeds - b.minDeeds; });
    var current = levels[0] || { name: "Getting started", minDeeds: 0 };
    levels.forEach(function (level) {
      if (count >= level.minDeeds) current = level;
    });
    return current.name;
  }

  function samples() {
    var base = new Date();
    base.setHours(12, 0, 0, 0);
    function ago(days) { return base.getTime() - days * 86400000; }
    return {
      deeds: [
        { id: "sample-1", category: "Food", description: "Left a pot of chowder on the porch after a long week.", peopleCount: 2, town: "Falmouth, MA", displayName: "Jordan", who: "my neighbor", createdAt: ago(1) },
        { id: "sample-2", category: "Ride", description: "Gave a ride to an early shift when the bus did not run.", peopleCount: 1, town: "Falmouth, MA", displayName: "Sam", who: "a coworker", createdAt: ago(2) },
        { id: "sample-3", category: "Listened", description: "Sat with someone who needed to talk, and did not rush them.", peopleCount: 1, town: "Woods Hole, MA", displayName: "Riley", who: "", createdAt: ago(3) },
        { id: "sample-4", category: "Chores", description: "Raked a yard before the rain came in.", peopleCount: 1, town: "East Falmouth, MA", displayName: "Casey", who: "a student", createdAt: ago(5) },
        { id: "sample-5", category: "Kindness", description: "Walked a dog while its person was at an appointment.", peopleCount: 1, town: "Mashpee, MA", displayName: "Quinn", who: "my friend", createdAt: ago(6) },
        { id: "sample-6", category: "golf-clubs", description: "A set of golf clubs found a new home.", peopleCount: 1, town: "Falmouth, MA", displayName: "A neighbor", who: "", createdAt: ago(8) }
      ],
      spotlights: [
        { id: "sample-spot", name: "The Saturday Soup Pot (sample)", town: "Falmouth, MA", what: "A fictional example. Neighbors cook one pot of soup and leave it where anyone can take a bowl.", displayName: "A neighbor", createdAt: ago(4) }
      ],
      help: [
        { id: "sample-help", need: "A ride to a morning appointment this week.", category: "Ride", town: "Falmouth, MA", status: "open", createdAt: ago(2) }
      ],
      handoffs: [
        { id: "sample-hand", title: "A set of clubs found a new home in Mashpee", body: "in memory of her dad", town: "Mashpee, MA", peopleHelped: 1, createdAt: ago(0.4) }
      ],
      milestones: [
        { id: "sample-mile", title: "Sample: a community milestone", body: "When the shared count passes 100, 250, 500, or 1,000 people, a note like “Community just passed 100 people helped” is added on its own. It is not a pledge of money.", createdAt: ago(12), peopleHelped: 100 }
      ]
    };
  }

  function deedItem(deed, sample) {
    return {
      id: deed.id,
      kind: deed.category === "golf-clubs" && deed.handoff ? "handoff" : "deed",
      createdAt: deed.createdAt,
      title: deed.displayName || "A neighbor",
      body: deed.description,
      category: deed.category,
      town: deed.town,
      peopleHelped: deed.peopleCount,
      status: "",
      sample: !!sample,
      pending: !sample,
      helped: sample || !hasRemoteConfig() ? (deed.who || "") : "",
      happened: deed.date || ""
    };
  }

  function localFeed() {
    var state = loadState();
    var demo = samples();
    var items = [];
    demo.deeds.forEach(function (deed) { items.push(deedItem(deed, true)); });
    state.deeds.forEach(function (deed) { items.push(deedItem(deed, false)); });
    demo.spotlights.forEach(function (spot) {
      items.push({ id: spot.id, kind: "spotlight", createdAt: spot.createdAt, title: spot.name, body: spot.what, category: "", town: spot.town, peopleHelped: null, displayName: spot.displayName, sample: true, pending: false, reported: false });
    });
    state.spotlights.forEach(function (spot) {
      items.push({ id: spot.id, kind: "spotlight", createdAt: spot.createdAt, title: spot.name, body: spot.what, category: "", town: spot.town, peopleHelped: null, displayName: spot.displayName || "", sample: false, pending: !spot.remote, reported: !!state.reports[spot.id] });
    });
    demo.help.forEach(function (req) {
      items.push({ id: req.id, kind: "help", createdAt: req.createdAt, title: "Help requested", body: req.need, category: req.category, town: req.town, peopleHelped: null, status: "open", sample: true, pending: false, offered: !!state.offers[req.id] });
    });
    state.requests.forEach(function (req) {
      items.push({ id: req.id, kind: "help", createdAt: req.createdAt, title: "Help requested", body: req.need, category: req.category, town: req.town, peopleHelped: null, status: req.status || "open", sample: false, pending: true, offered: !!state.offers[req.id] });
    });
    demo.handoffs.forEach(function (item) {
      items.push({ id: item.id, kind: "handoff", createdAt: item.createdAt, title: item.title, body: item.body, category: "golf-clubs", town: item.town, peopleHelped: item.peopleHelped, sample: true, pending: false });
    });
    demo.milestones.forEach(function (item) {
      items.push({ id: item.id, kind: "milestone", createdAt: item.createdAt, title: item.title, body: item.body, category: "", town: "", peopleHelped: item.peopleHelped, sample: true, pending: false });
    });
    items.sort(function (a, b) { return b.createdAt - a.createdAt; });
    return items;
  }

  function remoteItems() {
    var state = loadState();
    return remoteFeed.map(function (row) {
      var created = Date.parse(row.created_at);
      return {
        id: row.id,
        kind: row.kind,
        createdAt: isNaN(created) ? Date.now() : created,
        title: row.title || "",
        body: row.body || "",
        category: row.deed_type || "",
        town: row.town || "",
        peopleHelped: row.people_helped == null ? null : Number(row.people_helped),
        status: row.status || "",
        happened: row.happened_on || "",
        sample: false,
        pending: false,
        helped: "",
        reported: !!state.reports[row.id],
        offered: !!state.offers[row.id]
      };
    }).sort(function (a, b) { return b.createdAt - a.createdAt; });
  }

  function samplePeople() {
    return samples().deeds.reduce(function (sum, deed) { return sum + deed.peopleCount; }, 0);
  }

  function getSnapshot() {
    var state = loadState();
    var mine = personalDeeds();
    var personalPeople = mine.reduce(function (sum, deed) { return sum + (Number(deed.peopleCount) || 0); }, 0);
    var personalPoints = mine.reduce(function (sum, deed) { return sum + pointsFor(deed, mine).points; }, 0);
    var strings = content().strings || {};
    var communityPeople = null;
    var communityDeeds = null;
    var feed = [];
    var banner = strings.sampleBanner || "";
    var communityNote = strings.communityLocalNote || "";

    if (mode === "remote" && remoteTotals) {
      communityPeople = remoteTotals.totalPeople;
      communityDeeds = remoteTotals.totalDeeds;
      feed = remoteItems();
      banner = strings.remoteBanner || "";
      communityNote = strings.communityRemoteNote || "";
    } else if (mode === "loading") {
      banner = strings.loadingBanner || "";
      communityNote = "Loading the shared total…";
    } else if (mode === "error") {
      feed = localFeed();
      banner = remoteError || strings.syncBanner || "";
      communityNote = "Shared total unavailable.";
    } else {
      communityPeople = samplePeople() + personalPeople;
      communityDeeds = samples().deeds.length + mine.length;
      feed = localFeed();
    }

    var goal = null;
    var sponsors = content().sponsors || {};
    if (communityPeople != null) {
      var target = Number(sponsors.meterGoal) || 100;
      goal = {
        target: target,
        people: communityPeople,
        intoCurrent: communityPeople % target,
        note: sponsors.honestNote || "",
        slots: (sponsors.sponsors || []).map(function (slot) {
          if (slot.status === "confirmed" && slot.name) return slot.name;
          return strings.sponsorLine || "Sponsor coming soon";
        })
      };
    }

    return {
      mode: mode,
      live: live,
      remoteError: remoteError,
      facebookLogin: cfg().facebookLogin && !!client,
      queueLength: state.queue.length,
      personalPeople: personalPeople,
      personalPoints: personalPoints,
      personalDeeds: mine.length,
      streak: weeklyStreak(mine, new Date()),
      level: levelFor(mine.length),
      communityPeople: communityPeople,
      communityDeeds: communityDeeds,
      badges: badgeState(mine),
      goal: goal,
      feed: feed,
      banner: banner,
      communityNote: communityNote,
      personalNote: strings.personalNote || "",
      preferences: {
        town: state.preferences.town || rules().defaultTown,
        displayName: state.preferences.displayName || ""
      },
      rules: rules()
    };
  }

  function remember(town, displayName) {
    var state = loadState();
    if (town) state.preferences.town = town;
    if (displayName) state.preferences.displayName = displayName;
    saveState();
  }

  function deedType(id) {
    return (content()["deed-types"] || []).filter(function (item) { return item.id === id; })[0] || null;
  }

  function validateDeed(input) {
    var type = deedType(trim(input.category));
    var rule = rules();
    var note = keepLines(input.description);
    var town = trim(input.town) || rule.defaultTown;
    var displayName = trim(input.displayName);
    var who = trim(input.who);
    var date = trim(input.date) || todayIso();
    var people = Number(input.peopleCount);
    if (!type) return { ok: false, field: "category", error: "Choose what kind of help it was." };
    if (!note) note = type.defaultNote || "Helped someone nearby.";
    if (note.length > 280) return { ok: false, field: "description", error: "Please keep the story to 280 characters." };
    if (!Number.isInteger(people) || people < 1 || people > rule.maxPeople) {
      return { ok: false, field: "people", error: "Use a whole number from 1 to " + rule.maxPeople + "." };
    }
    if (town.length > 60) return { ok: false, field: "town", error: "Please keep the town short." };
    if (who.length > 48) return { ok: false, field: "who", error: "A first name or a few words is enough." };
    if (displayName.length > 40) return { ok: false, field: "displayName", error: "Please keep your display name to 40 characters." };
    var parsed = parseIso(date);
    if (!parsed) return { ok: false, field: "date", error: "Choose a real date." };
    var today = new Date();
    today.setHours(23, 59, 59, 999);
    if (parsed > today) return { ok: false, field: "date", error: "That date is still in the future." };
    var oldest = new Date();
    oldest.setFullYear(oldest.getFullYear() - 5);
    if (parsed < oldest) return { ok: false, field: "date", error: "Pick a date within the last five years." };
    var problemField = piiProblem(who) ? "who" : piiProblem(note) ? "description" : piiProblem(displayName) ? "displayName" : piiProblem(town) ? "town" : "";
    if (problemField) return { ok: false, field: problemField, error: privacyMessage() };
    if (isBlocked(note) || isShouting(note)) {
      return { ok: false, field: "description", error: "Please rephrase that in plain, kind words. Shouting and rough language wait for a person to review them, so this version asks you to edit first." };
    }
    var todayCount = personalDeeds().filter(function (deed) { return deed.loggedOn === todayIso(); }).length;
    if (!hasRemoteConfig() && todayCount >= rule.deedsPerDay) {
      return { ok: false, field: "description", error: "That is enough deeds from this device for today." };
    }
    return {
      ok: true,
      value: { who: who, category: type.id, description: note, peopleCount: people, town: town, date: date, displayName: displayName }
    };
  }

  function rpcArgs(value, key) {
    return {
      p_idempotency_key: key,
      p_device_token: deviceToken(),
      p_honeypot: value.honeypot || "",
      p_deed_type: value.category,
      p_note: value.description,
      p_town: value.town,
      p_people: value.peopleCount,
      p_display_name: value.displayName || null,
      p_happened_on: value.date
    };
  }

  function storeDeed(value, key) {
    var state = loadState();
    if (state.deeds.some(function (deed) { return deed.id === key; })) return;
    var before = badgeState(personalDeeds()).filter(function (badge) { return badge.earned; }).map(function (badge) { return badge.id; });
    state.deeds.push({
      id: key,
      who: value.who || "",
      category: value.category,
      description: value.description,
      peopleCount: value.peopleCount,
      town: value.town,
      date: value.date,
      displayName: value.displayName || "",
      createdAt: Date.now(),
      loggedOn: todayIso(),
      sample: false
    });
    remember(value.town, value.displayName);
    var scored = pointsFor(state.deeds[state.deeds.length - 1], personalDeeds());
    var fresh = badgeState(personalDeeds()).filter(function (badge) {
      return badge.earned && before.indexOf(badge.id) === -1;
    }).map(function (badge) { return badge.name; });
    return { points: scored.points, lines: scored.lines, newBadges: fresh };
  }

  function friendly(error) {
    var msg = String((error && (error.message || error.details)) || "");
    if (/schema cache|could not find|does not exist|PGRST/i.test(msg)) {
      return "The shared list isn’t ready. Add the wdyh schema in the Supabase API settings after running supabase/schema.sql.";
    }
    if (/permission|jwt|row-level/i.test(msg)) return "The shared list refused that save.";
    if (/failed to fetch|network|load/i.test(msg)) return "The shared list didn’t respond. It will retry from this device.";
    return "The shared list didn’t accept that just now.";
  }

  function enqueue(kind, args) {
    var state = loadState();
    state.queue.push({ kind: kind, args: args, at: Date.now() });
    saveState();
  }

  function db() {
    return client.schema("wdyh");
  }

  function callRpc(name, args) {
    return db().rpc(name, args).then(function (result) {
      if (result.error) {
        var failed = new Error(result.error.message || "rpc");
        failed.payload = result.error;
        throw failed;
      }
      return result.data || { ok: false, error: "Empty response." };
    });
  }

  function pullRemote() {
    return db().from("community_totals").select("total_people,total_deeds").single().then(function (totals) {
      if (totals.error) throw totals.error;
      return db().from("feed").select("id,kind,created_at,title,body,town,deed_type,people_helped,status,happened_on").order("created_at", { ascending: false }).limit(60).then(function (feed) {
        if (feed.error) throw feed.error;
        remoteTotals = {
          totalPeople: Number(totals.data.total_people) || 0,
          totalDeeds: Number(totals.data.total_deeds) || 0
        };
        remoteFeed = feed.data || [];
        mode = "remote";
        remoteError = "";
      });
    });
  }

  function subscribe() {
    if (!client || channel) return;
    channel = client.channel("wdyh-live");
    ["community_counter", "feed_signal"].forEach(function (table) {
      channel.on("postgres_changes", { event: "*", schema: "wdyh", table: table }, function () {
        pullRemote().then(emit).catch(function () { /* poll retries */ });
      });
    });
    channel.subscribe(function (status) {
      if (status === "SUBSCRIBED") live = "realtime";
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") live = "polling";
      emit();
    });
  }

  function flushQueue() {
    var state = loadState();
    if (!client || !state.queue.length) return Promise.resolve();
    var pending = state.queue.slice();
    state.queue = [];
    saveState();
    var chain = Promise.resolve();
    pending.forEach(function (item) {
      chain = chain.then(function () {
        return callRpc(item.kind, item.args).catch(function () {
          loadState().queue.push(item);
          saveState();
        });
      });
    });
    return chain.then(function () { return pullRemote(); }).catch(function () { return null; });
  }

  function loadScript() {
    if (global.supabase && global.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = SUPABASE_JS;
      script.async = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error("script")); };
      document.head.appendChild(script);
    });
  }

  function bootstrap() {
    loadState();
    if (!hasRemoteConfig()) {
      mode = "local";
      live = "off";
      return Promise.resolve(getSnapshot());
    }
    mode = "loading";
    return loadScript().then(function () {
      var c = cfg();
      client = global.supabase.createClient(c.url, c.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      return pullRemote();
    }).then(function () {
      live = "polling";
      subscribe();
      pollTimer = global.setInterval(function () {
        flushQueue().then(function () { return pullRemote(); }).then(emit).catch(function () { /* keep last totals */ });
      }, rules().pollSeconds * 1000);
      return flushQueue();
    }).then(function () {
      return getSnapshot();
    }).catch(function () {
      mode = "error";
      live = "off";
      remoteError = (content().strings && content().strings.syncBanner) || "The shared list didn’t load.";
      return getSnapshot();
    });
  }

  function logDeed(input) {
    var honeypot = trim(input && input.honeypot);
    if (honeypot) return Promise.resolve({ ok: true, ignored: true });
    var checked = validateDeed(input || {});
    if (!checked.ok) return Promise.resolve(checked);
    var key = trim(input.idempotencyKey) || uid();
    var value = checked.value;
    value.honeypot = "";
    var args = rpcArgs(value, key);
    if (Object.prototype.hasOwnProperty.call(args, "p_who") || Object.prototype.hasOwnProperty.call(args, "who")) {
      return Promise.resolve({ ok: false, error: "Refusing to send who was helped." });
    }
    function finishLocal(extra) {
      var scored = storeDeed(value, key);
      emit();
      return Object.assign({ ok: true, remote: extra || "skipped", people: value.peopleCount }, scored);
    }
    return Promise.resolve(bootPromise).then(function () {
      if (mode !== "remote" || !client) {
        if (mode === "error" && client) {
          enqueue("log_deed", args);
          return finishLocal("queued");
        }
        return finishLocal("skipped");
      }
      return callRpc("log_deed", args).then(function (data) {
        if (data && data.ignored) return { ok: true, ignored: true };
        if (data && data.ok === false) return { ok: false, field: "description", error: data.error || "Not saved." };
        var scored = storeDeed(value, key);
        return pullRemote().then(function () {
          emit();
          return Object.assign({
            ok: true,
            remote: "saved",
            duplicate: !!(data && data.duplicate),
            feedVisible: data ? data.feed_visible !== false : true,
            people: value.peopleCount
          }, scored);
        });
      }).catch(function (error) {
        enqueue("log_deed", args);
        var scored = storeDeed(value, key);
        emit();
        return Object.assign({ ok: true, remote: "queued", remoteError: friendly(error.payload || error), people: value.peopleCount }, scored);
      });
    });
  }

  function submitSpotlight(input) {
    var name = trim(input.name);
    var town = trim(input.town) || rules().defaultTown;
    var what = keepLines(input.what);
    var displayName = trim(input.displayName);
    if (trim(input.honeypot)) return Promise.resolve({ ok: true, ignored: true });
    if (name.length < 2 || name.length > 80) return Promise.resolve({ ok: false, field: "name", error: "Add the group name." });
    if (!what || what.length > 280) return Promise.resolve({ ok: false, field: "what", error: "Say what they are doing, in 280 characters or fewer." });
    if (piiProblem(name) || piiProblem(what) || piiProblem(town) || piiProblem(displayName)) {
      return Promise.resolve({ ok: false, field: "what", error: "Leave out phone numbers, email addresses, street addresses, and web links." });
    }
    var key = uid();
    var args = {
      p_idempotency_key: key,
      p_device_token: deviceToken(),
      p_honeypot: "",
      p_name: name,
      p_town: town,
      p_what: what,
      p_display_name: displayName || null
    };
    function saveLocal(remoteFlag) {
      loadState().spotlights.push({ id: key, name: name, town: town, what: what, displayName: displayName, createdAt: Date.now(), remote: remoteFlag === "saved" });
      remember(town, displayName);
      saveState();
      emit();
    }
    return Promise.resolve(bootPromise).then(function () {
      if (!client || mode !== "remote") {
        saveLocal("local");
        return { ok: true, remote: "skipped" };
      }
      return callRpc("submit_spotlight", args).then(function (data) {
        if (data && data.ok === false) return { ok: false, field: "what", error: data.error };
        saveLocal("saved");
        return pullRemote().then(function () { emit(); return { ok: true, remote: "saved" }; });
      }).catch(function (error) {
        enqueue("submit_spotlight", args);
        saveLocal("queued");
        return { ok: true, remote: "queued", remoteError: friendly(error.payload || error) };
      });
    });
  }

  function submitHelp(input) {
    var need = keepLines(input.need);
    var category = trim(input.category);
    var town = trim(input.town) || rules().defaultTown;
    if (trim(input.honeypot)) return Promise.resolve({ ok: true, ignored: true });
    var helpType = deedType(category);
    if (!helpType || helpType.href) return Promise.resolve({ ok: false, field: "category", error: "Choose a category." });
    if (!need || need.length > 280) return Promise.resolve({ ok: false, field: "need", error: "Say what you need, briefly." });
    if (piiProblem(need) || piiProblem(town) || isBlocked(need)) {
      return Promise.resolve({ ok: false, field: "need", error: privacyMessage() });
    }
    var key = uid();
    var args = {
      p_idempotency_key: key,
      p_device_token: deviceToken(),
      p_honeypot: "",
      p_need: need,
      p_category: category,
      p_town: town
    };
    function saveLocal() {
      loadState().requests.push({ id: key, need: need, category: category, town: town, createdAt: Date.now(), status: "open" });
      remember(town, "");
      saveState();
      emit();
    }
    return Promise.resolve(bootPromise).then(function () {
      if (!client || mode !== "remote") {
        saveLocal();
        return { ok: true, remote: "skipped" };
      }
      return callRpc("submit_help", args).then(function (data) {
        if (data && data.ok === false) return { ok: false, field: "need", error: data.error };
        saveLocal();
        return { ok: true, remote: "saved" };
      }).catch(function (error) {
        enqueue("submit_help", args);
        saveLocal();
        return { ok: true, remote: "queued", remoteError: friendly(error.payload || error) };
      });
    });
  }

  function offerHelp(id, label) {
    if (!id) return Promise.resolve({ ok: false, error: "Missing request." });
    var clean = trim(label);
    if (piiProblem(clean)) return Promise.resolve({ ok: false, error: privacyMessage() });
    loadState().offers[id] = true;
    saveState();
    emit();
    if (!client || mode !== "remote" || String(id).indexOf("sample-") === 0) {
      return Promise.resolve({ ok: true, remote: "skipped" });
    }
    var args = {
      p_idempotency_key: uid(),
      p_device_token: deviceToken(),
      p_honeypot: "",
      p_request_id: id,
      p_helper_label: clean || null
    };
    return callRpc("offer_help", args).then(function (data) {
      if (data && data.ok === false) return { ok: false, error: data.error };
      return { ok: true, remote: "saved" };
    }).catch(function (error) {
      enqueue("offer_help", args);
      return { ok: true, remote: "queued", remoteError: friendly(error.payload || error) };
    });
  }

  function reportSpotlight(id) {
    if (!id || String(id).indexOf("sample-") === 0) {
      return Promise.resolve({ ok: false, error: "Sample stories stay on this page so you can see the shape of a spotlight." });
    }
    loadState().reports[id] = true;
    saveState();
    emit();
    if (!client || mode !== "remote") return Promise.resolve({ ok: true, remote: "skipped" });
    return callRpc("report_spotlight", {
      p_spotlight_id: id,
      p_device_token: deviceToken(),
      p_honeypot: ""
    }).then(function () {
      return pullRemote().then(function () { emit(); return { ok: true, remote: "saved" }; });
    }).catch(function () {
      return { ok: true, remote: "failed" };
    });
  }

  function resetDemo() {
    var token = deviceToken();
    memory = emptyState();
    saveState();
    try { global.localStorage.setItem(DEVICE_KEY, token); } catch (_err) { /* ignore */ }
    emit();
    return getSnapshot();
  }

  function signInWithFacebook() {
    if (!cfg().facebookLogin) return Promise.resolve({ ok: false, error: "Facebook login is turned off." });
    return Promise.resolve(bootPromise).then(function () {
      if (!client) return { ok: false, error: "Add the Supabase URL and anon key first." };
      return client.auth.signInWithOAuth({
        provider: "facebook",
        options: { redirectTo: global.location.href.split("#")[0] }
      }).then(function (result) {
        if (result.error) return { ok: false, error: "Facebook login didn’t start." };
        return { ok: true };
      });
    });
  }

  global.WDYHStore = {
    init: function () {
      bootPromise = bootstrap();
      return bootPromise;
    },
    onChange: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (item) { return item !== fn; }); };
    },
    getSnapshot: getSnapshot,
    logDeed: logDeed,
    submitSpotlight: submitSpotlight,
    submitHelp: submitHelp,
    offerHelp: offerHelp,
    reportSpotlight: reportSpotlight,
    resetDemo: resetDemo,
    signInWithFacebook: signInWithFacebook,
    content: content,
    rpcArgsFor: rpcArgs,
    deviceToken: deviceToken
  };
})(window);
