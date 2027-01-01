#!/usr/bin/env python3
"""STPH production engine prototype: 50-director registry, job queue (SQLite),
round-robin scheduler (JARVIS locked: 3 eps/week, Mon/Wed/Fri), pipeline runner (panels manifest -> voice -> ffmpeg assembly -> QC).
Local only. No publishing, no network."""
import pathlib, json, os, re, sqlite3, subprocess, sys, hashlib, datetime
ROOT=os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0,ROOT)
import style_config as STYLE  # Indian Shinkai Horror (JARVIS visuals, owner 2026-12-21)
import hermes as HERMES  # Researcher + Manager + Publishing Platform Manager (owner 2026-12-21)
DB=os.environ.get("STPH_ENGINE_DB",os.path.join(ROOT,"jobs","queue.db"))
# internal, public brand, niche/language, art, palette, camera, characters, voices, bgm/sfx
BLUEPRINT=[
("JARVIS","Midnight Horror Studios","Hindi/Hinglish horror thriller suspense",STYLE.ART_STYLE,STYLE.PALETTE_STR,STYLE.CAMERA_STR+", silence-before-scare",STYLE.CHARACTER_STR,"deep Hindi narrator, trembling female lead, panicked male relief, ghost whisper echo",STYLE.BGM_PROMPT+" + bell audio logo, payal/ECG/creak"),
("AI NEWS","AI News Daily","Hindi/English AI and technology news","clean motion-graphic newsroom, 3D product renders","electric blue/white","fast cuts, data zooms, lower-third explainers","anchor avatar + robot mascot","crisp bilingual anchor","synth pulse, notification chimes"),
("COSMOS","Cosmos","Hindi space science astronomy","photoreal CGI space, nebula vistas","deep black, violet, star white","slow orbital dolly, scale zooms","astronaut silhouette narrator","calm deep narrator","ambient pads, sub rumble"),
("NEWTON","Newton Bharat","Hindi Indian current affairs opportunities","documentary illustrated explainer","saffron/white/green muted","map zooms, street-level pans","citizen characters","energetic Hindi explainer","news strings, dholak light"),
("AADI","Aadi Discoveries","Hindi global research discoveries","cinematic nature/documentary illustration","earth greens, ocean blue","aerial sweeps, macro push-ins","explorer host","curious narrator","world percussion, nature ambience"),
("TECH MASTER","Tech Master","Hindi technology education","isometric tech illustration, screen demos","dark grey, cyan accents","screen zoom, diagram builds","engineer host avatar","friendly teacher","lo-fi tech beat, UI clicks"),
("LAKME","Lakme Katha","Hindi Indian mythology","painterly epic illustration, miniature-art inspired","gold, maroon, temple lamp","epic wide, slow divine push-in","deity/hero consistent designs, respectful","resonant katha narrator","tanpura, conch, temple bell, veena motif"),
("SHERLOCK","Sherlock Files","Hindi crime mystery investigation","noir comic panels","monochrome + red accent","clue ECU, interrogation two-shot","detective + sidekick","dry detective, nervous witness","jazz noir piano, rain, typewriter"),
("CHRONOS","Chronos History","Hindi history","sepia archival illustration, map animation","sepia, parchment, ink","timeline pans, battlefield wide","historical figures stylized","authoritative narrator","orchestral strings, war drums sparse"),
("BUTTERFLY","Butterfly Love","Hindi romance emotional","soft shoujo/webtoon romance","pastel pink, golden hour","slow close-ups, bokeh pans","romantic leads consistent","soft female + warm male","piano, strings, rain ambience")]
EXTRA_NAMES=["ORION","VEGA","ATLAS","NOVA","ECHO","ONYX","ZEPHYR","QUARTZ","LOTUS","PEACOCK","TIGER","MONSOON","SAHARA","HIMALAYA","GANGA","YAMUNA","KAVERI","NARMADA","BRAHMAPUTRA","INDUS","ARYA","KARMA","DHARMA","MOKSHA","SHAKTI","RUDRA","AGNI","VAYU","VARUN","SURYA","CHANDRA","TARA","NAKSHATRA","GRAHA","KETU","RAHU","SHANI","MANGAL","BUDH","GURU"]
ART=["watercolor storybook","flat vector explainer","3D clay render","retro comic halftone","ink wash sumi-e","pixel-art adventure","paper-cut collage","stained-glass illustration","chalkboard sketch","neon cyberpunk anime"]
# Owner-locked JARVIS format (2026-12-21). Supersedes 6/week, 30-50 min for JARVIS.
LOCKED_FORMAT={"director":"JARVIS","episodes_per_week":3,"publish_weekdays":["Monday","Wednesday","Friday"],
 "episode_minutes_min":15,"episode_minutes_max":30,"episode_minutes_target_avg":20,
 "package":"1 main episode + 2 Shorts/Reels + 1 brand/affiliate Reel",
 "shorts_reels_per_episode":2,"brand_reels_per_episode":1,
 "provider_stack":"multi-model (4-5 free-tier + 3 open-source per stage, auto-failover)",
 "scope":"JARVIS-only; slots 02-50 reserved","cost_policy":"zero-cost",
 "owner_approval_before_publish":True,"locked_on":"2026-12-21"}
