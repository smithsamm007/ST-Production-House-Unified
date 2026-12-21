"""Regression tests for 2026-12-21 audit fixes (isolated temp DBs)."""
import datetime, os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import chat, commerce, ecc, engine, hermes, providers

class T(unittest.TestCase):
    def setUp(self):
        self._saved = (engine.DB, chat.DB, commerce.DB, hermes.DB)
        self.db = os.path.join(tempfile.mkdtemp(), "q.db")
        engine.DB = chat.DB = commerce.DB = hermes.DB = self.db
    def tearDown(self):
        engine.DB, chat.DB, commerce.DB, hermes.DB = self._saved

    def test_enqueue_validation_and_no_overwrite(self):
        with self.assertRaises(ValueError): engine.enqueue("../evil", 1, "T", "s.json")
        with self.assertRaises(ValueError): engine.enqueue("ep1", 999, "T", "s.json")
        with self.assertRaises(ValueError): engine.enqueue("ep1", 2, "T", "s.json")  # reserved
        engine.enqueue("ep1", 1, "T", "s.json")
        with self.assertRaises(ValueError): engine.enqueue("ep1", 1, "T2", "s.json")

    def test_run_job_state_guard_and_failure_marks_failed(self):
        engine.enqueue("ep-bad", 1, "Bad", "/nonexistent/script.json")
        with self.assertRaises(Exception): engine.run_job("ep-bad")
        job = [j for j in engine.status()["jobs"] if j["episode_id"] == "ep-bad"][0]
        self.assertEqual(job["state"], "failed")
        c = engine.db(); c.execute("UPDATE jobs SET state='awaiting_approval' WHERE episode_id='ep-bad'"); c.commit(); c.close()
        with self.assertRaises(ValueError): engine.run_job("ep-bad")

    def test_chat_fresh_db_reserved_and_approve_transitions(self):
        r = chat.send(1, "owner", "New Episode: Caps Title")  # fresh DB: no jobs table yet
        self.assertIn("Caps Title", r["reply"])
        r = chat.send(2, "owner", "new episode: Reserved")
        self.assertIn("reserved", r["reply"])
        self.assertIsNone(chat.parse_command("/statusquo"))
        self.assertIn("nothing to approve", chat.send(1, "owner", "approve")["reply"])
        c = engine.db(); c.execute("UPDATE jobs SET state='awaiting_approval' WHERE director_slot=1"); c.commit(); c.close()
        self.assertIn("state=approved", chat.send(1, "owner", "approve")["reply"])
        with self.assertRaises(ValueError): chat.send(999, "owner", "status")

    def test_commerce_blocklist_and_ledger_guards(self):
        base = {"brand": "B", "product": "P", "link": "https://example.com/x",
                "talking_points": ["useful"], "director_slot": 1, "placement": "short"}
        for bad in ({**base, "offer": "guaranteed double your money"},
                    {**base, "talking_points": ["100 % cure"]},
                    {**base, "product": "Casino betting app"},
                    {**base, "link": "https://"},
                    {**base, "director_slot": 0},
                    {**base, "director_slot": 2}):
            with self.assertRaises(AssertionError, msg=str(bad)): commerce.validate(bad)
        with self.assertRaises(KeyError): commerce.approve(9999)
        with self.assertRaises(KeyError): commerce.record_revenue(9999, 1, "B", "affiliate", 0, 0, 0)
        r = commerce.add_campaign(base)
        with self.assertRaises(AssertionError):
            commerce.record_revenue(r["campaign_id"], 1, "B", "affiliate", -1, 0, 0)

    def test_provider_style_none_and_failover_skips_closed_rig(self):
        s = providers.director_style_prompt(engine.registry()["directors"][0], "Meera")
        self.assertIn("Indian Shinkai Horror", s); self.assertIn("teal", s)
        self.assertIsNotNone(providers.select_stage_provider("animation", territory=None, revenue_usd=None))
        tried = []
        def att(p):
            tried.append(p["id"])
            if p["id"] != "hunyuanvideo-1.5": raise RuntimeError("429")
            return "oss-ok"
        out = providers.run_with_failover("animation", att,
                health={"muse-media-video": {"status": "quota_exhausted"}})
        self.assertEqual(out["provider"], "hunyuanvideo-1.5")
        self.assertNotIn("local-2d-rig", tried)  # rig route closed 2026-12-21
        with self.assertRaises(ValueError): providers.QuotaLedger({"x": 1}).record("x", -1)

    def test_hermes_fairness_recovery_once_and_guards(self):
        w1 = [p["director_slot"] for p in hermes.schedule_next_7_days(datetime.date(2026, 12, 21), slots=[1, 2]) if p["director_slot"]]
        w2 = [p["director_slot"] for p in hermes.schedule_next_7_days(datetime.date(2026, 12, 28), slots=[1, 2]) if p["director_slot"]]
        self.assertEqual((w1, w2), ([1, 2, 1], [2, 1, 2]))  # 3 each over 2 weeks
        with self.assertRaises(ValueError): hermes.record_quota("uploads", -1)
        c = hermes.db(); c.execute("INSERT INTO jobs(episode_id,director_slot,title,state,retries) VALUES('ep-s',1,'S','running',0)"); c.commit(); c.close()
        hermes.heartbeat("w1", state="running", current_job="ep-s")
        future = hermes._now() + datetime.timedelta(seconds=3600)
        self.assertEqual(len(hermes.recover_stale_jobs(now=future)), 1)
        self.assertEqual(hermes.recover_stale_jobs(now=future), [])  # no re-fail
        c = hermes.db(); c.execute("UPDATE jobs SET state='awaiting_approval' WHERE episode_id='ep-s'"); c.commit(); c.close()
        with self.assertRaises(ValueError): hermes.fail_job("ep-s", "x")

    def test_ecc_qc_height(self):
        r = ecc.qc_gate(dict(width=1920, height=100, duration=120, target_duration=120,
                             audio_mean_db=-18, audio_max_db=-2, subtitles=True, motion_score=1))
        self.assertFalse(r["pass"]); self.assertIn("resolution", r["fails"])

if __name__ == "__main__":
    unittest.main()
