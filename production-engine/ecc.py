"""ECC — Engineering authority for ST Production House.
Architecture, infrastructure, security, reliability, media pipeline quality.
Local checks only; no push/cloud/publishing/spending."""
import json, subprocess, pathlib, datetime
ENGINE=pathlib.Path(__file__).resolve().parent
# Works in both layouts: ~/workspace/stph/production-engine (repo sibling)
# and <repo>/production-engine (repo is parent).
REPO=(ENGINE.parent/"ST-Production-House-Unified") if (ENGINE.parent/"ST-Production-House-Unified").exists() else ENGINE.parent

SECURITY_HIGHS={
 "H1 MFA server-side":"fixed, merged PR #331",
 "H2 bootstrap window":"fixed, merged PR #331",
 "H3 CI supply-chain":"fixed, merged PR #337; GitHub settings owner-reported done 2026-12-21, not connector-verifiable",
 "H4 AutoDev PAT":"fixed, merged PR #337 (owner-dispatch only); AUTODEV_TOKEN deletion owner-reported done 2026-12-21",
 "H5 cookie SameSite":"fixed in-repo",
 "H6 bearer in JSON":"fixed in-repo",
 "H7 Vault root/TLS":"partial config/docs; live rehearsal pending",
 "H8 DB least-privilege/RLS":"partial code/config; live Postgres verification pending"}

QC_THRESHOLDS=dict(min_width=1280,min_height=720,audio_mean_db_range=(-26,-12),
 audio_max_db_max=-0.5,subtitle_required=True,motion_required=True,
 reject_rules=["slideshow: static panels with zoom-only motion",
  "doom-BGM: repetitive dhol/beat throughout",
  "robotic voices","voice/visual sync drift","readable wrong text/names",
  "black/frozen gaps >2s unintended","clipped audio"])

INFRA_CHECKLIST=[
 ("Oracle Always Free control plane","signup FAILED 2026-12-21; replaced by HF Spaces + GitHub Actions + Cloudflare Workers"),
 ("Neon free Postgres + RLS rehearsal","project ready Singapore + API live-verified 2026-12-21; RLS/migration rehearsal pending"),
 ("Hugging Face Spaces/models","SamSmiith007/Mid Night Studio live-verified 2026-12-21; Space deploy pending"),
 ("Cloudflare Workers / R2 storage","account done; R2 SKIPPED owner (card for overage); storage GitHub/Drive/local + Neon metadata"),
 ("GitHub Actions render overflow","workflows hardened PR #337; render workflow rehearsal pending"),
 ("Vault init/unseal/AppRole/TLS/backup","live rehearsal pending (H7 partial)"),
 ("Backup/restore drill + 24h soak","pending live deploy"),
 ("OAuth YouTube/Instagram/Facebook","prep only; owner approval pending, no publish"),
 ("Owner account claim + MFA","owner action pending")]

def sh(cmd,cwd=None):
 try: return subprocess.run(cmd,cwd=cwd,capture_output=True,text=True,timeout=30).stdout.strip()
 except Exception as e: return f"ERROR {e}"

def health_audit():
 audit={}
 audit["date"]=datetime.date.today().isoformat()
 audit["repo_branch"]=sh(["git","branch","--show-current"],REPO)
 audit["repo_head"]=sh(["git","log","-1","--oneline"],REPO)
 audit["repo_changed_files"]=len([l for l in sh(["git","status","--porcelain"],REPO).splitlines() if l])
 audit["engine_modules"]={m:(ENGINE/m).exists() for m in ["engine.py","chat.py","commerce.py","ecc.py","hermes.py","providers.py","director_runtime.py","qc_scorecard.py","render_optimizer.py"]}
 try:
  d=json.loads((ENGINE/"config/directors.json").read_text())["directors"]
  audit["directors"]=len(d)
  audit["distinct_styles"]=len({x["visual_style"]["art_style"] for x in d})
  audit["active"]=[x["internal_name"] for x in d if x.get("status")=="active"]
 except Exception as e: audit["directors_error"]=str(e)
 audit["security_highs"]=SECURITY_HIGHS
 audit["infra"]=INFRA_CHECKLIST
 return audit

def qc_gate(meta):
 """meta: width,height,duration,target_duration,audio_mean_db,audio_max_db,subtitles,motion_score,flags"""
 fails=[]
 if meta.get("width",0)<QC_THRESHOLDS["min_width"] or meta.get("height",0)<QC_THRESHOLDS["min_height"]: fails.append("resolution")
 if abs(meta.get("duration",0)-meta.get("target_duration",0))>0.5: fails.append("duration")
 lo,hi=QC_THRESHOLDS["audio_mean_db_range"]
 if not lo<=meta.get("audio_mean_db",-99)<=hi: fails.append("audio level")
 if meta.get("audio_max_db",0)>QC_THRESHOLDS["audio_max_db_max"]: fails.append("audio clipping")
 if not meta.get("subtitles"): fails.append("subtitles missing")
 if meta.get("motion_score",0)<=0: fails.append("slideshow: no motion")
 for f in meta.get("flags",[]):
  if f in ("doom_bgm","robotic_voice","sync_drift","wrong_text"): fails.append(f)
 return {"pass":not fails,"fails":fails}

def runbook(incident="worker_failure"):
 steps={
 "worker_failure":["HERMES marks heartbeat stale","requeue job from checkpoint","ECC checks logs/quota","retry max 3 then DLQ","alert Chief of Staff"],
 "qc_fail":["block publish","record fail reasons","regenerate failed stage only","re-QC","owner approval after pass"],
 "quota_exhausted":["pause low-priority Directors","shift render to overflow pool","resume on quota reset","report in daily ops"],
 "security_incident":["freeze publishing","rotate affected credentials via owner","audit logs","ECC report to Owner before resume"]}
 return steps.get(incident,steps["worker_failure"])

def daily_report(path=None):
 a=health_audit()
 lines=[f"# ECC Daily Report — {a['date']}","",
 "ECC = engineering authority (architecture, infra, security, reliability, pipeline quality). Peer: HERMES operations. Reports to Chief of Staff / Owner.","",
 "## Verified system health",
 f"- Repo branch: `{a['repo_branch']}` HEAD `{a['repo_head']}` changed files: {a['repo_changed_files']} (uncommitted, push gated)",
 f"- Engine modules: {a['engine_modules']}",
 f"- Directors registry: {a.get('directors')} Directors, {a.get('distinct_styles')} distinct styles, active: {a.get('active')}",
 "- Repo/engine test counts: see latest audit run (not hardcoded here)","",
 "## Security High fixes"]+[f"- {k}: {v}" for k,v in SECURITY_HIGHS.items()]+[
 "","## Pipeline quality gates (owner feedback encoded)",
 f"- Thresholds: {QC_THRESHOLDS}","",
 "## Infra readiness"]+[f"- {k}: {v}" for k,v in INFRA_CHECKLIST]+[
 "","## Incident runbooks"]+[f"- {i}: {' -> '.join(runbook(i))}" for i in
 ["worker_failure","qc_fail","quota_exhausted","security_incident"]]+[
 "","## Honest status","Local prototype + HF/Neon connectors live-verified; 24x7 cloud operational only after live deploy rehearsal, OAuth, soak, owner acceptance. Zero-cost policy enforced."]
 text="\n".join(lines)+"\n"
 if path: pathlib.Path(path).write_text(text)
 return text

if __name__=="__main__":
 out=pathlib.Path.home()/f"workspace/your_files/ECC-Daily-Report-{datetime.date.today().isoformat()}.md"
 print(daily_report(out)); print("WROTE",out)
