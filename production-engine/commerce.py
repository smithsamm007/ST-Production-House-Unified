#!/usr/bin/env python3
"""Affiliate / brand promotion / ad revenue service (local prototype).
Owner inputs product -> promo segment in Director voice/style + mandatory disclosure
+ approval gate + revenue ledger per Director/brand. No misleading claims."""
import json,os,sqlite3,datetime,sys,re
from urllib.parse import urlparse
ROOT=os.path.dirname(os.path.abspath(__file__));DB=os.environ.get("STPH_ENGINE_DB",os.path.join(ROOT,"jobs","queue.db"))
# Locked JARVIS package: 1 brand/affiliate Reel per episode (+2 Shorts/Reels)
BRAND_REELS_PER_EPISODE=1
SHORTS_REELS_PER_EPISODE=2
PLACEMENTS={"in-episode mention","dedicated brand reel","pinned comment/description","short"}
BANNED_CLAIMS=["guaranteed","100% cure","miracle cure","risk-free profit","double your money","get rich quick"]
BANNED_CATEGORIES=["betting","gambling","casino","tobacco","cigarette","vape","vaping"]
def db():
 c=sqlite3.connect(DB);c.row_factory=sqlite3.Row
 c.execute("""CREATE TABLE IF NOT EXISTS brand_campaigns(id INTEGER PRIMARY KEY,brand TEXT,product TEXT,link TEXT,
  price TEXT,offer TEXT,talking_points TEXT,director_slot INT,episode_id TEXT,placement TEXT,
  disclosure TEXT,promo_script TEXT,state TEXT,created TEXT)""")
 c.execute("""CREATE TABLE IF NOT EXISTS revenue_ledger(id INTEGER PRIMARY KEY,campaign_id INT,director_slot INT,
  brand TEXT,source TEXT,clicks INT DEFAULT 0,conversions INT DEFAULT 0,amount_inr REAL DEFAULT 0,created TEXT)""")
 c.commit();return c
def _norm(text): return re.sub(r"[^a-z0-9%]+"," ",str(text).lower()).strip()
def validate(p):
 assert p["placement"] in PLACEMENTS,f"placement must be one of {PLACEMENTS}"
 slot=p.get("director_slot")
 assert isinstance(slot,int) and not isinstance(slot,bool) and 1<=slot<=50,f"director_slot must be 1..50, got {slot!r}"
 assert slot==1,"Director slot is reserved (JARVIS-only locked scope)"
 u=urlparse(str(p.get("link","")))
 assert u.scheme in ("http","https") and u.netloc and ("." in u.netloc or u.netloc.startswith("localhost")),"link must be a valid http(s) URL with host"
 raw=" ".join(str(p.get(k,"")) for k in ("brand","product","price","offer"))+" "+" ".join(p.get("talking_points") or [])
 text=_norm(raw); compact=text.replace(" ","")
 bad=[b for b in BANNED_CLAIMS+BANNED_CATEGORIES if _norm(b) in text or _norm(b).replace(" ","") in compact]
 assert not bad,f"blocked claims/categories: {bad}"
 assert p.get("brand") and p.get("product"),"brand and product required"
 return True
def disclosure(p):
 kind="Paid promotion" if p.get("paid") else "Affiliate link"
 return (f"{kind}: This segment promotes {p['product']} by {p['brand']}. "
  f"{'We may earn a commission if you buy through our link, at no extra cost to you. ' if not p.get('paid') else ''}"
  "Please check price/offer on the seller page before buying. #ad #sponsored")
def promo_script(p):
 validate(p)
 import engine;d=engine.registry()["directors"][p["director_slot"]-1]
 points="; ".join(p["talking_points"])
 return (f"[{d['public_brand']} | {d['visual_style']['art_style']} | voice: {d['voice_cast']}]\n"
  f"HOST: Doston, ek chhota sa break. Aaj ka partner hai {p['brand']} ka {p['product']}"
  f"{' — '+p['price'] if p.get('price') else ''}{' ('+p['offer']+')' if p.get('offer') else ''}. {points}. "
  f"Link description/pinned comment mein hai: {p['link']}\nDISCLOSURE (spoken + on-screen + description): {disclosure(p)}")
def add_campaign(p):
 validate(p);c=db();now=datetime.datetime.now(datetime.timezone.utc).isoformat()
 cur=c.execute("""INSERT INTO brand_campaigns(brand,product,link,price,offer,talking_points,director_slot,
  episode_id,placement,disclosure,promo_script,state,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
  (p["brand"],p["product"],p["link"],p.get("price",""),p.get("offer",""),json.dumps(p["talking_points"]),
   p["director_slot"],p.get("episode_id",""),p["placement"],disclosure(p),promo_script(p),
   "awaiting_owner_approval",now));c.commit();cid=cur.lastrowid;c.close()
 return {"campaign_id":cid,"state":"awaiting_owner_approval","disclosure":disclosure(p),"promo_script":promo_script(p)}
def approve(cid):
 c=db();row=c.execute("SELECT state FROM brand_campaigns WHERE id=?",(cid,)).fetchone()
 if not row:c.close();raise KeyError(f"campaign {cid} not found")
 if row["state"] not in ("awaiting_owner_approval","approved"):
  c.close();raise ValueError(f"campaign {cid} state {row['state']!r} cannot be approved")
 c.execute("UPDATE brand_campaigns SET state='approved' WHERE id=?",(cid,));c.commit();c.close();return {"campaign_id":cid,"state":"approved"}
def record_revenue(cid,slot,brand,source,clicks,conversions,amount):
 assert clicks>=0 and conversions>=0 and amount>=0,"revenue values must be non-negative"
 c=db();camp=c.execute("SELECT director_slot,brand FROM brand_campaigns WHERE id=?",(cid,)).fetchone()
 if not camp:c.close();raise KeyError(f"campaign {cid} not found")
 assert camp["director_slot"]==slot and camp["brand"]==brand,"revenue slot/brand must match campaign"
 now=datetime.datetime.now(datetime.timezone.utc).isoformat()
 c.execute("INSERT INTO revenue_ledger(campaign_id,director_slot,brand,source,clicks,conversions,amount_inr,created) VALUES(?,?,?,?,?,?,?,?)",
  (cid,slot,brand,source,clicks,conversions,amount,now));c.commit();c.close()
 return ledger()
def ledger():
 c=db();rows=[dict(r) for r in c.execute("SELECT director_slot,brand,source,SUM(clicks) clicks,SUM(conversions) conversions,SUM(amount_inr) amount_inr FROM revenue_ledger GROUP BY director_slot,brand,source")]
 camps=[dict(r) for r in c.execute("SELECT id,brand,product,director_slot,placement,state FROM brand_campaigns")];c.close()
 return {"campaigns":camps,"revenue_by_director_brand":rows}
if __name__=="__main__":
 if sys.argv[1]=="demo":
  p={"brand":"ExampleBrand","product":"Example Torch","link":"https://example.com/torch","price":"Rs 499",
     "offer":"10% off code MIDNIGHT","talking_points":["rechargeable","bright beam for night shoots"],
     "director_slot":1,"episode_id":"jarvis-s01e01","placement":"dedicated brand reel","paid":False}
  r=add_campaign(p);print(json.dumps(r,indent=1));print(json.dumps(approve(r["campaign_id"])))
  print(json.dumps(record_revenue(r["campaign_id"],1,"ExampleBrand","affiliate",0,0,0.0),indent=1))
 elif sys.argv[1]=="ledger":print(json.dumps(ledger(),indent=1))
