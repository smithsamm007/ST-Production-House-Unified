import json
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import connect_all


class TestConnectAll(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rep = connect_all.build_report()

    def test_counts_38(self):
        self.assertEqual(self.rep["total"], 38)
        self.assertEqual(self.rep["counts"],
                         {"connected": 10, "manual": 5, "configured": 9, "blocked": 14})

    def test_lists_partition(self):
        ids = ([e["id"] for e in self.rep["st_connected"]]
               + [e["id"] for e in self.rep["jarvis_connected"]]
               + [e["id"] for e in self.rep["manual"]]
               + [e["id"] for e in self.rep["remaining"]])
        self.assertEqual(len(ids), 38)
        self.assertEqual(len(set(ids)), 38)

    def test_jarvis_connected_roles(self):
        got = {e["id"] for e in self.rep["jarvis_connected"]}
        self.assertEqual(got, {"jarvis-script", "jarvis-panels", "jarvis-assembly",
                               "jarvis-qc", "jarvis-render"})

    def test_every_remaining_has_method_and_step(self):
        for e in self.rep["remaining"] + self.rep["manual"]:
            self.assertIn(e["method"], {"connector-oauth", "secure-card",
                                        "manual-browser", "local-config",
                                        "owner-approval", "impossible-zero-cost"}, e["id"])
            self.assertTrue(e["owner_step"], e["id"])
            self.assertIsInstance(e["minutes"], int, e["id"])

    def test_no_fake_connected(self):
        for e in self.rep["st_connected"] + self.rep["jarvis_connected"]:
            self.assertTrue(e["evidence"], e["id"])
            self.assertNotIn("not_connected", e["evidence"])
            self.assertNotIn("NOT linked", e["evidence"])

    def test_no_secrets_in_output(self):
        text = connect_all.render(self.rep, connect_all.health_checks())
        blob = text + json.dumps(self.rep)
        self.assertIsNone(re.search(r"(sk-|ghp_|AKIA|-----BEGIN|Bearer\s+\S{10,})", blob))

    def test_health_checks(self):
        checks = connect_all.health_checks()
        self.assertTrue(checks["ffmpeg"])
        self.assertTrue(checks["config:workers.json"])
        cfg_dir = os.path.join(os.path.dirname(__file__), "..", "config")
        for name in os.listdir(cfg_dir):
            if name.endswith(".json"):
                self.assertIs(checks[f"config:{name}"], True, name)
        self.assertIn("9/9", checks["hermes_heartbeat_loop"])

    def test_owner_order_publish_first(self):
        first = [e["id"] for e in self.rep["remaining"][:4]]
        self.assertEqual(first, ["facebook-page", "instagram-midnighthorror",
                                 "woopsocial", "youtube"])


if __name__ == "__main__":
    unittest.main()
