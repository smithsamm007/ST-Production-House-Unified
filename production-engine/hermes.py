#!/usr/bin/env python3
"""HERMES — ST Production House operations executive (local prototype).

Peer of ECC (engineering / production-engine). Owner directive 2026-12-21:
HERMES is (1) Researcher and (2) Manager for every Director, and
(3) Publishing Platform Manager for all publishing platforms
(YouTube/Shorts, Instagram, Facebook, Snapchat, Bilibili): upload
scheduling, titles/descriptions/tags, captions/subtitles, thumbnails,
pinned comments, comment moderation + reply drafts, community posts,
analytics, brand/affiliate disclosure, revenue ledger reporting.

Owner approval gates: publish, public comment replies, brand deals.
Local only: no OAuth, no actual publishing, no signups, no spending.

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
    "flow_credits_day": 50,      # Google Flow hero, 12/clip observed 2026-12-21
    "storage_gb": 0,             # R2 SKIPPED (card); GitHub/Drive/local + Neon metadata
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
    CREATE TABLE IF NOT EXISTS hermes_research(id INTEGER PRIMARY KEY,
      director_slot INT,kind TEXT,topic TEXT,state TEXT,priority INT,
      findings TEXT,created TEXT,updated TEXT);
    CREATE TABLE IF NOT EXISTS hermes_publications(id INTEGER PRIMARY KEY,
      episode_id TEXT,director_slot INT,platform TEXT,state TEXT,
      package TEXT,created TEXT,updated TEXT,
      UNIQUE(episode_id,platform));
    CREATE TABLE IF NOT EXISTS hermes_approvals(id INTEGER PRIMARY KEY,
      kind TEXT,subject TEXT,detail TEXT,requested_at TEXT,deadline TEXT,
      state TEXT,decision TEXT,decided_by TEXT,reason TEXT,
      reversible INT,owner_notified INT DEFAULT 0);
    CREATE TABLE IF NOT EXISTS hermes_comment_drafts(id INTEGER PRIMARY KEY,
      director_slot INT,platform TEXT,comment TEXT,category TEXT,
      action TEXT,draft_reply TEXT,state TEXT,created TEXT);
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



# ------------------------------------------------- HERMES roles (Owner
# directive 2026-12-21): Researcher + Manager per Director, and
# Publishing Platform Manager for every publishing platform.
HERMES_ROLES = {
    "researcher": {
        "title": "Researcher (per Director)",
        "duties": ["niche research", "trend scanning", "story idea bank",
                   "competitor/audience insights", "fact-check queue",
                   "episode research brief before script stage"]},
    "manager": {
        "title": "Manager (per Director + fleet)",
        "duties": ["Director fleet management", "schedule stagger",
                   "production queue/retry/DLQ", "worker heartbeat/recovery",
                   "provider quota ledger", "Director activation checklist",
                   "daily report + gate escalations"]},
    "publishing_platform_manager": {
        "title": "Publishing Platform Manager (all platforms)",
        "duties": ["upload scheduling private->owner approval->publish",
                   "titles/descriptions/tags", "captions/subtitles",
                   "thumbnail packaging", "pinned comments",
                   "comment moderation + reply drafts", "community posts",
                   "analytics snapshots", "brand/affiliate disclosure",
                   "revenue ledger reporting"]},
}
OWNER_GATES = ["publish", "public_comment_reply", "brand_deal",
               "director_activation", "oauth", "spending"]

# Publishing platforms managed by HERMES for every Director (50 x 6).
PLATFORMS = {
    "youtube": {"label": "YouTube", "formats": ["main episode"],
                "caption_style": "title + description + chapters + tags",
                "max_hashtags": 15, "community_posts": True},
    "youtube_shorts": {"label": "YouTube Shorts", "formats": ["vertical Short"],
                       "caption_style": "hook title + #Shorts",
                       "max_hashtags": 5, "community_posts": False},
    "instagram": {"label": "Instagram", "formats": ["Reel", "carousel", "story"],
                  "caption_style": "hook line + Hinglish caption + hashtags",
                  "max_hashtags": 20, "community_posts": False},
    "facebook": {"label": "Facebook Page", "formats": ["video", "Reel", "post"],
                 "caption_style": "Hinglish caption + watch CTA",
                 "max_hashtags": 10, "community_posts": True},
    "snapchat": {"label": "Snapchat", "formats": ["Spotlight vertical"],
                 "caption_style": "short hook caption",
                 "max_hashtags": 5, "community_posts": False},
    "bilibili": {"label": "Bilibili", "formats": ["main episode"],
                 "caption_style": "title + description, subtitles required",
                 "max_hashtags": 10, "community_posts": False},
}
# Known account state (verified 2026-12-20/21); OAuth nowhere connected.
JARVIS_ACCOUNT_STATE = {"youtube": "account_exists_oauth_pending",
                        "youtube_shorts": "account_exists_oauth_pending",
                        "instagram": "account_exists_oauth_pending",
                        "facebook": "account_exists_oauth_pending",
                        "snapchat": "not_created", "bilibili": "not_created"}

MODERATION_RULES = {
    "spam": {"signals": ["http://", "https://", "t.me/", "whatsapp me",
                         "earn money", "free followers", "crypto"],
             "action": "hold_for_owner_removal"},
    "abuse": {"signals": ["abuse", "hate", "kill yourself", "suicide"],
              "action": "hold_for_owner_removal"},
    "copyright_claim": {"signals": ["copyright", "stolen", "copy kiya",
                                   "my video", "dmca"],
                        "action": "escalate_owner_legal_ip"},
    "personal_data": {"signals": ["phone number", "otp", "password",
                                 "address batao"],
                      "action": "hold_for_owner_removal"},
    "question": {"signals": ["?", "kab", "when", "next episode", "part 2"],
                 "action": "draft_reply_awaiting_owner_approval"},
}

# Hindi/Hinglish caption templates by niche keyword (original copy).
CAPTION_TEMPLATES = [
    ("horror", "Ghanti baje, to jawab mat dena... {title} | {brand} ka naya episode aa gaya. Raat ko akele mat dekhna. #Horror #HindiHorror #MidnightHorror"),
    ("news", "Aaj ki sabse badi khabar: {title} | {brand} par simple Hindi mein samjhaya. #AINews #TechNews #Hindi"),
    ("space", "Brahmand ka rahasya: {title} | {brand} ke saath taaron ki duniya. #Space #Cosmos #ScienceHindi"),
    ("mythology", "Katha suno, mann ko shanti milegi: {title} | {brand}. #Mythology #Katha #Bharat"),
    ("romance", "Dil ki baat, dil tak: {title} | {brand} ki nayi kahani. #LoveStory #Romance #Hindi"),
    ("crime", "Har suraag ek kahani kehta hai: {title} | {brand}. #Crime #Mystery #Thriller"),
    ("history", "Itihaas ke panne se: {title} | {brand}. #History #Itihaas #Bharat"),
    ("tech", "Tech seekho asaan Hindi mein: {title} | {brand}. #Tech #Education #Hindi"),
    ("current affairs", "Bharat ki baat, seedhi baat: {title} | {brand}. #CurrentAffairs #India #Hindi"),
]
DEFAULT_CAPTION = "{title} | {brand} ka naya episode. Dekho, share karo, comment mein batao kaisa laga. #Hindi #Animation"


def _director(slot, directors=None):
    directors = directors or load_fleet()
    for d in directors:
        if d["slot"] == slot:
            return d
    raise KeyError(f"director slot {slot} not in fleet")


def caption_for(director, title, platform="instagram", brand_campaign=None):
    """Hindi/Hinglish caption per niche + platform; disclosure if brand."""
    niche = (director.get("niche_language") or "").lower()
    tpl = DEFAULT_CAPTION
    for key, text in CAPTION_TEMPLATES:
        if key in niche:
            tpl = text; break
    caption = tpl.format(title=title, brand=director["public_brand"])
    if platform == "youtube_shorts":
        caption = f"{title} #Shorts " + caption.split("|")[-1].strip()
    if brand_campaign:
        caption += (f" | Sponsored: {brand_campaign} #ad #sponsored "
                    "(paid promotion disclosure)")
    return caption


def platform_matrix(directors=None):
    """50 Directors x 6 platforms = 300 managed destinations."""
    directors = directors or load_fleet()
    rows = []
    for d in directors:
        for platform, meta in PLATFORMS.items():
            if d["slot"] == 1:
                state = JARVIS_ACCOUNT_STATE[platform]
            else:
                state = "not_created_reserved"
            rows.append({"director_slot": d["slot"],
                         "internal_name": d["internal_name"],
                         "public_brand": d["public_brand"],
                         "platform": platform, "label": meta["label"],
                         "formats": meta["formats"],
                         "account_state": state, "oauth_connected": False,
                         "managed_by": "HERMES",
                         "owner_approval_before_publish": True})
    return rows


def hermes_assignment(director):
    """Per-Director HERMES assignment: researcher + manager + publishing."""
    return {
        "managed_by": "HERMES",
        "roles": {k: {"title": v["title"], "duties": list(v["duties"])}
                  for k, v in HERMES_ROLES.items()},
        "research_focus": director.get("niche_language"),
        "platforms": [r["platform"] for r in platform_matrix([director])],
        "platform_account_state": {
            r["platform"]: r["account_state"]
            for r in platform_matrix([director])},
        "owner_gates": list(OWNER_GATES),
        "oauth_connected": False,
        "note": "drafts/packages only until owner OAuth + approval; "
                "HERMES never publishes or replies publicly on its own",
    }


# ------------------------------------------------------------ researcher
RESEARCH_KINDS = ["niche_trends", "story_ideas", "competitor_insights",
                  "audience_insights", "fact_check"]


def add_research_task(slot, kind, topic, priority=2):
    if kind not in RESEARCH_KINDS:
        raise ValueError(f"research kind must be one of {RESEARCH_KINDS}")
    _director(slot)
    c = db(); now = _now().isoformat()
    cur = c.execute("INSERT INTO hermes_research(director_slot,kind,topic,"
                    "state,priority,created,updated) VALUES(?,?,?,?,?,?,?)",
                    (slot, kind, topic, "queued", priority, now, now))
    _event(c, "research_queued", f"slot-{slot:02d}", f"{kind}: {topic}")
    c.commit(); rid = cur.lastrowid; c.close()
    return {"id": rid, "director_slot": slot, "kind": kind, "topic": topic,
            "state": "queued", "priority": priority}


def research_queue(slot=None):
    c = db()
    q = "SELECT * FROM hermes_research"
    args = ()
    if slot:
        q += " WHERE director_slot=?"; args = (slot,)
    rows = [dict(r) for r in c.execute(q + " ORDER BY priority,id", args)]
    c.close(); return rows


def research_brief(slot, topic):
    """Queue the standard research pack for an episode topic."""
    tasks = [add_research_task(slot, kind, topic,
                               priority=1 if kind == "fact_check" else 2)
             for kind in RESEARCH_KINDS]
    d = _director(slot)
    return {"director_slot": slot, "internal_name": d["internal_name"],
            "niche": d.get("niche_language"), "topic": topic,
            "tasks": tasks, "state": "queued",
            "note": "findings recorded by HERMES researcher before script; "
                    "no fabricated trends/numbers"}


# ------------------------------------------- publishing platform manager
def build_publish_package(slot, episode_id, title, description="",
                          brand_campaign=None):
    """Per-platform publish package. DRAFT only: private -> owner
    approval -> publish. Never publishes (no OAuth)."""
    d = _director(slot)
    if d.get("status") != "active":
        raise ValueError(f"Director slot {slot} reserved; publishing "
                         "packages only after activation + owner approval")
    package = {}
    for platform, meta in PLATFORMS.items():
        package[platform] = {
            "label": meta["label"], "formats": meta["formats"],
            "title": title,
            "description": description or caption_for(d, title, platform,
                                                      brand_campaign),
            "caption": caption_for(d, title, platform, brand_campaign),
            "tags": [d["public_brand"], d.get("niche_language", ""), "Hindi",
                     "animated"],
            "subtitles": "Hinglish subtitles required before publish",
            "thumbnail": "per-Director thumbnail formula; owner QC",
            "pinned_comment": caption_for(d, title, platform, brand_campaign),
            "community_post": (f"{title} — {d['public_brand']} par jald aa "
                               "raha hai. Taiyaar ho?" if meta["community_posts"]
                               else None),
            "disclosure": ("#ad #sponsored spoken + on-screen + description"
                           if brand_campaign else "none (no brand campaign)"),
            "account_state": JARVIS_ACCOUNT_STATE.get(platform, "not_created"),
            "oauth_connected": False,
            "state": "draft_awaiting_owner_approval",
            "flow": "private upload -> owner approval -> publish -> receipt",
        }
    c = db(); now = _now().isoformat()
    for platform, pkg in package.items():
        c.execute("INSERT INTO hermes_publications(episode_id,director_slot,"
                  "platform,state,package,created,updated) VALUES(?,?,?,?,?,?,?)"
                  " ON CONFLICT(episode_id,platform) DO UPDATE SET "
                  "state=excluded.state,package=excluded.package,"
                  "updated=excluded.updated",
                  (episode_id, slot, platform, pkg["state"],
                   json.dumps(pkg), now, now))
    _event(c, "publish_package_draft", episode_id,
           f"slot {slot} platforms={len(package)} brand={brand_campaign}")
    c.commit(); c.close()
    return {"episode_id": episode_id, "director_slot": slot,
            "public_brand": d["public_brand"], "platforms": package,
            "state": "draft_awaiting_owner_approval",
            "owner_gates": ["publish"] + (["brand_deal"] if brand_campaign else [])}


def moderate_comment(text):
    """Classify a comment; HERMES never deletes/replies publicly itself."""
    low = (text or "").lower()
    for category, rule in MODERATION_RULES.items():
        if any(sig in low for sig in rule["signals"]):
            return {"category": category, "action": rule["action"],
                    "owner_gate": category != "question" or True}
    return {"category": "normal", "action": "allow_monitor",
            "owner_gate": False}


def draft_comment_reply(slot, platform, comment):
    """Draft reply (public reply = owner gate). Spam/abuse get no reply."""
    if platform not in PLATFORMS:
        raise ValueError(f"unknown platform {platform}")
    d = _director(slot)
    verdict = moderate_comment(comment)
    draft = None
    if verdict["category"] in ("question", "normal"):
        draft = (f"Dhanyavaad! {d['public_brand']} ka agla episode jald aa "
                 "raha hai. Bell icon dabana mat bhoolna.")
    state = ("draft_awaiting_owner_approval" if draft
             else "held_for_owner_moderation")
    c = db()
    cur = c.execute("INSERT INTO hermes_comment_drafts(director_slot,platform,"
                    "comment,category,action,draft_reply,state,created)"
                    " VALUES(?,?,?,?,?,?,?,?)",
                    (slot, platform, comment, verdict["category"],
                     verdict["action"], draft, state, _now().isoformat()))
    c.commit(); rid = cur.lastrowid; c.close()
    return {"id": rid, "director_slot": slot, "platform": platform,
            **verdict, "draft_reply": draft, "state": state,
            "owner_gate": "public_comment_reply" if draft else "moderation"}


def analytics_snapshot(slot):
    """Analytics structure per platform; metrics stay None until OAuth
    (no fabricated numbers)."""
    d = _director(slot)
    return {"director_slot": slot, "public_brand": d["public_brand"],
            "platforms": {p: {"account_state": r["account_state"],
                              "oauth_connected": False,
                              "views": None, "watch_time": None,
                              "subscribers_followers": None,
                              "revenue_inr": None,
                              "source": "oauth_pending"}
                          for p, r in ((r["platform"], r)
                                       for r in platform_matrix([d]))}}


def connected_accounts():
    """Owner signups connected 2026-12-21 (config/accounts.json).
    HERMES manages quotas/research/publishing drafts against these;
    secrets are vault placeholders only, never in repo/chat."""
    path = os.path.join(ROOT, "config", "accounts.json")
    with open(path) as f:
        reg = json.load(f)
    return {"updated": reg["updated"], "storage": reg["storage"],
            "deploy": reg["deploy"],
            "accounts": [{"id": a["id"], "service": a["service"],
                          "role": a["role"], "status": a["status"],
                          "quota": a.get("quota", {}),
                          "licence_gate": a["licence_gate"],
                          "secret_ref": a.get("secret_ref")}
                         for a in reg["accounts"]]}


def hermes_config():
    """Serializable HERMES config (config/hermes.json mirror)."""
    return {"roles": HERMES_ROLES, "owner_gates": OWNER_GATES,
            "platforms": PLATFORMS, "moderation_rules": MODERATION_RULES,
            "research_kinds": RESEARCH_KINDS,
            "caption_templates": [list(t) for t in CAPTION_TEMPLATES],
            "default_caption": DEFAULT_CAPTION,
            "jarvis_account_state": JARVIS_ACCOUNT_STATE,
            "connected_accounts": connected_accounts(),
            "auto_decision_policy": AUTO_DECISION_POLICY,
            "policy": "zero-cost; drafts only; owner approval before "
                      "publish/public reply/brand deal; no OAuth/spending "
                      "without owner"}


# --------------------------------------- 4-hour escalation policy (Owner
# rule 2026-12-21): if Owner unable to respond in 4 hours, HERMES decides
# WITHIN pre-approved scope only. Hard limits never auto-decide.
APPROVAL_WAIT_HOURS = 4
AUTO_DECIDABLE = ["schedule", "captions", "comment_moderation",
                  "comment_reply", "research", "queue_retry",
                  "thumbnail_choice", "title_choice", "shorts_timing"]
NEVER_AUTO_DECIDE = ["spending", "signups", "oauth",
                     "publish_main_episode_first_time",
                     "brand_deal_acceptance", "director_activation",
                     "delete_content", "delete_account", "legal_ip_dispute"]
AUTO_DECISION_POLICY = {
    "wait_hours": APPROVAL_WAIT_HOURS,
    "auto_decidable_after_wait": AUTO_DECIDABLE,
    "never_auto_decide": NEVER_AUTO_DECIDE,
    "rules": ["every auto-decision logged with reason",
              "owner notified of every auto-decision",
              "reversible where possible; owner can override after",
              "hard-limit items wait for owner regardless of time"]}


def request_approval(kind, subject, detail="", now=None):
    """Approval request with 4h deadline. Hard-limit kinds are marked
    awaiting_owner_hard_gate and never auto-decide."""
    now = now or _now()
    deadline = now + datetime.timedelta(hours=APPROVAL_WAIT_HOURS)
    hard = kind in NEVER_AUTO_DECIDE
    state = "awaiting_owner_hard_gate" if hard else "awaiting_owner"
    c = db()
    cur = c.execute("INSERT INTO hermes_approvals(kind,subject,detail,"
                    "requested_at,deadline,state,reversible)"
                    " VALUES(?,?,?,?,?,?,?)",
                    (kind, subject, detail, now.isoformat(),
                     deadline.isoformat(), state, 0 if hard else 1))
    _event(c, "approval_requested", subject,
           f"{kind} deadline={deadline.isoformat()} hard_gate={hard}")
    c.commit(); rid = cur.lastrowid; c.close()
    return {"id": rid, "kind": kind, "subject": subject, "state": state,
            "requested_at": now.isoformat(), "deadline": deadline.isoformat(),
            "auto_decidable": kind in AUTO_DECIDABLE and not hard,
            "hard_gate": hard}


def decide_approval(approval_id, decision, decided_by="owner", reason=""):
    c = db()
    row = c.execute("SELECT * FROM hermes_approvals WHERE id=?",
                    (approval_id,)).fetchone()
    if not row:
        c.close(); raise KeyError(f"approval {approval_id} not found")
    if row["state"] not in ("awaiting_owner", "awaiting_owner_hard_gate"):
        c.close(); raise ValueError(f"approval {approval_id} already "
                                    f"{row['state']}")
    if decided_by == "hermes" and row["kind"] in NEVER_AUTO_DECIDE:
        c.close(); raise ValueError(
            f"HERMES may never auto-decide {row['kind']} (hard limit)")
    state = "decided_owner" if decided_by == "owner" else "auto_decided_hermes"
    c.execute("UPDATE hermes_approvals SET state=?,decision=?,decided_by=?,"
              "reason=?,owner_notified=1 WHERE id=?",
              (state, decision, decided_by, reason, approval_id))
    _event(c, state, row["subject"],
           f"{row['kind']}: {decision} by {decided_by}; {reason}; "
           "owner notified; reversible where possible")
    c.commit(); c.close()
    return {"id": approval_id, "kind": row["kind"], "subject": row["subject"],
            "state": state, "decision": decision, "decided_by": decided_by,
            "reason": reason, "owner_notified": True,
            "reversible": bool(row["reversible"])}


def process_expired_approvals(now=None):
    """After 4h without Owner response: HERMES decides auto-decidable
    items (logged + owner notified + reversible); hard gates keep
    waiting for Owner regardless of elapsed time."""
    now = now or _now()
    c = db()
    rows = [dict(r) for r in c.execute(
        "SELECT * FROM hermes_approvals WHERE state IN"
        " ('awaiting_owner','awaiting_owner_hard_gate') ORDER BY id")]
    c.close()
    out = []
    for r in rows:
        if datetime.datetime.fromisoformat(r["deadline"]) > now:
            out.append({"id": r["id"], "kind": r["kind"],
                        "action": "still_waiting_owner",
                        "deadline": r["deadline"]})
        elif r["kind"] in AUTO_DECIDABLE and r["kind"] not in NEVER_AUTO_DECIDE:
            out.append(decide_approval(
                r["id"], "approved_within_preapproved_scope",
                decided_by="hermes",
                reason=f"owner no response in {APPROVAL_WAIT_HOURS}h; "
                       "within pre-approved scope"))
            out[-1]["action"] = "auto_decided_hermes"
        else:
            out.append({"id": r["id"], "kind": r["kind"],
                        "action": "hard_gate_waits_owner_regardless",
                        "state": "awaiting_owner_hard_gate"})
    return out


def pending_approvals():
    c = db()
    rows = [dict(r) for r in c.execute(
        "SELECT * FROM hermes_approvals ORDER BY id")]
    c.close(); return rows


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
    for r in c.execute("SELECT episode_id,COUNT(*) n FROM hermes_publications"
                       " WHERE state='draft_awaiting_owner_approval'"
                       " GROUP BY episode_id"):
        items.append({"gate": "owner_approval", "subject": r["episode_id"],
                      "detail": f"Publish package draft for {r['n']} platforms "
                                "awaiting owner approval (no OAuth/publish yet)"})
    for r in c.execute("SELECT id,director_slot,platform,category FROM"
                       " hermes_comment_drafts WHERE state LIKE 'draft%'"
                       " OR state LIKE 'held%'"):
        items.append({"gate": "owner_approval",
                      "subject": f"comment-{r['id']}",
                      "detail": f"slot {r['director_slot']:02d} {r['platform']} "
                                f"{r['category']} comment draft/moderation "
                                "awaiting owner approval"})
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
    matrix = platform_matrix(fleet)
    lines += ["", "## HERMES roles (Owner directive 2026-12-21)",
              "- Researcher per Director: niche/trends/story ideas/competitor+"
              "audience insights/fact-check queue",
              "- Manager per Director + fleet: schedule/queue/workers/quota/"
              "activation/daily report",
              "- Publishing Platform Manager: all platforms — uploads, "
              "captions/subtitles, thumbnails, pinned comments, comment "
              "moderation+reply drafts, community posts, analytics, "
              "disclosure, revenue ledger",
              f"- Platform matrix: {len(matrix)} destinations "
              f"({len(fleet)} Directors x {len(PLATFORMS)} platforms), "
              "OAuth connected: 0 (owner gate)",
              f"- Research queue: {len(research_queue())} task(s) queued",
              "- Owner gates: publish, public comment reply, brand deal, "
              "activation, OAuth, spending",
              f"- 4-hour rule: no Owner response in {APPROVAL_WAIT_HOURS}h -> "
              "HERMES decides within pre-approved scope (schedule/captions/"
              "comment moderation+replies/research/queue-retry/thumbnail/"
              "title/Shorts timing), logged + owner notified + reversible; "
              "hard limits (spending/signups/OAuth/first main publish/brand "
              "deal/activation/deletion/legal) wait Owner regardless",
              f"- Pending approvals: {len([a for a in pending_approvals() if a['state'].startswith('awaiting')])}"]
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
            "roles": list(HERMES_ROLES), "platform_destinations": len(platform_matrix(fleet)),
            "schedule": plan, "health": health_check(), "quota": quota_status()}


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "init":
        print(json.dumps(init_hermes(), indent=1, default=str))
    elif cmd == "schedule":
        print(json.dumps(schedule_next_7_days(), indent=1))
    elif cmd == "health":
        print(json.dumps(health_check(), indent=1))
    elif cmd == "roles":
        print(json.dumps({"roles": HERMES_ROLES, "owner_gates": OWNER_GATES,
                          "platforms": PLATFORMS}, indent=1))
    elif cmd == "platforms":
        print(json.dumps(platform_matrix(), indent=1))
    elif cmd == "research":
        slot = int(sys.argv[2]) if len(sys.argv) > 2 else 1
        topic = sys.argv[3] if len(sys.argv) > 3 else "next episode"
        print(json.dumps(research_brief(slot, topic), indent=1))
    elif cmd == "package":
        print(json.dumps(build_publish_package(
            1, sys.argv[2] if len(sys.argv) > 2 else "jarvis-s01e01",
            sys.argv[3] if len(sys.argv) > 3 else "Nightfall Ward 7"),
            indent=1))
    elif cmd == "moderate":
        print(json.dumps(draft_comment_reply(
            1, "youtube", " ".join(sys.argv[2:]) or "next episode kab?"),
            indent=1))
    elif cmd == "approvals":
        print(json.dumps({"policy": AUTO_DECISION_POLICY,
                          "pending": pending_approvals()}, indent=1))
    elif cmd == "process-approvals":
        print(json.dumps(process_expired_approvals(), indent=1))
    elif cmd == "quota":
        print(json.dumps(quota_status(), indent=1))
    elif cmd == "report":
        out = sys.argv[2] if len(sys.argv) > 2 else None
        text = daily_report()
        if out:
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out, "w") as f: f.write(text)
            print(out)
        else:
            print(text)
    else:
        print(json.dumps({"fleet": len(load_fleet()), "queue": queue_summary(),
                          "health": health_check(), "quota": quota_status(),
                          "escalations": escalations()}, indent=1, default=str))
