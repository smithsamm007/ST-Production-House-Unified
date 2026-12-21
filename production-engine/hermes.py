#!/usr/bin/env python3
"""HERMES — ST Production House operations executive (local prototype).

Peer of ECC (engineering / production-engine). HERMES owns operations:
Director fleet management, scheduling, queues, monitoring, recovery,
quota ledger, daily reports, and escalation to Chief of Staff / Owner
only at approval gates.

Local only: no network, no cloud, no publishing, no spending.
State lives in the shared SQLite DB (jobs/queue.db) alongside engine.py
and commerce.py tables.
"""
import datetime, json, os, sqlite3, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
DB = os.environ.get("STPH_ENGINE_DB", os.path.join(ROOT, "jobs", "queue.db"))
REGISTRY = os.path.join(ROOT, "config", "directors.json")

# Planning caps for free tiers (configurable; verify against provider
# terms at cloud signup — HERMES enforces whatever is configured here).
QUOTA_CAPS = {
    "render_minutes": 1800,      # GitHub Actions free minutes / month (planning)
    "storage_gb": 10,            # Cloudflare R2 free storage (planning)
    "uploads": 100,              # platform upload actions / month (planning)
    "db_mb": 500,                # Neon free Postgres (planning)
}
MAX_RETRIES = 3
HEARTBEAT_STALE_S = 300          # worker silent >5 min => unhealthy
EPISODES_PER_WEEK = 3            # JARVIS locked 2026-12-21: Mon/Wed/Fri publish
PUBLISH_WEEKDAYS = {0, 2, 4}     # Monday, Wednesday, Friday
LOCKED_FORMAT = {"episodes_per_week": 3, "publish_weekdays": ["Monday", "Wednesday", "Friday"],
                 "episode_minutes": "15-30 (target ~20 avg)",
                 "package": "1 main + 2 Shorts/Reels + 1 brand/affiliate Reel",
                 "provider_stack": "multi-model failover", "scope": "JARVIS-only",
                 "cost_policy": "zero-cost", "owner_approval_before_publish": True}


def _now():
    return datetime.datetime.now(datetime.timezone.utc)


def db():
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    c = sqlite3.connect(DB); c.row_factory = sqlite3.Row
    c.executescript("""
    CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,episode_id TEXT UNIQUE,
      director_slot INT,title TEXT,state TEXT,script_path TEXT,output_path TEXT,
      qc TEXT,retries INT DEFAULT 0,created TEXT,updated TEXT);
    CREATE TABLE IF NOT EXISTS hermes_workers(worker_id TEXT PRIMARY KEY,role TEXT,
      state TEXT,last_heartbeat TEXT,current_job TEXT,detail TEXT);
    CREATE TABLE IF NOT EXISTS hermes_events(id INTEGER PRIMARY KEY,ts TEXT,
      kind TEXT,subject TEXT,detail TEXT);
    CREATE TABLE IF NOT EXISTS hermes_schedule(id INTEGER PRIMARY KEY,date TEXT,
      director_slot INT,episode_id TEXT,state TEXT,UNIQUE(date,director_slot));
    CREATE TABLE IF NOT EXISTS quota_ledger(id INTEGER PRIMARY KEY,ts TEXT,
      resource TEXT,amount REAL,note TEXT);
    CREATE TABLE IF NOT EXISTS hermes_dlq(id INTEGER PRIMARY KEY,episode_id TEXT,
      reason TEXT,retries INT,ts TEXT);
    """)
    c.commit(); return c


def _event(c, kind, subject, detail=""):
    c.execute("INSERT INTO hermes_events(ts,kind,subject,detail) VALUES(?,?,?,?)",
              (_now().isoformat(), kind, subject, detail))


# ---------------------------------------------------------------- fleet
def load_fleet(path=REGISTRY):
    """Load Director fleet registry (50 Directors)."""
    with open(path) as f:
        data = json.load(f)
    directors = data["directors"]
    assert len(directors) == 50, f"fleet must be 50, got {len(directors)}"
    return directors


def active_slots(directors=None):
    directors = directors or load_fleet()
    return [d["slot"] for d in directors if d.get("status") == "active"] or [1]


