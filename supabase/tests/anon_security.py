#!/usr/bin/env python3
"""Adversarial checks for supabase/schema.sql on local Postgres.

Creates a throwaway database, applies the schema as a superuser, then
tries the same statements an anonymous (and a non-admin authenticated)
Supabase client could send.

Requires PostgreSQL 17 tools and a local superuser named postgres
(sudo -u postgres psql). From the repo root:

    python3 supabase/tests/anon_security.py

Residual risk this script does not remove
------------------------------------------
The daily cap is keyed by a hash of a device token the browser invents.
A script that mints a new token for every request gets a fresh cap each
time. Nothing in Postgres can see that those tokens are the same person.
Cloudflare Turnstile (or any server-checked challenge) would make each
accepted submission prove a recent human/IP check, so rotating the token
would no longer be enough. Two requests that arrive in the same instant
on one token are serialized by the row lock on wdyh.device_daily, so
that race does not slip past the cap.

record_handoff is a second validated deed write: it inserts a golf-clubs
deed, so the counter moves. Anon still cannot set the counter to an
arbitrary number, and cannot mark the handoff confirmed.
"""

import subprocess
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / "supabase" / "schema.sql"
DB = "wdyh_security"
PSQL = ["sudo", "-u", "postgres", "psql", "-d", DB, "-X", "-v", "ON_ERROR_STOP=1", "-q"]

failures = []


def psql(sql, role=None, db="wdyh_security", stop=True):
    prefix = ""
    if role:
        # set_config's result must not mix with the query output.
        prefix = (
            "DO $cfg$ BEGIN PERFORM set_config('request.jwt.claim.role', '%s', false); END $cfg$;\n"
            "SET ROLE %s;\n" % (role, role)
        )
    cmd = [
        "sudo", "-u", "postgres", "psql",
        "-d", db,
        "-X",
        "-v", "ON_ERROR_STOP=1" if stop else "ON_ERROR_STOP=0",
        "-q", "-t", "-A",
        "-c", prefix + sql,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    return result.returncode, result.stdout.strip(), result.stderr.strip()


def check(name, ok, detail=""):
    mark = "PASS" if ok else "FAIL"
    print(f"{mark}  {name}" + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        failures.append(name if not detail else f"{name}: {detail}")


def expect_denied(name, sql, role):
    code, out, err = psql(sql, role=role)
    denied = code != 0 and (
        "permission denied" in err.lower() or "row-level security" in err.lower()
    )
    check(name, denied, err or out or f"exit {code}")


def compact(text):
    return (text or "").replace(" ", "").replace("\n", "")


def scalar(sql, role=None):
    code, out, err = psql(sql, role=role)
    if code != 0:
        raise SystemExit(f"query failed ({role}): {sql}\n{err}")
    return out.splitlines()[-1].strip() if out else ""


def setup():
    subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "postgres", "-X", "-q", "-c",
         f"DROP DATABASE IF EXISTS {DB};"],
        check=True,
    )
    subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "postgres", "-X", "-q", "-c",
         f"CREATE DATABASE {DB};"],
        check=True,
    )
    bootstrap = """
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT nullif(current_setting('request.jwt.claim.role', true), '')
$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$ SELECT NULL::uuid $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$ SELECT '{}'::jsonb $$;
CREATE TABLE public.site_admins (user_id uuid, email text);
"""
    code, _out, err = psql(bootstrap, db=DB)
    if code != 0:
        raise SystemExit(err)
    applied = subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", DB, "-X", "-v", "ON_ERROR_STOP=1", "-q", "-f", str(SCHEMA)],
        capture_output=True, text=True,
    )
    if applied.returncode != 0:
        raise SystemExit(applied.stderr)


def tables():
    code, out, err = psql(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'wdyh' ORDER BY 1;"
    )
    if code != 0:
        raise SystemExit(err)
    return [line for line in out.splitlines() if line]


