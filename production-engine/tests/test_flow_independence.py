import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import flow_independence as fi

class TestFlowIndependence(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(fi.validate(), [])
    def test_rule_and_gates(self):
        cfg = fi.load()
        self.assertIn("proof/private", cfg["rule"])
        self.assertGreaterEqual(len(cfg["gated_routes"]), 5)
        self.assertTrue(all(r["gate"] for r in cfg["gated_routes"]))
    def test_bench_not_single_model(self):
        import json
        with open(fi.BENCH) as f:
            bench = json.load(f)
        self.assertGreaterEqual(len(bench["stages"]["animation"]), 10)

if __name__ == "__main__":
    unittest.main()
