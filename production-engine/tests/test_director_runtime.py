import unittest
import director_runtime as dr

class T(unittest.TestCase):
    def test_team_19_departments_9_workers(self):
        t = dr.team()
        self.assertEqual(len(t["departments"]), 19)
        self.assertEqual(len(t["workers"]), 9)
        self.assertTrue(all(d["duty"] for d in t["departments"]))
        self.assertEqual(t["director"]["public_brand"], "Midnight Horror Studios")

    def test_readiness_honest(self):
        r = dr.readiness()
        self.assertEqual(r["passed"], r["total"], r["checks"])
        self.assertEqual(r["state"], "ready_to_produce_not_complete")
        self.assertIn("oauth", r["owner_gates"])

    def test_status_hermes_ecc(self):
        s = dr.status_report("2026-12-22")
        self.assertEqual(s["hermes_wait_hours"], 4)
        self.assertEqual(s["platform_destinations"], 300)
        self.assertFalse(s["published"])
        self.assertEqual(s["revenue_inr"], 0)
        self.assertIn("owner_approval", s["episode_stages"])

    def test_daily_plan_to_27(self):
        p = dr.daily_plan("2026-12-22")
        self.assertEqual(p[0]["status"], "today")
        self.assertEqual(p[-1]["date"], "2026-12-27")
        self.assertIn("probe", p[-1]["focus"].lower())

if __name__ == "__main__":
    unittest.main()
