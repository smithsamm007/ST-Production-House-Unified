#!/usr/bin/env python3
"""Affiliate / brand promotion / ad revenue service (local prototype).
Owner inputs product -> promo segment in Director voice/style + mandatory disclosure
+ approval gate + revenue ledger per Director/brand. No misleading claims."""
import json,os,sqlite3,datetime,sys,re
ROOT=os.path.dirname(os.path.abspath(__file__));DB=os.environ.get("STPH_ENGINE_DB",os.path.join(ROOT,"jobs","queue.db"))
# Locked JARVIS package: 1 brand/affiliate Reel per episode (+2 Shorts/Reels)
BRAND_REELS_PER_EPISODE=1
SHORTS_REELS_PER_EPISODE=2
PLACEMENTS={"in-episode mention","dedicated brand reel","pinned comment/description","short"}
BANNED_CLAIMS=["guaranteed","100% cure","miracle","risk-free profit","double your money"]
def db():
 c=sqlite3.connect(DB);c.row_factory=sqlite3.Row
 c.execute("""CREATE TABLE IF NOT EXISTS brand_campaigns(id INTEGER PRIMARY KEY,brand TEXT,product TEXT,link TEXT,
  price TEXT,offer TEXT,talking_points TEXT,director_slot INT,episode_id TEXT,placement TEXT,
  disclosure TEXT,promo_script TEXT,state TEXT,created TEXT)""")
 c.execute("""CREATE TABLE IF NOT EXISTS revenue_ledger(id INTEGER PRIMARY KEY,campaign_id INT,director_slot INT,
  brand TEXT,source TEXT,clicks INT DEFAULT 0,conversions INT DEFAULT 0,amount_inr REAL DEFAULT 0,created TEXT)""")
 c.commit();return c
def validate(p):
 assert p["placement"] in PLACEMENTS,f"placement must be one of {PLACEMENTS}"
 assert re.match(r"https?://",p["link"]),"link must be http(s)"
 text=(p["product"]+" "+" ".join(p["talking_points"])).lower()
 bad=[b for b in BANNED_CLAIMS if b in text]
 assert not bad,f"misleading claims blocked: {bad}"
 return True
def disclosure(p):
 kind="Paid promotion" if p.get("paid") else "Affiliate link"
 return (f"{kind}: This segment promotes {p['product']} by {p['brand']}. "
  f"{'We may earn a commission if you buy through our link, at no extra cost to you. ' if not p.get('paid') else ''}"
  "Please check price/offer on the seller page before buying. #ad #sponsored")
def promo_script(p):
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
 c=db();c.execute("UPDATE brand_campaigns SET state='approved' WHERE id=?",(cid,));c.commit();c.close();return {"campaign_id":cid,"state":"approved"}
def record_revenue(cid,slot,brand,source,clicks,conversions,amount):
 c=db();now=datetime.datetime.now(datetime.timezone.utc).isoformat()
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
