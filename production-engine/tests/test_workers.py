import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import workers

class TestWorkers(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(workers.validate(), [])
    def test_nine_roles_plus_hermes_ecc(self):
        self.assertEqual(len(workers.load()["jarvis_workers"]), 11)
    def test_manual_animation(self):
        w = {x["id"]: x for x in workers.load()["jarvis_workers"]}
        self.assertEqual(w["jarvis-animation"]["status"], "manual")
        self.assertEqual(w["jarvis-publish"]["status"], "blocked")
    def test_summary_counts(self):
        s = workers.summary()
        self.assertEqual(s["total"], 38)
        self.assertGreater(s["connected"], 0)

if __name__ == "__main__":
    unittest.main()
