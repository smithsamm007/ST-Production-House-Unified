import sys, os, unittest, tempfile, datetime, sqlite3
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import hermes

class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        hermes.DB = os.path.join(self.tmp, "queue.db")

    def test_fleet_50(self):
        fleet = hermes.load_fleet()
        self.assertEqual(len(fleet), 50)
        self.assertEqual(fleet[0]["internal_name"], "JARVIS")
        self.assertEqual(hermes.active_slots(fleet), [1])

    def test_schedule_3_per_week_mon_wed_fri(self):
        plan = hermes.schedule_next_7_days(datetime.date(2026, 12, 21), slots=[1, 2, 3])
        eps = [p for p in plan if p["kind"] == "episode"]
        self.assertEqual(len(eps), 3)
        self.assertEqual([p["director_slot"] for p in eps], [1, 2, 3])
        self.assertEqual([p["weekday"] for p in eps], ["Monday", "Wednesday", "Friday"])
        self.assertEqual(plan[-1]["weekday"], "Sunday")
        self.assertIsNone(plan[-1]["director_slot"])

    def test_heartbeat_health_stale(self):
        hermes.heartbeat("w1", state="running", current_job="ep-x")
        self.assertTrue(hermes.health_check()["workers"][0]["healthy"])
        future = hermes._now() + datetime.timedelta(seconds=3600)
        h = hermes.health_check(now=future)
        self.assertEqual(h["unhealthy"], ["w1"])

    def test_fail_job_retry_then_dlq(self):
        c = hermes.db()
        c.execute("INSERT INTO jobs(episode_id,director_slot,title,state,retries)"
                  " VALUES('ep-fail',1,'Fail','running',0)")
        c.commit(); c.close()
        for i in range(3):
            self.assertEqual(hermes.fail_job("ep-fail", "render crash")["action"], "requeued")
        r = hermes.fail_job("ep-fail", "render crash")
        self.assertEqual(r["action"], "dead_letter")
        self.assertEqual(r["escalate"], "chief_of_staff")
        self.assertEqual(len(hermes.queue_summary()["dlq"]), 1)

    def test_quota_ledger_alert(self):
        hermes.record_quota("render_minutes", 100, "smoke")
        q = hermes.quota_status()["render_minutes"]
        self.assertEqual(q["used"], 100); self.assertFalse(q["alert"])
        hermes.record_quota("render_minutes", 1400, "burst")
        self.assertTrue(hermes.quota_status()["render_minutes"]["alert"])

    def test_init_and_report(self):
        # seed a QC-passed job so escalation gate appears
        c = hermes.db()
        c.execute("INSERT INTO jobs(episode_id,director_slot,title,state,retries)"
                  " VALUES('jarvis-s01e01',1,'Nightfall Ward 7','awaiting_approval',0)")
        c.commit(); c.close()
        init = hermes.init_hermes()
        self.assertEqual(init["fleet"], 50)
        self.assertEqual(len([p for p in init["schedule"] if p["director_slot"]]), 3)
        report = hermes.daily_report()
        for needle in ["HERMES Daily Ops Report", "Directors registered: 50",
                       "awaiting owner approval", "Quota ledger", "Revenue",
                       "Escalations", "Sunday", "Locked JARVIS format", "3 episodes/week"]:
            self.assertIn(needle, report)

if __name__ == "__main__":
    unittest.main()