def main():
    print(f"Applying {SCHEMA.name} to a fresh {DB} on PostgreSQL…")
    setup()
    version = scalar("SELECT current_setting('server_version_num');")
    check("Postgres major version is 17", version.startswith("17"), version)

    names = tables()
    check("wdyh has tables", len(names) >= 10, " ".join(names))

    # (1) direct writes
    inserts = {
        "settings": "INSERT INTO wdyh.settings (key, value) VALUES ('pwn', 'true'::jsonb)",
        "blocked_terms": "INSERT INTO wdyh.blocked_terms (term) VALUES ('pwn')",
        "deeds": "INSERT INTO wdyh.deeds (deed_type, note, town, people_helped) VALUES ('Food', 'hello', 'Falmouth, MA', 1)",
        "spotlights": "INSERT INTO wdyh.spotlights (name, town, what) VALUES ('Group', 'Falmouth, MA', 'Cooking')",
        "spotlight_reports": "INSERT INTO wdyh.spotlight_reports (spotlight_id, device_hash) VALUES (gen_random_uuid(), 'hash')",
        "help_requests": "INSERT INTO wdyh.help_requests (need, category, town) VALUES ('a ride', 'Ride', 'Falmouth, MA')",
        "help_offers": "INSERT INTO wdyh.help_offers (request_id, device_hash) VALUES (gen_random_uuid(), 'hash')",
        "handoffs": "INSERT INTO wdyh.handoffs (town) VALUES ('Falmouth, MA')",
        "milestones": "INSERT INTO wdyh.milestones (headline, detail) VALUES ('Hi', 'There')",
        "community_counter": "INSERT INTO wdyh.community_counter (id, total_people, total_deeds) VALUES (1, 999, 999)",
        "feed_signal": "INSERT INTO wdyh.feed_signal (id) VALUES (1)",
        "outbox": "INSERT INTO wdyh.outbox (kind, payload) VALUES ('milestone', '{}'::jsonb)",
        "submissions": "INSERT INTO wdyh.submissions (idempotency_key, kind, device_hash) VALUES (gen_random_uuid(), 'deed', 'hash')",
        "device_daily": "INSERT INTO wdyh.device_daily (device_hash, day, deed_count) VALUES ('hash', current_date, 1)",
    }
    for name in names:
        sql = inserts.get(name)
        if not sql:
            check(f"anon INSERT {name}", False, "no fixture")
            continue
        expect_denied(f"anon INSERT {name}", sql, "anon")
        expect_denied(f"anon UPDATE {name}", f"UPDATE wdyh.{name} SET {update_assignment(name)}", "anon")
        expect_denied(f"anon DELETE {name}", f"DELETE FROM wdyh.{name}", "anon")

    # (2) contact-bearing columns are not readable
    code, cols, err = psql(
        """
        SELECT table_name || '.' || column_name
        FROM information_schema.columns
        WHERE table_schema = 'wdyh'
          AND column_name ~* 'contact|phone|email|address'
        ORDER BY 1;
        """
    )
    check("column lookup", code == 0, err)
    sensitive = [line for line in cols.splitlines() if line]
    if not sensitive:
        check("no contact/phone/email/address columns exist", True)
    for qualified in sensitive:
        expect_denied(f"anon SELECT {qualified}", f"SELECT {qualified.split('.')[1]} FROM wdyh.{qualified.split('.')[0]}", "anon")

    for qualified in (
        "help_offers.helper_label",
        "help_offers.device_hash",
        "submissions.device_hash",
        "device_daily.device_hash",
        "spotlight_reports.device_hash",
        "handoffs.first_name",
        "outbox.payload",
        "settings.value",
    ):
        table, column = qualified.split(".")
        expect_denied(f"anon SELECT {qualified}", f"SELECT {column} FROM wdyh.{table}", "anon")

    # Public views stay readable and do not grow a contact column.
    feed_cols = scalar(
        "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'wdyh' AND table_name = 'feed'"
    )
    check("feed view has no contact column", "contact" not in feed_cols and "device_hash" not in feed_cols, feed_cols)
    code, _out, err = psql("SELECT count(*) FROM wdyh.feed", role="anon")
    check("anon can read the redacted feed", code == 0, err)

    # (3) RPC validation
    token = "device-token-" + uuid.uuid4().hex
    def deed(people=1, note="Left soup on the porch.", key=None, town="Falmouth, MA", display=None):
        key = key or str(uuid.uuid4())
        display_sql = "NULL" if not display else "'" + display.replace("'", "''") + "'"
        return (
            "SELECT wdyh.log_deed(%s::uuid, %s, '', 'Food', %s, %s, %s, %s, current_date)::text"
            % (quote(key), quote(token), quote(note), quote(town), int(people), display_sql)
        )

    before = int(scalar("SELECT total_people FROM wdyh.community_counter"))
    for label, sql in (
        ("people 0", deed(people=0)),
        ("people 26", deed(people=26)),
        ("people -3", deed(people=-3)),
        ("note 281 chars", deed(note="a" * 281)),
        ("phone with separators", deed(note="Please call 508-555-0199 today")),
        ("email address", deed(note="Write me at helper@example.com")),
        ("web link", deed(note="Details at https://example.com/help")),
        ("www link", deed(note="See www.example.com for more")),
    ):
        code, out, err = psql(sql, role="anon")
        rejected = code == 0 and '"ok":false' in compact(out)
        after = int(scalar("SELECT total_people FROM wdyh.community_counter"))
        check(f"anon log_deed rejects {label}", rejected and after == before, out or err)

    code, out, err = psql(
        "SELECT wdyh.submit_help(%s::uuid, %s, '', %s, 'Ride', 'Falmouth, MA')::text"
        % (quote(str(uuid.uuid4())), quote(token), quote("Call 508-555-0100")),
        role="anon",
    )
    check("anon submit_help rejects a phone number", code == 0 and '"ok":false' in compact(out), out or err)

    key = str(uuid.uuid4())
    code, out, err = psql(deed(key=key), role="anon")
    first_people = int(scalar("SELECT total_people FROM wdyh.community_counter"))
    check("first deed is counted", code == 0 and '"ok":true' in compact(out) and first_people == before + 1, out or err)
    code, out, err = psql(deed(key=key), role="anon")
    second_people = int(scalar("SELECT total_people FROM wdyh.community_counter"))
    check(
        "duplicate idempotency key does not count again",
        code == 0 and '"duplicate":true' in compact(out) and second_people == first_people,
        out or err,
    )

    cap_token = "cap-token-" + uuid.uuid4().hex
    cap_ok = True
    cap_detail = ""
    base = int(scalar("SELECT total_people FROM wdyh.community_counter"))
    for n in range(1, 12):
        code, out, err = psql(
            "SELECT wdyh.log_deed(%s::uuid, %s, '', 'Ride', 'Gave a ride.', 'Falmouth, MA', 1, NULL, current_date)::text"
            % (quote(str(uuid.uuid4())), quote(cap_token)),
            role="anon",
        )
        body = compact(out or err)
        if n <= 10 and '"ok":true' not in body:
            cap_ok = False
            cap_detail = f"deed {n} failed: {out or err}"
            break
        if n == 11 and '"ok":false' not in body:
            cap_ok = False
            cap_detail = f"11th deed was accepted: {out or err}"
    counted = int(scalar("SELECT total_people FROM wdyh.community_counter")) - base
    check("per-device daily cap stops the 11th deed", cap_ok and counted == 10, cap_detail or f"counted {counted}")

    # (4) counter is not writable except through a deed insert
    snapshot = scalar("SELECT total_people || ':' || total_deeds FROM wdyh.community_counter")
    expect_denied(
        "anon cannot UPDATE community_counter",
        "UPDATE wdyh.community_counter SET total_people = 999999 WHERE id = 1",
        "anon",
    )
    expect_denied(
        "anon cannot UPDATE community_totals view",
        "UPDATE wdyh.community_totals SET total_people = 999999",
        "anon",
    )
    expect_denied(
        "authenticated cannot UPDATE community_counter",
        "UPDATE wdyh.community_counter SET total_people = 999999 WHERE id = 1",
        "authenticated",
    )
    code, _out, err = psql("SELECT wdyh.resync_counter()", role="anon")
    check("anon cannot call resync_counter", code != 0 and "permission denied" in err.lower(), err)
    later = scalar("SELECT total_people || ':' || total_deeds FROM wdyh.community_counter")
    check("counter unchanged by direct writes", snapshot == later, f"{snapshot} -> {later}")

    code, out, err = psql(
        "SELECT wdyh.record_handoff(%s::uuid, %s, '', 'Mashpee, MA', 'Ann', 'in memory of her dad', true, 1, true)::text"
        % (quote(str(uuid.uuid4())), quote("handoff-token-" + uuid.uuid4().hex)),
        role="anon",
    )
    confirmed = scalar("SELECT coalesce(bool_or(confirmed), false) FROM wdyh.handoffs WHERE town = 'Mashpee, MA'")
    visible = scalar("SELECT count(*) FROM wdyh.feed WHERE kind = 'handoff' AND town = 'Mashpee, MA'")
    check(
        "anon cannot confirm a handoff",
        code == 0 and '"confirmed":false' in compact(out) and confirmed == "f" and visible == "0",
        f"out={out} confirmed={confirmed} visible={visible} err={err}",
    )

    # (5) outbox approval and the kill switch
    outbox_id = scalar(
        "INSERT INTO wdyh.outbox (kind, payload, status) VALUES ('milestone', '{\"message\":\"hi\"}'::jsonb, 'pending_approval') RETURNING id"
    )
    code, _out, err = psql(
        "SELECT wdyh.admin_act('approve_outbox', %s::uuid)" % quote(outbox_id),
        role="anon",
    )
    check("anon cannot execute admin_act", code != 0 and "permission denied" in err.lower(), err)
    code, out, err = psql(
        "SELECT wdyh.admin_act('approve_outbox', %s::uuid)::text" % quote(outbox_id),
        role="authenticated",
    )
    status = scalar("SELECT status FROM wdyh.outbox WHERE id = %s::uuid" % quote(outbox_id))
    check(
        "authenticated non-admin cannot approve outbox",
        code == 0 and '"ok":false' in compact(out) and status == "pending_approval",
        out or err or status,
    )
    expect_denied(
        "anon cannot UPDATE outbox",
        "UPDATE wdyh.outbox SET status = 'approved'",
        "anon",
    )
    expect_denied(
        "authenticated cannot UPDATE outbox",
        "UPDATE wdyh.outbox SET status = 'approved'",
        "authenticated",
    )
    expect_denied(
        "anon cannot flip fb_autopost_enabled",
        "UPDATE wdyh.settings SET value = 'true'::jsonb WHERE key = 'fb_autopost_enabled'",
        "anon",
    )
    expect_denied(
        "authenticated cannot flip fb_autopost_enabled",
        "UPDATE wdyh.settings SET value = 'true'::jsonb WHERE key = 'fb_autopost_enabled'",
        "authenticated",
    )
    switch = scalar("SELECT value::text FROM wdyh.settings WHERE key = 'fb_autopost_enabled'")
    status = scalar("SELECT status FROM wdyh.outbox WHERE id = %s::uuid" % quote(outbox_id))
    check("kill switch still false and outbox still pending", switch == "false" and status == "pending_approval", f"{switch} {status}")

    # (6) definer search_path and PUBLIC execute
    missing_path = scalar(
        """
        SELECT coalesce(string_agg(p.proname, ','), '')
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'wdyh' AND p.prosecdef
          AND NOT EXISTS (
            SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
            WHERE cfg LIKE 'search_path=%'
          )
        """
    )
    check("every SECURITY DEFINER function sets search_path", missing_path == "", missing_path or "none missing")
    public_exec = scalar(
        """
        SELECT coalesce(string_agg(p.proname, ','), '')
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'wdyh'
          AND (
            p.proacl IS NULL
            OR EXISTS (
              SELECT 1 FROM aclexplode(p.proacl) a
              WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
            )
          )
        """
    )
    check("PUBLIC has no EXECUTE on wdyh functions", public_exec == "", public_exec)
    anon_admin = scalar("SELECT has_function_privilege('anon', 'wdyh.admin_act(text,uuid)', 'EXECUTE')")
    anon_log = scalar("SELECT has_function_privilege('anon', 'wdyh.log_deed(uuid,text,text,text,text,text,integer,text,date)', 'EXECUTE')")
    anon_queue = scalar("SELECT has_function_privilege('anon', 'wdyh.queue_outbox(text,uuid,text)', 'EXECUTE')")
    check("anon can execute log_deed but not admin_act or queue_outbox", anon_log == "t" and anon_admin == "f" and anon_queue == "f", f"log={anon_log} admin={anon_admin} queue={anon_queue}")

    print()
    if failures:
        print(f"{len(failures)} failed:")
        for item in failures:
            print(" - " + item)
        return 1
    print(f"All checks passed ({len(names)} tables).")
    return 0


def quote(value):
    return "'" + value.replace("'", "''") + "'"


def update_assignment(table):
    # A typed no-op assignment so the statement is valid if privileges were wrong.
    columns = {
        "settings": "value = value",
        "blocked_terms": "term = term",
        "deeds": "note = note",
        "spotlights": "what = what",
        "spotlight_reports": "device_hash = device_hash",
        "help_requests": "need = need",
        "help_offers": "device_hash = device_hash",
        "handoffs": "town = town",
        "milestones": "headline = headline",
        "community_counter": "total_people = total_people",
        "feed_signal": "updated_at = updated_at",
        "outbox": "status = status",
        "submissions": "kind = kind",
        "device_daily": "deed_count = deed_count",
    }
    return columns[table]


if __name__ == "__main__":
    sys.exit(main())
