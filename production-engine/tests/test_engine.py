import sys,os,unittest
sys.path.insert(0,os.path.join(os.path.dirname(__file__),".."))
import engine
class T(unittest.TestCase):
 def test_registry_50(self):
  r=engine.registry();self.assertEqual(len(r["directors"]),50)
  self.assertEqual(r["directors"][0]["internal_name"],"JARVIS");self.assertEqual(r["active"],1)
 def test_rotation_6_week(self):
  p=engine.rotation([1,2,3]);self.assertEqual(len(p),6)
  self.assertEqual([x["director_slot"] for x in p],[1,2,3,1,2,3])
 def test_rotation_fair_50(self):
  p=engine.rotation(list(range(1,51)),6,weeks=9);self.assertEqual(len(p),54)
  slots={x["director_slot"] for x in p};self.assertEqual(len(slots),50)
if __name__=="__main__":unittest.main()
