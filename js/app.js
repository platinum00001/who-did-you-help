(function () {
  "use strict";

  var store = window.WDYHStore;
  var content = store.content();
  var strings = content.strings || {};
  var shown = 12;
  var filter = "all";
  var feedSig = "";
  var idempotencyKey = "";

  function $(id) { return document.getElementById(id); }

  function text(id, value) {
    var node = $(id);
    if (node && node.textContent !== value) node.textContent = value;
  }

  function typeLabel(id) {
    var type = (content["deed-types"] || []).filter(function (item) { return item.id === id; })[0];
    return type ? type.label : id;
  }

  function selectedType() {
    var pressed = document.querySelector("#deed-chips [aria-pressed='true']");
    return pressed ? pressed.getAttribute("data-type") : "";
  }

  function setType(id) {
    document.querySelectorAll("#deed-chips [data-type]").forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-type") === id ? "true" : "false");
    });
    var type = (content["deed-types"] || []).filter(function (item) { return item.id === id; })[0];
    var extra = $("type-extra");
    extra.replaceChildren();
    if (!type) return;
    if (type.unit) {
      var plural = type.unitPlural || type.unit;
      text("people-label", "How many " + plural + "?");
      $("people-dec").setAttribute("aria-label", "Fewer " + plural);
      $("people-inc").setAttribute("aria-label", "More " + plural);
    } else {
      text("people-label", "How many people were helped?");
      $("people-dec").setAttribute("aria-label", "Fewer people");
      $("people-inc").setAttribute("aria-label", "More people");
    }
    if (type.href && type.blurb) {
      var blurb = document.createElement("p");
      blurb.className = "hint";
      blurb.textContent = type.blurb;
      var link = document.createElement("a");
      link.href = type.href;
      link.textContent = type.linkLabel || type.label;
      link.rel = "noopener noreferrer";
      extra.append(blurb, link);
    } else {
      text("people-label", "How many people were helped?");
      $("people-dec").setAttribute("aria-label", "Fewer people");
      $("people-inc").setAttribute("aria-label", "More people");
      if (type.linksToGive) {
        var give = document.createElement("p");
        give.className = "hint";
        var anchor = document.createElement("a");
        anchor.href = (content["impact-ladder"] || {}).giveUrl || "#";
        anchor.textContent = strings.giveLabel || "Give to Root to Rise";
        give.append(document.createTextNode("To give money, use their page. This deed is not that gift. "), anchor);
        extra.append(give);
      }
    }
  }

  function peopleValue() {
    return Number($("people-value").textContent) || 1;
  }

  function setPeople(next) {
    var max = (content.config && content.config.maxPeople) || 25;
    var value = Math.min(max, Math.max(1, next));
    $("people-value").value = String(value);
    $("people-value").textContent = String(value);
  }

  function show(id, message, kind) {
    var node = $(id);
    if (!message) {
      node.hidden = true;
      node.textContent = "";
      return;
    }
    node.hidden = false;
    node.className = kind;
    node.textContent = message;
    if (kind === "success") node.focus();
  }

  function announce(message) {
    var node = $("announce");
    node.textContent = "";
    window.setTimeout(function () { node.textContent = message; }, 30);
  }

  function renderStats(snap) {
    text("personal-people", String(snap.personalPeople));
    text("personal-unit", snap.personalPeople === 1 ? "person" : "people");
    text("personal-points", String(snap.personalPoints));
    text("personal-meta", snap.level + " · week streak " + snap.streak + " · " + snap.personalDeeds + (snap.personalDeeds === 1 ? " deed" : " deeds"));
    text("personal-note", snap.personalNote);
    if (snap.communityPeople == null) {
      text("community-people", "—");
      text("community-unit", "");
    } else {
      text("community-people", String(snap.communityPeople));
      text("community-unit", snap.communityPeople === 1 ? "person" : "people");
    }
    text("community-note", snap.communityNote);
    var sync = snap.queueLength ? " " + snap.queueLength + " still syncing from this device." : "";
    if (sync) text("community-note", snap.communityNote + sync);
    var badges = $("badge-list");
    badges.replaceChildren();
    snap.badges.forEach(function (badge) {
      var item = document.createElement("p");
      item.className = badge.earned ? "badge earned" : "badge";
      var name = document.createElement("strong");
      name.textContent = badge.name;
      item.append(name, document.createTextNode(" — " + badge.detail + " "), document.createTextNode(badge.earned ? "Earned." : "Not yet."));
      badges.append(item);
    });
    var goal = snap.goal;
    var fill = $("goal-fill");
    var bar = $("goal-bar");
    if (!goal) {
      text("goal-caption", "The shared count didn’t load.");
      fill.style.width = "0%";
      bar.setAttribute("aria-valuenow", "0");
    } else {
      var pct = Math.min(100, Math.round((goal.intoCurrent / goal.target) * 100));
      text("goal-caption", goal.intoCurrent + " of " + goal.target + " people toward the next lap of the meter. " + goal.note);
      fill.style.width = pct + "%";
      bar.setAttribute("aria-valuenow", String(goal.intoCurrent));
      bar.setAttribute("aria-valuemax", String(goal.target));
      var slots = $("sponsor-slots");
      slots.replaceChildren();
      goal.slots.forEach(function (label) {
        var li = document.createElement("li");
        li.textContent = label;
        slots.append(li);
      });
    }
    text("feed-banner", snap.banner);
    text("live-mode", snap.live === "realtime" ? "Updating live." : snap.mode === "remote" ? "Checking for updates every 30 seconds." : "This browser only.");
  }

  function applyFilter(items) {
    if (filter === "all") return items;
    return items.filter(function (item) { return item.kind === filter; });
  }

  function renderFeed(snap) {
    var items = applyFilter(snap.feed);
    var sig = snap.mode + "|" + filter + "|" + shown + "|" + items.map(function (item) {
      return item.id + ":" + (item.reported ? "1" : "0") + ":" + (item.offered ? "1" : "0");
    }).join(",");
    if (sig === feedSig) return;
    var previous = feedSig ? feedSig.split("|").pop().split(",").filter(Boolean).length : items.length;
    feedSig = sig;
    if (items.length > previous) announce((items.length - previous) + " new items");
    var list = $("feed-list");
    list.replaceChildren();
    if (!items.length) {
      var empty = document.createElement("p");
      empty.textContent = snap.mode === "loading" ? "Loading the community feed…" : "Nothing in this filter yet.";
      list.append(empty);
    }
    items.slice(0, shown).forEach(function (item) {
      list.append(renderCard(item));
    });
    var more = $("feed-more");
    if (items.length > shown) {
      more.hidden = false;
      more.textContent = "Show more (" + (items.length - shown) + ")";
    } else {
      more.hidden = true;
    }
  }

  function renderCard(item) {
    var card = document.createElement("article");
    card.className = "feed-card kind-" + item.kind;
    var tags = document.createElement("p");
    tags.className = "meta";
    var kind = document.createElement("span");
    kind.className = "tag";
    kind.textContent = item.kind === "help" ? "Help" : item.kind === "handoff" ? "Handoff" : item.kind.charAt(0).toUpperCase() + item.kind.slice(1);
    tags.append(kind);
    if (item.sample) {
      var sample = document.createElement("span");
      sample.className = "tag sample";
      sample.textContent = "Sample";
      tags.append(document.createTextNode(" "), sample);
    }
    if (item.pending) tags.append(document.createTextNode(" On this device."));
    var title = document.createElement("h3");
    title.textContent = item.title || "A neighbor";
    var body = document.createElement("p");
    body.textContent = item.body || "";
    card.append(tags, title, body);
    var meta = document.createElement("p");
    meta.className = "meta";
    var bits = [];
    if (item.category) bits.push(typeLabel(item.category));
    if (item.town) bits.push(item.town);
    if (item.peopleHelped) bits.push(item.peopleHelped === 1 ? "1 person" : item.peopleHelped + " people");
    if (item.helped) bits.push("Helped " + item.helped);
    if (item.status) bits.push(item.status);
    meta.textContent = bits.join(" · ");
    card.append(meta);
    if (item.kind === "help") {
      var offer = document.createElement("button");
      offer.type = "button";
      offer.className = "button secondary";
      offer.textContent = item.offered ? "Offer noted" : "I can help";
      offer.disabled = !!item.offered;
      offer.addEventListener("click", function () {
        store.offerHelp(item.id, $("display-name").value).then(function (result) {
          var note = strings.coordinator || "A coordinator will connect people.";
          if (item.sample) note = "This is a sample request, so nobody is contacted. " + note;
          if (result && result.remoteError) note += " " + result.remoteError;
          announce(note);
        });
      });
      card.append(offer);
      if (item.offered) {
        var offeredNote = document.createElement("p");
        offeredNote.className = "hint";
        offeredNote.textContent = item.sample
          ? "This is a sample request, so nobody is contacted. " + (strings.coordinator || "")
          : (strings.coordinator || "A coordinator will connect people.");
        card.append(offeredNote);
      }
    }
    if (item.kind === "spotlight" && !item.sample) {
      var report = document.createElement("button");
      report.type = "button";
      report.className = "text-button";
      report.textContent = item.reported ? "Reported" : "Report";
      report.disabled = !!item.reported;
      report.addEventListener("click", function () {
        store.reportSpotlight(item.id).then(function () {
          announce("Reported. Three reports hide a spotlight until an admin reviews it.");
        });
      });
      card.append(report);
    }
    return card;
  }

  function render(snap) {
    renderStats(snap);
    renderFeed(snap);
  }

  function bindChips(container, onPick) {
    container.addEventListener("click", function (event) {
      var button = event.target.closest("button");
      if (!button) return;
      onPick(button.getAttribute("data-type") || button.getAttribute("data-filter"));
    });
  }

  function init() {
    text("tagline", strings.tagline || "");
    text("lede", strings.lede || "");
    text("privacy-note", strings.privacyNote || "");
    text("emergency-text", strings.emergency || "");
    text("points-explain", strings.pointsExplain || "");
    text("not-money", strings.notMoney || "");
    text("help-note", strings.helpNote || "");
    text("spotlight-note", strings.spotlightNote || "");
    text("feed-intro", strings.feedIntro || "");
    var ladder = content["impact-ladder"] || {};
    text("impact-intro", ladder.intro || "");
    var rungs = $("impact-rungs");
    (ladder.rungs || []).forEach(function (rung) {
      var li = document.createElement("li");
      li.textContent = rung.deeds + " deeds: " + rung.text;
      rungs.append(li);
    });
    var give = $("give-link");
    give.href = ladder.giveUrl;
    give.textContent = strings.giveLabel || "Give to Root to Rise";

    var deedChips = $("deed-chips");
    var helpChips = $("help-chips");
    (content["deed-types"] || []).forEach(function (type) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.setAttribute("data-type", type.id);
      button.setAttribute("aria-pressed", "false");
      button.textContent = type.label;
      deedChips.append(button);
      if (!type.href) {
        var help = button.cloneNode(true);
        helpChips.append(help);
      }
    });
    bindChips(deedChips, setType);
    var helpType = "";
    bindChips(helpChips, function (id) { helpType = id; setPressed(helpChips, id); });

    (content["feed-types"] || []).forEach(function (item) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.setAttribute("data-filter", item.id);
      button.setAttribute("aria-pressed", item.id === "all" ? "true" : "false");
      button.textContent = item.label;
      $("filters").append(button);
    });
    bindChips($("filters"), function (id) {
      filter = id;
      shown = 8;
      setPressed($("filters"), id, "data-filter");
      feedSig = "";
      render(store.getSnapshot());
    });

    var snap = store.getSnapshot();
    $("town").value = snap.preferences.town;
    $("display-name").value = snap.preferences.displayName;
    $("help-town").value = snap.preferences.town;
    $("spot-town").value = snap.preferences.town;
    var today = new Date();
    var todayValue = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    $("deed-date").value = todayValue;
    $("deed-date").max = todayValue;
    setPeople(1);

    var params = new URLSearchParams(window.location.search);
    if (params.get("town")) {
      $("town").value = params.get("town");
      $("help-town").value = params.get("town");
      $("spot-town").value = params.get("town");
    }
    if (params.get("key")) idempotencyKey = params.get("key");
    if (params.get("deed")) {
      setType(params.get("deed"));
      var form = $("log-deed");
      if (form && form.scrollIntoView) form.scrollIntoView();
    }

    $("people-dec").addEventListener("click", function () { setPeople(peopleValue() - 1); });
    $("people-inc").addEventListener("click", function () { setPeople(peopleValue() + 1); });

    $("deed-form").addEventListener("submit", function (event) {
      event.preventDefault();
      show("deed-error", "");
      show("deed-success", "");
      var button = $("deed-submit");
      button.disabled = true;
      store.logDeed({
        honeypot: $("company").value,
        category: selectedType(),
        description: $("description").value,
        peopleCount: peopleValue(),
        town: $("town").value,
        date: $("deed-date").value,
        displayName: $("display-name").value,
        who: $("who").value,
        idempotencyKey: idempotencyKey
      }).then(function (result) {
        button.disabled = false;
        idempotencyKey = "";
        if (!result.ok) {
          show("deed-error", result.error, "alert");
          return;
        }
        if (result.ignored) return;
        var message = "Saved on this device. You helped " + result.people + (result.people === 1 ? " person" : " people") + " and earned " + result.points + " points.";
        if (result.newBadges && result.newBadges.length) message += " Badge earned: " + result.newBadges.join(", ") + ".";
        if (result.remote === "saved" && result.feedVisible === false) message += " It counts toward the community total and is waiting for a quick look before the feed.";
        else if (result.remote === "saved") message += " It’s on the shared list. Who you helped stays on this device.";
        else if (result.remote === "queued") message += " The shared list will be tried again. " + (result.remoteError || "");
        else message += " Connect Supabase when you want this on the shared total.";
        show("deed-success", message, "success");
        announce(message);
        $("description").value = "";
        $("who").value = "";
        setPeople(1);
        setType("");
      });
    });

    $("help-form").addEventListener("submit", function (event) {
      event.preventDefault();
      store.submitHelp({
        honeypot: $("help-company").value,
        need: $("need").value,
        category: helpType,
        town: $("help-town").value
      }).then(function (result) {
        if (!result.ok) {
          show("help-error", result.error, "alert");
          return;
        }
        show("help-error", "");
        show("help-success", "Request saved. It is public only after a coordinator approves it, and it never includes a phone number or email.", "success");
        $("need").value = "";
      });
    });

    $("spot-form").addEventListener("submit", function (event) {
      event.preventDefault();
      store.submitSpotlight({
        honeypot: $("spot-company").value,
        name: $("spot-name").value,
        town: $("spot-town").value,
        what: $("spot-what").value,
        displayName: $("display-name").value
      }).then(function (result) {
        if (!result.ok) {
          show("spot-error", result.error, "alert");
          return;
        }
        show("spot-error", "");
        show("spot-success", "Spotlight saved. It shows right away, without links or contact details.", "success");
        $("spot-name").value = "";
        $("spot-what").value = "";
      });
    });

    $("feed-more").addEventListener("click", function () {
      shown += 8;
      feedSig = "";
      render(store.getSnapshot());
    });

    $("reset-demo").addEventListener("click", function () {
      var ok = window.confirm("This clears deeds, requests, and spotlights saved in this browser. It does not delete anything on the shared list.");
      if (!ok) return;
      store.resetDemo();
      show("deed-success", "This browser was reset to the sample stories.", "success");
    });

    var facebook = $("facebook-login");
    facebook.addEventListener("click", function () {
      store.signInWithFacebook().then(function (result) {
        if (!result.ok) announce(result.error);
      });
    });

    $("theme-select").addEventListener("change", function (event) {
      var theme = event.target.value;
      document.documentElement.setAttribute("data-theme", theme);
      try { localStorage.setItem("wdyh.theme", theme); } catch (_err) { /* ignore */ }
    });
    $("theme-select").value = document.documentElement.getAttribute("data-theme") || "rtr";

    store.onChange(render);
    render(store.getSnapshot());
    store.init().then(function (ready) {
      if (ready.facebookLogin) facebook.hidden = false;
      render(ready);
    });
  }

  function setPressed(container, id, attr) {
    var name = attr || "data-type";
    container.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute(name) === id ? "true" : "false");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
