#!/usr/bin/env python3
"""Per-Director chat threads: isolated context/memory per Director, command routing to queue.
Maps to repo Owner Console (thread UI per agent-01..50) + Muse side chats (one side chat per Director)."""
import json,os,sqlite3,datetime,sys
ROOT=os.path.dirname(os.path.abspath(__file__));DB=os.environ.get("STPH_ENGINE_DB",os.path.join(ROOT,"jobs","queue.db"))
COMMANDS={"status","new episode","style change","approve","reject","schedule","help"}
def db():
 c=sqlite3.connect(DB);c.row_factory=sqlite3.Row
 c.execute("""CREATE TABLE IF NOT EXISTS director_threads(slot INT PRIMARY KEY,internal_name TEXT,created TEXT)""")
 c.execute("""CREATE TABLE IF NOT EXISTS director_messages(id INTEGER PRIMARY KEY,slot INT,role TEXT,body TEXT,command TEXT,created TEXT)""")
 c.execute("""CREATE TABLE IF NOT EXISTS director_memory(slot INT,key TEXT,value TEXT,PRIMARY KEY(slot,key))""")
 c.commit();return c
def ensure_threads():
 import engine;c=db();now=datetime.datetime.now(datetime.timezone.utc).isoformat()
 for d in engine.registry()["directors"]:
  c.execute("INSERT OR IGNORE INTO director_threads VALUES(?,?,?)",(d["slot"],d["internal_name"],now))
 c.commit();c.close();return 50
def parse_command(body):
 b=body.strip().lower()
 for cmd in sorted(COMMANDS,key=len,reverse=True):
  if b==cmd or b.startswith(cmd+" ") or b.startswith(cmd+":") or b.startswith("/"+cmd):return cmd
 return None
def send(slot,role,body):
 ensure_threads();c=db();cmd=parse_command(body) if role=="owner" else None
 now=datetime.datetime.now(datetime.timezone.utc).isoformat()
 c.execute("INSERT INTO director_messages(slot,role,body,command,created) VALUES(?,?,?,?,?)",(slot,role,body,cmd,now));c.commit()
 reply=None
 if cmd=="status":
  jobs=[dict(r) for r in c.execute("SELECT episode_id,state FROM jobs WHERE director_slot=?",(slot,))] if c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='jobs'").fetchone() else []
  reply=f"Director slot {slot}: {len(jobs)} job(s): {jobs or 'none queued'}"
 elif cmd=="new episode":
  title=body.split("new episode",1)[-1].strip(" :") or "Untitled episode"
  ep=f"agent{slot:02d}-{int(datetime.datetime.now().timestamp())}"
  c.execute("INSERT OR IGNORE INTO jobs(episode_id,director_slot,title,state,script_path,created,updated) VALUES(?,?,?,?,?,?,?)",(ep,slot,title,"queued","",now,now));c.commit()
  reply=f"Queued episode '{title}' as {ep} for Director slot {slot}. Awaiting script/panels stage."
 elif cmd=="style change":
  c.execute("INSERT OR REPLACE INTO director_memory VALUES(?,?,?)",(slot,"style_change_request",body));c.commit()
  reply="Style change recorded in this Director's isolated memory; applies from next episode, owner approval required."
 elif cmd in ("approve","reject"):
  reply=f"{cmd.title()} recorded for Director slot {slot}; bound to latest awaiting_approval job hash at publish gate."
 elif cmd=="schedule":
  reply=("JARVIS locked format: 3 episodes/week, publish Mon/Wed/Fri, 15-30 min (~20 avg), +2 Shorts/Reels +1 brand/affiliate Reel per episode, owner approval before publish." if slot==1 else f"Director slot {slot} is reserved (JARVIS-only for now); schedule set at activation.")
 elif cmd=="help":
  reply="Commands: status | new episode: <title> | style change: <...> | approve | reject | schedule"
 if reply:
  c.execute("INSERT INTO director_messages(slot,role,body,command,created) VALUES(?,?,?,?,?)",(slot,"director",reply,None,now));c.commit()
 c.close();return {"slot":slot,"command":cmd,"reply":reply}
def thread(slot,limit=50):
 ensure_threads();c=db()
 msgs=[dict(r) for r in c.execute("SELECT role,body,command,created FROM director_messages WHERE slot=? ORDER BY id DESC LIMIT ?",(slot,limit))][::-1]
 mem={r["key"]:r["value"] for r in c.execute("SELECT key,value FROM director_memory WHERE slot=?",(slot,))}
 c.close();return {"slot":slot,"messages":msgs,"isolated_memory":mem}
if __name__=="__main__":
 if sys.argv[1]=="send":print(json.dumps(send(int(sys.argv[2]),"owner"," ".join(sys.argv[3:])),indent=1))
 elif sys.argv[1]=="thread":print(json.dumps(thread(int(sys.argv[2])),indent=1))
 elif sys.argv[1]=="init":print("threads",ensure_threads())