# Per-Director format defaults (owner check 2026-12-21): every Director has
# own niche/style/duration/frequency/publish days/package. JARVIS is locked;
# named Directors have niche-sensible defaults, placeholders provisional
# defaults owner confirms/renames at activation (1-3 wk gap, after JARVIS
# proof). Zero-cost: frequency/duration capped so free-tier+open-source
# multi-model pipeline can complete episodes; news is shorter/more frequent
# (motion graphics), epic/mythology longer/less frequent (animation load).
def _fmt(per_week,days,lo,target,hi,shorts=2,brand=1,status="default (owner confirms at activation)"):
    return {"episodes_per_week":per_week,"publish_weekdays":days,
     "episode_minutes_min":lo,"episode_minutes_target_avg":target,"episode_minutes_max":hi,
     "shorts_reels_per_episode":shorts,"brand_reels_per_episode":brand,
     "package":f"1 main episode ({lo}-{hi} min, ~{target} avg) + {shorts} Shorts/Reels + {brand} brand/affiliate Reel",
     "status":status,"cost_policy":"zero-cost","owner_approval_before_publish":True}
DIRECTOR_FORMATS={
 "JARVIS":_fmt(3,["Monday","Wednesday","Friday"],15,20,30,status="locked 2026-12-21"),
 "AI NEWS":_fmt(5,["Monday","Tuesday","Wednesday","Thursday","Friday"],5,8,10,shorts=3),
 "COSMOS":_fmt(2,["Tuesday","Saturday"],12,15,20),
 "NEWTON":_fmt(3,["Tuesday","Thursday","Saturday"],8,12,15),
 "AADI":_fmt(2,["Wednesday","Sunday"],12,18,25),
 "TECH MASTER":_fmt(3,["Tuesday","Thursday","Saturday"],10,14,18,shorts=3),
 "LAKME":_fmt(2,["Saturday","Sunday"],15,20,30),
 "SHERLOCK":_fmt(2,["Friday","Sunday"],15,20,25),
 "CHRONOS":_fmt(2,["Tuesday","Friday"],12,16,22),
 "BUTTERFLY":_fmt(3,["Wednesday","Friday","Sunday"],10,15,20)}
_PLACEHOLDER_FORMATS=[_fmt(2,["Monday","Thursday"],10,15,20),_fmt(3,["Tuesday","Thursday","Saturday"],8,12,18),
 _fmt(2,["Wednesday","Saturday"],15,20,30),_fmt(1,["Sunday"],20,30,40),_fmt(3,["Monday","Wednesday","Friday"],10,14,20)]
