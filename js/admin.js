(function () {
  "use strict";

  var status = document.getElementById("login-status");
  var queue = document.getElementById("queue");
  var config = window.WDYH_CONFIG || {};
  var client = null;

  function note(message) { status.textContent = message; }

  function button(label, action, id) {
    var node = document.createElement("button");
    node.type = "button";
    node.className = "button secondary";
    node.textContent = label;
    node.addEventListener("click", function () {
      client.schema("wdyh").rpc("admin_act", { p_action: action, p_id: id }).then(function (result) {
        if (result.error || (result.data && result.data.ok === false)) {
          note((result.data && result.data.error) || "That action failed.");
          return;
        }
        loadQueue();
      });
    });
    return node;
  }

  function section(title, rows, render) {
    var card = document.createElement("section");
    card.className = "card panel";
    var heading = document.createElement("h2");
    heading.textContent = title;
    card.append(heading);
    if (!rows.length) {
      var empty = document.createElement("p");
      empty.textContent = "None waiting.";
      card.append(empty);
      return card;
    }
    rows.forEach(function (row) { card.append(render(row)); });
    return card;
  }

  function line(row) {
    var p = document.createElement("p");
    p.textContent = row;
    return p;
  }

  function loadQueue() {
    client.schema("wdyh").rpc("admin_queue").then(function (result) {
      queue.replaceChildren();
      if (result.error || !result.data || result.data.ok === false) {
        note((result.data && result.data.error) || "This account is not in site_admins.");
        return;
      }
      var data = result.data;
      note("Signed in.");
      queue.append(section("Held deeds", data.deeds || [], function (row) {
        var wrap = document.createElement("div");
        wrap.append(line(row.deed_type + " · " + row.town + " · " + row.note));
        wrap.append(button("Show on the feed", "show_deed", row.id), button("Hide", "hide_deed", row.id));
        return wrap;
      }));
      queue.append(section("Spotlights", data.spotlights || [], function (row) {
        var wrap = document.createElement("div");
        wrap.append(line(row.name + " — " + row.what));
        wrap.append(button("Hide", "hide_spotlight", row.id), button("Unhide", "unhide_spotlight", row.id), button("Star and queue post", "star_spotlight", row.id));
        return wrap;
      }));
      queue.append(section("Help requests", data.help || [], function (row) {
        var wrap = document.createElement("div");
        wrap.append(line(row.category + " · " + row.town + " · " + row.need + " · " + (row.approved ? "approved" : "waiting")));
        wrap.append(button("Approve", "approve_help", row.id), button("Matched", "match_help", row.id), button("Done", "done_help", row.id));
        return wrap;
      }));
      queue.append(section("Offers to help", data.offers || [], function (row) {
        return line((row.helper_label || "Someone") + " offered on request " + row.request_id);
      }));
      queue.append(section("Handoffs", data.handoffs || [], function (row) {
        var wrap = document.createElement("div");
        wrap.append(line(row.town + (row.confirmed ? " · confirmed" : " · not confirmed")));
        wrap.append(button("Confirm and queue post", "confirm_handoff", row.id));
        return wrap;
      }));
      queue.append(section("Outbox", data.outbox || [], function (row) {
        var wrap = document.createElement("div");
        var message = row.payload && row.payload.message ? row.payload.message : row.kind;
        wrap.append(line(row.status + " · " + message));
        wrap.append(button("Approve post", "approve_outbox", row.id), button("Skip", "skip_outbox", row.id));
        return wrap;
      }));
    });
  }

  if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) {
    note("Add the Supabase URL and anon key in js/config.js before using review.");
    return;
  }

  var script = document.createElement("script");
  script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js";
  script.onload = function () {
    client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
      auth: { detectSessionInUrl: true }
    });
    client.auth.getSession().then(function (result) {
      if (result.data.session) loadQueue();
    });
    document.getElementById("login").addEventListener("submit", function (event) {
      event.preventDefault();
      client.auth.signInWithOtp({
        email: document.getElementById("email").value,
        options: { emailRedirectTo: window.location.href.split("#")[0] }
      }).then(function (result) {
        note(result.error ? "The sign-in email did not send." : "Check your email for the sign-in link.");
      });
    });
  };
  document.head.appendChild(script);
})();