# ------------------------------------------------------------ scheduling
def schedule_next_7_days(start=None, slots=None):
    """JARVIS locked format: 3 episodes/week, publish Mon/Wed/Fri.
    Tue/Thu/Sat = production/QC, Sunday = buffer/recovery.
    Fair round-robin across active Directors, JARVIS (slot 1) first."""
    start = start or datetime.date(2026, 12, 21)
    slots = slots or active_slots()
    # Fair across weeks: continue rotation from locked-format epoch
    # (Mon 2026-12-21) instead of resetting to slot[0] every week,
    # which gave slot 1 two of three episodes forever with 2 Directors.
    epoch = datetime.date(2026, 12, 21)
    idx = max(0, (start - epoch).days // 7) * EPISODES_PER_WEEK
    plan = []
    for offset in range(7):
        day = start + datetime.timedelta(days=offset)
        if day.weekday() not in PUBLISH_WEEKDAYS:
            kind = "buffer/recovery" if day.weekday() == 6 else "production/QC"
            plan.append({"date": day.isoformat(), "weekday": day.strftime("%A"),
                         "director_slot": None, "kind": kind})
            continue
        slot = slots[idx % len(slots)]; idx += 1
        plan.append({"date": day.isoformat(),
                     "weekday": day.strftime("%A"),
                     "director_slot": slot, "kind": "episode"})
    return plan


def persist_schedule(plan):
    c = db()
    for p in plan:
        if p["director_slot"]:
            c.execute("INSERT OR IGNORE INTO hermes_schedule(date,director_slot,state)"
                      " VALUES(?,?,?)", (p["date"], p["director_slot"], "scheduled"))
    _event(c, "schedule", "next_7_days",
           json.dumps([(p["date"], p["director_slot"]) for p in plan]))
    c.commit(); c.close()
    return plan


# ------------------------------------------------------- workers / health
def heartbeat(worker_id, role="render", state="idle", current_job=None, detail=""):
    c = db(); now = _now().isoformat()
    c.execute("""INSERT INTO hermes_workers(worker_id,role,state,last_heartbeat,current_job,detail)
      VALUES(?,?,?,?,?,?) ON CONFLICT(worker_id) DO UPDATE SET role=excluded.role,
      state=excluded.state,last_heartbeat=excluded.last_heartbeat,
      current_job=excluded.current_job,detail=excluded.detail""",
      (worker_id, role, state, now, current_job, detail))
    _event(c, "heartbeat", worker_id, state)
    c.commit(); c.close()
    return {"worker_id": worker_id, "state": state, "last_heartbeat": now}


def health_check(now=None, stale_s=HEARTBEAT_STALE_S):
    """Workers silent longer than stale_s are unhealthy; their running
    jobs are flagged for recovery."""
    now = now or _now()
    c = db(); workers = []
    for r in c.execute("SELECT * FROM hermes_workers"):
        last = datetime.datetime.fromisoformat(r["last_heartbeat"])
        age = (now - last).total_seconds()
        workers.append({"worker_id": r["worker_id"], "role": r["role"],
                        "state": r["state"], "current_job": r["current_job"],
                        "heartbeat_age_s": round(age, 1),
                        "healthy": age <= stale_s})
    c.close()
    return {"workers": workers,
            "healthy": sum(w["healthy"] for w in workers),
            "unhealthy": [w["worker_id"] for w in workers if not w["healthy"]]}


# ------------------------------------------------------ failure / recovery
def fail_job(episode_id, reason, max_retries=MAX_RETRIES):
    """Failure detection: retry with backoff state, else dead-letter queue
    + escalation. Returns action taken."""
    c = db()
    row = c.execute("SELECT * FROM jobs WHERE episode_id=?", (episode_id,)).fetchone()
    if not row:
        c.close(); raise KeyError(f"job {episode_id} not found")
    if row["state"] not in ("queued", "running", "failed"):
        c.close(); raise ValueError(
            f"job {episode_id} state {row['state']!r} cannot fail/retry")
    retries = (row["retries"] or 0) + 1
    if retries <= max_retries:
        c.execute("UPDATE jobs SET state='queued',retries=?,updated=? WHERE episode_id=?",
                  (retries, _now().isoformat(), episode_id))
        _event(c, "job_retry", episode_id, f"attempt {retries}: {reason}")
        action = {"episode_id": episode_id, "action": "requeued", "retries": retries}
    else:
        c.execute("UPDATE jobs SET state='dead_letter',retries=?,updated=? WHERE episode_id=?",
                  (retries, _now().isoformat(), episode_id))
        c.execute("INSERT INTO hermes_dlq(episode_id,reason,retries,ts) VALUES(?,?,?,?)",
                  (episode_id, reason, retries, _now().isoformat()))
        _event(c, "job_dlq", episode_id, reason)
        action = {"episode_id": episode_id, "action": "dead_letter",
                  "retries": retries, "escalate": "chief_of_staff"}
    c.commit(); c.close()
    return action


def recover_stale_jobs(now=None, stale_s=HEARTBEAT_STALE_S):
    """Jobs held by unhealthy workers are requeued via fail_job."""
    health = health_check(now=now, stale_s=stale_s)
    recovered = []
    for w in health["workers"]:
        if not w["healthy"] and w["current_job"]:
            recovered.append(fail_job(w["current_job"],
                                      f"worker {w['worker_id']} heartbeat stale"))
            # Clear assignment so repeat recovery sweeps do not re-fail
            # (and eventually DLQ) the same already-requeued job.
            c = db()
            c.execute("UPDATE hermes_workers SET current_job=NULL,state='stale'"
                      " WHERE worker_id=?", (w["worker_id"],))
            c.commit(); c.close()
    return recovered


# ----------------------------------------------------------------- quota
def record_quota(resource, amount, note=""):
    assert resource in QUOTA_CAPS, f"unknown quota resource {resource}"
    if amount < 0: raise ValueError("quota amount must be non-negative")
    c = db()
    c.execute("INSERT INTO quota_ledger(ts,resource,amount,note) VALUES(?,?,?,?)",
              (_now().isoformat(), resource, amount, note))
    c.commit(); c.close()
    return quota_status()[resource]


def quota_status():
    c = db(); out = {}
    for resource, cap in QUOTA_CAPS.items():
        used = c.execute("SELECT COALESCE(SUM(amount),0) s FROM quota_ledger"
                         " WHERE resource=?", (resource,)).fetchone()["s"]
        out[resource] = {"used": round(used, 3), "cap": cap,
                         "remaining": round(cap - used, 3),
                         "pct_used": round(100 * used / cap, 1) if cap else 0,
                         "alert": used >= 0.8 * cap}
    c.close(); return out


# ------------------------------------------------------------- reporting
def queue_summary():
    c = db()
    by_state = {r["state"]: r["n"] for r in c.execute(
        "SELECT state,COUNT(*) n FROM jobs GROUP BY state")}
    jobs = [dict(r) for r in c.execute(
        "SELECT episode_id,director_slot,title,state,retries FROM jobs ORDER BY id")]
    dlq = [dict(r) for r in c.execute("SELECT episode_id,reason,retries,ts FROM hermes_dlq")]
    c.close()
    return {"by_state": by_state, "jobs": jobs, "dlq": dlq}


def escalations():
    """Only gate items reach Chief of Staff / Owner."""
    c = db(); items = []
    for r in c.execute("SELECT episode_id,title FROM jobs WHERE state='awaiting_approval'"):
        items.append({"gate": "owner_approval", "subject": r["episode_id"],
                      "detail": f"Episode '{r['title']}' technical QC passed (not publishable until owner quality approval), awaiting owner approval"})
    for r in c.execute("SELECT episode_id,reason FROM hermes_dlq"):
        items.append({"gate": "chief_of_staff", "subject": r["episode_id"],
                      "detail": f"Dead-lettered job: {r['reason']}"})
    try:
        for r in c.execute("SELECT id,brand,product FROM brand_campaigns"
                           " WHERE state='awaiting_owner_approval'"):
            items.append({"gate": "owner_approval", "subject": f"campaign-{r['id']}",
                          "detail": f"Brand campaign {r['brand']} / {r['product']} awaiting owner approval"})
    except sqlite3.OperationalError:
        pass
    c.close()
    for res, q in quota_status().items():
        if q["alert"]:
            items.append({"gate": "chief_of_staff", "subject": res,
                          "detail": f"Quota {res} at {q['pct_used']}% of free-tier cap"})
    return items


def daily_report(date_str="2026-12-21"):
    fleet = load_fleet()
    active = [d for d in fleet if d.get("status") == "active"]
    q = queue_summary(); health = health_check(); quota = quota_status()
    try:
        sys.path.insert(0, ROOT); import commerce
        revenue = commerce.ledger()
    except Exception as e:  # commerce optional
        revenue = {"campaigns": [], "revenue_by_director_brand": [], "error": str(e)}
    plan = schedule_next_7_days(datetime.date.fromisoformat(date_str))
    esc = escalations()
    by_state = q["by_state"]
    lines = [
        f"# HERMES Daily Ops Report — {date_str}",
        "",
        "ST Production House · Operations (HERMES) → Chief of Staff (Dr.Doom) → Owner (Shubham)",
        "Zero-cost policy · Local prototype (cloud not live until owner signups/push/OAuth)",
        "",
        "## Fleet",
        f"- Directors registered: {len(fleet)} / 50 capacity",
        f"- Active: {len(active)} ({', '.join(d['internal_name'] + ' / ' + d['public_brand'] for d in active)})",
        f"- Reserved (replica-ready): {len(fleet) - len(active)}",
        "",
        "## Production queue",
        f"- Jobs by state: {json.dumps(by_state) if by_state else 'none'}",
        f"- Episodes awaiting owner approval: {by_state.get('awaiting_approval', 0)}",
        f"- Queued: {by_state.get('queued', 0)} · Dead-letter: {len(q['dlq'])}",
    ]
    for j in q["jobs"]:
        lines.append(f"  - slot {j['director_slot']:02d} `{j['episode_id']}` "
                     f"{j['title']} — {j['state']} (retries {j['retries'] or 0})")
    lines += ["", "## Locked JARVIS format (Owner, 2026-12-21)",
              "- 3 episodes/week, publish Mon/Wed/Fri; 15-30 min each (target ~20 avg)",
              "- Per episode: +2 Shorts/Reels +1 brand/affiliate Reel",
              "- Multi-model provider stack, JARVIS-only, zero-cost, owner approval before publish",
              "", "## Director activation plan (Owner, 2026-12-21)",
              "- Other Directors one by one, 1-3 weeks gap, only after JARVIS proof/earning; owner approves each activation",
              "- Order: AI NEWS → COSMOS → NEWTON → TECH MASTER → LAKME → SHERLOCK → CHRONOS → AADI → BUTTERFLY → remaining slots",
              "- Each: brand/style lock, owner-created accounts, OAuth, replica pipeline, HERMES schedule stagger, commerce enabled, proof episode + owner approval",
              "", "## Schedule — next 7 days (3 episodes/week, Mon/Wed/Fri publish)"]
    for p in plan:
        who = (f"slot {p['director_slot']:02d}" if p["director_slot"] else "—")
        lines.append(f"- {p['date']} {p['weekday']}: {who} ({p['kind']})")
    lines += ["", "## Workers / health",
              f"- Healthy: {health['healthy']} · Unhealthy: {health['unhealthy'] or 'none'}"]
    for w in health["workers"]:
        lines.append(f"  - {w['worker_id']} ({w['role']}) {w['state']}, "
                     f"heartbeat {w['heartbeat_age_s']}s ago, job={w['current_job']}")
    lines += ["", "## Quota ledger (free-tier planning caps)"]
    for res, s in quota.items():
        lines.append(f"- {res}: {s['used']} / {s['cap']} ({s['pct_used']}%)"
                     f"{' ⚠ ALERT' if s['alert'] else ''}")
    lines += ["", "## Revenue (affiliate / brand / ads)",
              f"- Campaigns: {len(revenue['campaigns'])} "
              f"({sum(1 for c in revenue['campaigns'] if c['state']=='approved')} approved, "
              f"{sum(1 for c in revenue['campaigns'] if c['state']=='awaiting_owner_approval')} awaiting owner approval)"]
    if revenue["revenue_by_director_brand"]:
        for r in revenue["revenue_by_director_brand"]:
            lines.append(f"  - slot {r['director_slot']:02d} {r['brand']} ({r['source']}): "
                         f"{r['clicks']} clicks, {r['conversions']} conversions, ₹{r['amount_inr']}")
    else:
        lines.append("  - No revenue recorded yet (no published episode).")
    lines += ["", "## Escalations (gates only)"]
    if esc:
        for e in esc:
            lines.append(f"- [{e['gate']}] {e['subject']}: {e['detail']}")
    else:
        lines.append("- None.")
    lines += ["", "## Alerts",
              "- Cloud 24×7 not live: awaiting owner signups (Oracle/Neon/Cloudflare), "
              "push approval, owner account + MFA, OAuth. HERMES runs locally until then.",
              "- Episode 1 teaser quality approval pending before push/publish."]
    return "\n".join(lines) + "\n"


def init_hermes():
    """Initialise HERMES: register fleet, workers, schedule, quota seed."""
    fleet = load_fleet()
    heartbeat("hermes-core", role="operations", state="running",
              detail="fleet/schedule/queue/monitoring")
    heartbeat("worker-render-01", role="render", state="idle")
    heartbeat("worker-qc-01", role="qc", state="idle")
    plan = persist_schedule(schedule_next_7_days())
    c = db()
    _event(c, "init", "HERMES", f"fleet={len(fleet)} active={active_slots(fleet)}")
    c.commit(); c.close()
    return {"fleet": len(fleet), "active_slots": active_slots(fleet),
            "schedule": plan, "health": health_check(), "quota": quota_status()}


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "init":
        print(json.dumps(init_hermes(), indent=1, default=str))
    elif cmd == "schedule":
        print(json.dumps(schedule_next_7_days(), indent=1))
    elif cmd == "health":
        print(json.dumps(health_check(), indent=1))
    elif cmd == "quota":
        print(json.dumps(quota_status(), indent=1))
    elif cmd == "report":
        out = sys.argv[2] if len(sys.argv) > 2 else None
        text = daily_report()
        if out:
            os.makedirs(os.path.dirname(out), exist_ok=True)
            open(out, "w").write(text); print(out)
        else:
            print(text)
    else:
        print(json.dumps({"fleet": len(load_fleet()), "queue": queue_summary(),
                          "health": health_check(), "quota": quota_status(),
                          "escalations": escalations()}, indent=1, default=str))