_PLACEHOLDER_NICHES=["space exploration","astronomy wonders","geography and maps","science experiments","audio stories","dark mystery","travel India","puzzles and logic","nature and gardens","birds and wildlife","wildlife India","weather and monsoon","desert cultures","mountain life","river Ganga stories","river cities","South India culture","central India heritage","Northeast India","ancient trade routes","Indian heroes","karma and life lessons","dharma stories","spiritual journeys","women achievers","devotional stories","fire and festivals","wind and sky","oceans and sailors","sun and seasons","moon and tides","stars and constellations","astrology basics","planets explained","comets and eclipses","eclipses and omens","Saturday special stories","Mars missions","Mercury and inner planets","wisdom and gurus"]
_VOICE_PRESETS=["warm narrator + young co-host","deep narrator + female explainer","energetic host + expert guest voice","calm storyteller + child-question voice","documentary narrator + field reporter"]
_BGM_PRESETS=["sparse piano + ambient pad","light tabla + synth motif","orchestral strings sparse","folk flute + soft percussion","lo-fi beat + nature ambience"]
def director_format(name,slot):
    if name in DIRECTOR_FORMATS:return dict(DIRECTOR_FORMATS[name])
    f=dict(_PLACEHOLDER_FORMATS[(slot-11)%len(_PLACEHOLDER_FORMATS)])
    f["status"]="provisional default (owner confirms niche/format at activation)";return f
PAL=["indigo/gold","mint/cream","coral/navy","olive/rust","lavender/silver","turquoise/sand","crimson/charcoal","sky/white","amber/brown","magenta/teal"]
# Owner activation plan (2026-12-21): other Directors one by one, 1-3 weeks gap,
# only after JARVIS proof/earning. Order differs from slot numbers (AADI slot 5
# activates after CHRONOS); remaining slots follow in slot order.
ACTIVATION_ORDER=["AI NEWS","COSMOS","NEWTON","TECH MASTER","LAKME","SHERLOCK","CHRONOS","AADI","BUTTERFLY"]
ACTIVATION_PLAN={"policy":"one Director at a time, 1-3 weeks gap between activations",
 "precondition":"JARVIS proof (full episode at quality bar) and earning proof; owner approves each activation",
 "order":ACTIVATION_ORDER,"then":"remaining reserved slots in slot order (owner renames placeholders)",
 "gap_weeks_min":1,"gap_weeks_max":3,"recorded_on":"2026-12-21",
 "per_director_checklist":["brand/style lock","accounts created by owner (YouTube/Instagram/Facebook)",
  "OAuth approved by owner","JARVIS-replica pipeline config (niche/language/style/voices)",
  "schedule stagger vs active Directors (HERMES)","commerce/affiliate service enabled",
  "proof episode + owner approval before publish"],
 "note":"No accounts/production for reserved Directors until their activation turn."}
# Replica team: every Director slot carries the same department structure;
# shared worker pool executes, style/niche/voices/accounts are per-Director
# config. Isolation: separate identity, memory, IP, queue, calendar,
# publishing destinations and commercial records per slot (blueprint).
REPLICA_DEPARTMENTS=["story","script","research","character_design","background_art",
 "animation","voice_casting","music_bgm","sound_sfx","subtitles","editing_assembly",
 "thumbnail_packaging","quality_control","publishing","social_community","analytics",
 "commerce_affiliate_brand","legal_ip_rights","finance_revenue"]
WORKER_ROLES=["script","panels","animation","voice","score","assembly","qc","publish","render"]
ISOLATION={"identity":"per-Director","memory":"per-Director","ip":"per-Director",
 "queue":"per-Director (director_slot scoped)","calendar":"per-Director",
 "destinations":"per-Director accounts, no token sharing",
 "commercial_records":"per-Director ledger","chat_thread":"per-Director"}
def activation_rank(name,slot):
    if slot==1:return 0
    if name in ACTIVATION_ORDER:return ACTIVATION_ORDER.index(name)+1
    return len(ACTIVATION_ORDER)+(slot-10)

