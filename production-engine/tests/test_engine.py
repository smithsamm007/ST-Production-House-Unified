import sys,os,unittest
sys.path.insert(0,os.path.join(os.path.dirname(__file__),".."))
import engine
class T(unittest.TestCase):
 def test_registry_50(self):
  r=engine.registry();self.assertEqual(len(r["directors"]),50)
  self.assertEqual(r["directors"][0]["internal_name"],"JARVIS");self.assertEqual(r["active"],1)
 def test_rotation_3_week_locked(self):
  p=engine.rotation([1,2,3]);self.assertEqual(len(p),3)
  self.assertEqual([x["director_slot"] for x in p],[1,2,3])
 def test_rotation_fair_50(self):
  p=engine.rotation(list(range(1,51)),6,weeks=9);self.assertEqual(len(p),54)
  slots={x["director_slot"] for x in p};self.assertEqual(len(slots),50)
 def test_jarvis_locked_format(self):
  j=engine.registry()["directors"][0];f=j["locked_format"]
  self.assertEqual(f["episodes_per_week"],3)
  self.assertEqual(f["publish_weekdays"],["Monday","Wednesday","Friday"])
  self.assertEqual((f["episode_minutes_min"],f["episode_minutes_max"],f["episode_minutes_target_avg"]),(15,30,20))
  self.assertEqual(j["episode_minutes"],[15,20,30])
  self.assertEqual((f["shorts_reels_per_episode"],f["brand_reels_per_episode"]),(2,1))
  self.assertTrue(f["owner_approval_before_publish"])
  self.assertTrue(all(d["status"]=="reserved" for d in engine.registry()["directors"][1:]))
 def test_director_activation_plan(self):
  r=engine.registry();plan=r["activation_plan"]
  self.assertEqual(plan["order"],["AI NEWS","COSMOS","NEWTON","TECH MASTER","LAKME","SHERLOCK","CHRONOS","AADI","BUTTERFLY"])
  self.assertEqual((plan["gap_weeks_min"],plan["gap_weeks_max"]),(1,3))
  by_name={d["internal_name"]:d for d in r["directors"]}
  self.assertEqual(by_name["AI NEWS"]["activation_rank"],1)
  self.assertEqual(by_name["AADI"]["activation_rank"],8)
  self.assertEqual(by_name["BUTTERFLY"]["activation_rank"],9)
  ranks=[d["activation_rank"] for d in r["directors"][1:]]
  self.assertEqual(sorted(ranks),list(range(1,50)))
 def test_replica_team_all_50_slots(self):
  dirs=engine.registry()["directors"]
  self.assertEqual(len(dirs),50)
  self.assertEqual([d["slot"] for d in dirs],list(range(1,51)))
  for d in dirs:
   self.assertEqual(d["departments"],engine.REPLICA_DEPARTMENTS)
   self.assertEqual(len(d["departments"]),19)
   self.assertEqual(d["worker_roles"],engine.WORKER_ROLES)
   self.assertEqual(len(d["destinations"]),6)
   self.assertTrue(d["owner_approval_required"])
  self.assertEqual(len({d["internal_name"] for d in dirs}),50)
  self.assertEqual(len({d["visual_style"]["art_style"] for d in dirs}),50)

 def test_each_director_own_style_niche_format(self):
  ds=engine.registry()["directors"]
  for k in ["niche_language","voice_cast","bgm_sfx_signature","schedule_slot"]:
   self.assertEqual(len({d[k] for d in ds}),50,k)
  for k in ["art_style","palette","camera_grammar","character_design_rules"]:
   self.assertEqual(len({d["visual_style"][k] for d in ds}),50,k)
  for d in ds:
   f=d["format"]
   self.assertEqual(f["episodes_per_week"],len(f["publish_weekdays"]))
   self.assertLessEqual(f["episode_minutes_min"],f["episode_minutes_target_avg"])
   self.assertLessEqual(f["episode_minutes_target_avg"],f["episode_minutes_max"])
   self.assertEqual(d["episode_minutes"],[f["episode_minutes_min"],f["episode_minutes_target_avg"],f["episode_minutes_max"]])
   self.assertGreaterEqual(f["shorts_reels_per_episode"],2)
   self.assertEqual(f["brand_reels_per_episode"],1)
   self.assertEqual(f["cost_policy"],"zero-cost");self.assertTrue(d["owner_approval_required"])
  by={d["internal_name"]:d["format"] for d in ds}
  self.assertEqual((by["JARVIS"]["episodes_per_week"],by["JARVIS"]["episode_minutes_min"],by["JARVIS"]["episode_minutes_max"]),(3,15,30))
  self.assertIn("locked",by["JARVIS"]["status"])
  self.assertEqual(by["AI NEWS"]["episodes_per_week"],5)  # news: shorter, weekday-daily
  self.assertLess(by["AI NEWS"]["episode_minutes_max"],by["LAKME"]["episode_minutes_max"])
if __name__=="__main__":unittest.main()
