import sys,os,unittest
sys.path.insert(0,os.path.join(os.path.dirname(__file__),".."))
import chat,commerce,engine,tempfile
_tmp=tempfile.mkdtemp();_db=os.path.join(_tmp,"queue.db")
chat.DB=commerce.DB=engine.DB=_db  # isolate tests from production queue.db
class T(unittest.TestCase):
 def test_threads_isolated(self):
  self.assertEqual(chat.ensure_threads(),50)
  chat.send(1,"owner","style change: darker fog")
  self.assertIn("style_change_request",chat.thread(1)["isolated_memory"])
  self.assertNotIn("style_change_request",chat.thread(2)["isolated_memory"])
 def test_command_routing(self):
  r=chat.send(1,"owner","status");self.assertEqual(r["command"],"status");self.assertTrue(r["reply"])
 def test_distinct_styles(self):
  d=engine.registry()["directors"];self.assertEqual(len({x["visual_style"]["art_style"] for x in d}),50)
  self.assertTrue(all(x["public_brand"] and x["voice_cast"] and x["bgm_sfx_signature"] for x in d))
 def test_commerce_disclosure_and_banned(self):
  p={"brand":"B","product":"P","link":"https://example.com","talking_points":["useful"],"director_slot":1,"placement":"short"}
  r=commerce.add_campaign(p);self.assertIn("#ad",r["disclosure"]);self.assertEqual(r["state"],"awaiting_owner_approval")
  with self.assertRaises(AssertionError):
   commerce.validate({**p,"talking_points":["guaranteed results"]})
if __name__=="__main__":unittest.main()