def registry():
    dirs=[]
    for i in range(1,51):
        if i<=len(BLUEPRINT):
            name,brand,niche,art,pal,cam,chars,voices,bgm=BLUEPRINT[i-1]
        else:
            j=i-11;name=EXTRA_NAMES[j];brand=f"{name.title()} Studios (placeholder, owner to rename)"
            niche=f"Hindi {_PLACEHOLDER_NICHES[j]} (provisional, owner to confirm)";art=ART[j%len(ART)]+f" variant {j//len(ART)+1}"
            pal=PAL[j%len(PAL)]+f" / accent shade {j//len(PAL)+1}";cam=f"signature camera grammar preset {j+1}: "+["push-in","pan","ECU","tracking","aerial","dolly"][j%6]+"-led rotation"
            chars=f"original consistent cast, design preset {j+1} TBD at activation";voices=_VOICE_PRESETS[j%len(_VOICE_PRESETS)]+f" (cast preset {j+1})"
            bgm=_BGM_PRESETS[j%len(_BGM_PRESETS)]+f", signature motif {j+1}, sparse original score rule"
        fmt=director_format(name,i)
        dirs.append({"slot":i,"agent_id":f"agent-{i:02d}","internal_name":name,
          "public_brand":brand,"niche_language":niche,"status":"active" if i==1 else "reserved",
          "visual_style":{"art_style":art,"palette":pal,"camera_grammar":cam,"character_design_rules":chars,"style_id":STYLE.STYLE_ID if i==1 else None,"grading":STYLE.GRADING if i==1 else None,"locations":STYLE.LOCATIONS if i==1 else None,"thumbnail_formula":STYLE.THUMBNAIL_FORMULA if i==1 else None},
          "voice_cast":voices,"bgm_sfx_signature":bgm,
          "pipeline":"jarvis-replica-v1 (shared workers; style is config, not code)",
          "departments":REPLICA_DEPARTMENTS,"worker_roles":WORKER_ROLES,"isolation":ISOLATION,
          "schedule_slot":("/".join(d[:3] for d in fmt["publish_weekdays"])+f" publish, {fmt['episodes_per_week']} episodes/week"+(" (locked 2026-12-21)" if i==1 else f" (default, activation #{activation_rank(name,i)})")),
          "format":fmt,
          "owner_approval_required":True,
          "destinations":["youtube","youtube_shorts","instagram","facebook","snapchat","bilibili"],
          "episode_minutes":[fmt["episode_minutes_min"],fmt["episode_minutes_target_avg"],fmt["episode_minutes_max"]],
          "package":fmt["package"],
          "locked_format":LOCKED_FORMAT if i==1 else None,
          "activation_rank":activation_rank(name,i),
          "activation_note":"active (JARVIS proof/earning gate before Director 2)" if i==1 else
            f"reserved; activation #{activation_rank(name,i)} in owner plan, 1-3 weeks after previous Director, after JARVIS proof/earning"})
        dirs[-1]["hermes"]=HERMES.hermes_assignment(dirs[-1])
    return {"directors":dirs,"capacity":50,"active":1,"distinct_visual_styles":len({d['visual_style']['art_style'] for d in dirs}),
            "activation_plan":ACTIVATION_PLAN,
            "hermes":{"roles":list(HERMES.HERMES_ROLES),"owner_gates":HERMES.OWNER_GATES,
             "platforms":list(HERMES.PLATFORMS),"platform_destinations":len(HERMES.platform_matrix(dirs)),
             "oauth_connected":0,"policy":"HERMES researcher+manager per Director, publishing platform manager all platforms; drafts only, owner approval before publish/public reply/brand deal"}}

def db():
    os.makedirs(os.path.dirname(DB),exist_ok=True)
    c=sqlite3.connect(DB);c.row_factory=sqlite3.Row
    c.execute("""CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,episode_id TEXT UNIQUE,
      director_slot INT,title TEXT,state TEXT,script_path TEXT,output_path TEXT,qc TEXT,retries INT DEFAULT 0,
      created TEXT,updated TEXT)""");c.commit();return c

EPISODE_ID_RE=re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
def validate_episode_id(episode_id):
    if not EPISODE_ID_RE.match(str(episode_id)) or ".." in str(episode_id):
        raise ValueError(f"invalid episode_id {episode_id!r}")
    return str(episode_id)
def validate_slot(slot,allow_reserved=False):
    if not isinstance(slot,int) or isinstance(slot,bool) or not 1<=slot<=50:
        raise ValueError(f"director_slot must be 1..50, got {slot!r}")
    if not allow_reserved and registry()["directors"][slot-1]["status"]!="active":
        raise ValueError(f"Director slot {slot} is reserved (JARVIS-only locked scope)")
    return slot
def enqueue(episode_id,slot,title,script_path,allow_reserved=False):
    validate_episode_id(episode_id);validate_slot(slot,allow_reserved)
    if not str(title).strip(): raise ValueError("title required")
    c=db();now=datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        c.execute("INSERT INTO jobs(episode_id,director_slot,title,state,script_path,created,updated) VALUES(?,?,?,?,?,?,?)",
          (episode_id,slot,title,"queued",script_path,now,now));c.commit()
    except sqlite3.IntegrityError:
        c.close();raise ValueError(f"episode_id {episode_id!r} already exists; refusing to overwrite job state")
    c.close()

def rotation(active_slots,episodes_per_week=3,weeks=1):
    """Fair round-robin: each active director gets floor/ceil share; JARVIS first."""
    if not active_slots:return []
    plan=[];idx=0
    for w in range(weeks):
        for d in range(episodes_per_week):
            plan.append({"week":w+1,"day":d+1,"director_slot":active_slots[idx%len(active_slots)]});idx+=1
    return plan

def probe(path):
    out=subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-show_entries","stream=codec_type,width,height","-of","json",path],text=True)
    return json.loads(out)

def run_job(episode_id):
    validate_episode_id(episode_id)
    c=db();row=c.execute("SELECT * FROM jobs WHERE episode_id=?",(episode_id,)).fetchone()
    if not row:c.close();raise SystemExit(f"job {episode_id} not found")
    if row["state"] not in ("queued","failed"):
        c.close();raise ValueError(f"job {episode_id} state {row['state']!r} is not runnable (queued/failed only)")
    try:
        return _run_job_inner(c,row,episode_id)
    except Exception as e:
        c.execute("UPDATE jobs SET state='failed',retries=COALESCE(retries,0)+1,qc=?,updated=? WHERE episode_id=?",
          (json.dumps({"pass":False,"publishable":False,"error":str(e)[:500]}),
           datetime.datetime.now(datetime.timezone.utc).isoformat(),episode_id));c.commit();c.close();raise
def _run_job_inner(c,row,episode_id):
    with open(row["script_path"]) as f: script=json.load(f)
    lines=script["lines"]
    if not lines: raise ValueError("script has no lines")
    outdir=os.path.join(ROOT,"out",episode_id);os.makedirs(outdir,exist_ok=True)
    # panels manifest
    manifest={"episode_id":episode_id,"panels":[{"line":i,"panel":l["panel"],"speaker":l["speaker"],"text":l["text"]} for i,l in enumerate(lines)]}
    with open(os.path.join(outdir,"panels-manifest.json"),"w") as f: json.dump(manifest,f,indent=1)
    # assembly: each panel image + voice line, 1280x720, zoompan motion
    segs=[]
    for i,l in enumerate(lines):
        seg=os.path.join(outdir,f"seg{i:02d}.mp4");segs.append(seg)
        dur=float(probe(l["voice"])["format"]["duration"])+0.6
        subprocess.run(["ffmpeg","-y","-v","error","-loop","1","-i",l["panel"],"-i",l["voice"],
          "-filter_complex",f"[0:v]scale=1408:792,zoompan=z='min(zoom+0.0008,1.12)':d={int(dur*24)}:s=1280x720:fps=24,format=yuv420p[v]",
          "-map","[v]","-map","1:a","-t",str(dur),"-c:v","libx264","-preset","veryfast","-c:a","aac","-shortest",seg],check=True)
    concat=os.path.join(outdir,"concat.txt")
    with open(concat,"w") as f: f.write("".join(f"file '{s}'\n" for s in segs))
    master=os.path.join(outdir,"master.mp4")
    subprocess.run(["ffmpeg","-y","-v","error","-f","concat","-safe","0","-i",concat,"-c","copy",master],check=True)
    # QC
    p=probe(master);dur=float(p["format"]["duration"])
    v=[s for s in p["streams"] if s["codec_type"]=="video"][0]
    a=[s for s in p["streams"] if s["codec_type"]=="audio"]
    vol=subprocess.run(["ffmpeg","-i",master,"-af","volumedetect","-f","null","-"],capture_output=True,text=True).stderr
    mean=[x for x in vol.splitlines() if "mean_volume" in x]
    mean_db=None
    if mean:
        try: mean_db=float(mean[0].split(":")[-1].replace("dB","").strip())
        except ValueError: pass
    target=script.get("target_duration_s",60)
    technical=bool(abs(dur-target)<=max(15,0.1*target) and v["width"]==1280 and v["height"]==720
                   and a and mean_db is not None and -26<=mean_db<=-12)
    # This assembly path is zoompan over still panels: technical pass only.
    # It must never be reported publishable (owner rejects slideshow feel,
    # requires lip-sync/subtitles/emotional voices verified separately).
    quality_fails=["slideshow_zoompan_only","lip_sync_not_verified","subtitles_missing"]
    if dur<15*60: quality_fails.append("below_locked_15min_episode_floor_or_mini_sample")
    qc={"duration_s":round(dur,2),"width":v["width"],"height":v["height"],"audio_streams":len(a),
        "mean_volume":mean[0].split(":")[-1].strip() if mean else None,"mean_volume_db":mean_db,
        "sha256":hashlib.sha256(pathlib.Path(master).read_bytes()).hexdigest(),
        "pass":technical,"technical_pass":technical,"publishable":False,
        "quality_fails":quality_fails,
        "note":"awaiting_approval = owner quality gate, NOT publish-ready"}
    with open(os.path.join(outdir,"qc.json"),"w") as f: json.dump(qc,f,indent=1)
    state="awaiting_approval" if qc["pass"] else "failed"
    c.execute("UPDATE jobs SET state=?,output_path=?,qc=?,updated=? WHERE episode_id=?",
      (state,master,json.dumps(qc),datetime.datetime.now(datetime.timezone.utc).isoformat(),episode_id));c.commit();c.close()
    return qc

def status():
    c=db();rows=[dict(r) for r in c.execute("SELECT episode_id,director_slot,title,state,output_path FROM jobs")];c.close()
    reg=registry()
    return {"directors_capacity":50,"active_directors":reg["active"],"jobs":rows,
            "locked_format":LOCKED_FORMAT,"rotation_3_per_week_active_only":rotation([1]),"rotation_if_10_active":rotation(list(range(1,11)))}

if __name__=="__main__":
    cmd=sys.argv[1] if len(sys.argv)>1 else "status"
    if cmd=="registry":
        p=os.path.join(ROOT,"config","directors.json");os.makedirs(os.path.dirname(p),exist_ok=True)
        with open(p,"w") as f: json.dump(registry(),f,indent=1)
        print(p)
    elif cmd=="enqueue":enqueue(sys.argv[2],int(sys.argv[3]),sys.argv[4],sys.argv[5]);print("queued",sys.argv[2])
    elif cmd=="run":print(json.dumps(run_job(sys.argv[2]),indent=1))
    elif cmd=="status":print(json.dumps(status(),indent=1))
