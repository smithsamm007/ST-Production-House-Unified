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

class HermesRolesPublishing(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        hermes.DB = os.path.join(self.tmp, "queue.db")

    def test_roles_and_platform_matrix_50x6(self):
        self.assertEqual(set(hermes.HERMES_ROLES),
                         {"researcher", "manager", "publishing_platform_manager"})
        matrix = hermes.platform_matrix()
        self.assertEqual(len(matrix), 300)
        self.assertEqual(len({r["director_slot"] for r in matrix}), 50)
        self.assertTrue(all(r["managed_by"] == "HERMES" for r in matrix))
        self.assertTrue(all(not r["oauth_connected"] for r in matrix))
        jarvis = {r["platform"]: r["account_state"] for r in matrix
                  if r["director_slot"] == 1}
        self.assertEqual(jarvis["youtube"], "account_exists_oauth_pending")
        self.assertEqual(jarvis["snapchat"], "not_created")
        reserved = [r for r in matrix if r["director_slot"] == 2]
        self.assertTrue(all(r["account_state"] == "not_created_reserved"
                            for r in reserved))

    def test_assignment_every_director(self):
        for d in hermes.load_fleet():
            a = d["hermes"]
            self.assertEqual(a["managed_by"], "HERMES")
            self.assertEqual(len(a["platforms"]), 6)
            self.assertIn("publish", a["owner_gates"])

    def test_caption_templates_and_disclosure(self):
        fleet = hermes.load_fleet()
        cap = hermes.caption_for(fleet[0], "Nightfall Ward 7", "instagram")
        self.assertIn("Midnight Horror Studios", cap)
        brand = hermes.caption_for(fleet[0], "Ep1", "youtube",
                                   brand_campaign="TorchCo")
        self.assertIn("#ad #sponsored", brand)

    def test_publish_package_draft_only(self):
        pkg = hermes.build_publish_package(1, "jarvis-s01e01",
                                           "Nightfall Ward 7",
                                           brand_campaign="TorchCo")
        self.assertEqual(pkg["state"], "draft_awaiting_owner_approval")
        self.assertEqual(len(pkg["platforms"]), 6)
        for p in pkg["platforms"].values():
            self.assertEqual(p["state"], "draft_awaiting_owner_approval")
            self.assertFalse(p["oauth_connected"])
            self.assertIn("#ad", p["caption"])
        with self.assertRaises(ValueError):
            hermes.build_publish_package(2, "x", "Reserved")

    def test_research_queue_and_brief(self):
        brief = hermes.research_brief(1, "Ward 7 ghost")
        self.assertEqual(len(brief["tasks"]), len(hermes.RESEARCH_KINDS))
        self.assertEqual(len(hermes.research_queue(1)), 5)
        with self.assertRaises(ValueError):
            hermes.add_research_task(1, "bogus", "x")

    def test_moderation_and_reply_drafts(self):
        spam = hermes.draft_comment_reply(1, "youtube",
                                          "earn money http://spam.example")
        self.assertEqual(spam["category"], "spam")
        self.assertIsNone(spam["draft_reply"])
        q = hermes.draft_comment_reply(1, "instagram", "next episode kab?")
        self.assertEqual(q["state"], "draft_awaiting_owner_approval")
        self.assertIn("Midnight Horror Studios", q["draft_reply"])
        legal = hermes.moderate_comment("this is copyright, dmca")
        self.assertEqual(legal["action"], "escalate_owner_legal_ip")

    def test_analytics_no_fabricated_numbers(self):
        snap = hermes.analytics_snapshot(1)
        for p in snap["platforms"].values():
            self.assertIsNone(p["views"]); self.assertIsNone(p["revenue_inr"])

    def test_4h_rule_auto_decides_scope_only(self):
        t0 = datetime.datetime(2026, 12, 21, 10, 0,
                               tzinfo=datetime.timezone.utc)
        a = hermes.request_approval("captions", "ep1 caption", now=t0)
        b = hermes.request_approval("spending", "buy credits", now=t0)
        self.assertTrue(a["auto_decidable"]); self.assertTrue(b["hard_gate"])
        early = hermes.process_expired_approvals(
            now=t0 + datetime.timedelta(hours=3, minutes=59))
        self.assertTrue(all(r["action"] == "still_waiting_owner"
                            for r in early))
        late = hermes.process_expired_approvals(
            now=t0 + datetime.timedelta(hours=4, minutes=1))
        by_id = {r["id"]: r for r in late}
        self.assertEqual(by_id[a["id"]]["action"], "auto_decided_hermes")
        self.assertTrue(by_id[a["id"]]["owner_notified"])
        self.assertTrue(by_id[a["id"]]["reversible"])
        self.assertIn("4h", by_id[a["id"]]["reason"])
        self.assertEqual(by_id[b["id"]]["action"],
                         "hard_gate_waits_owner_regardless")
        # hard gates never auto-decide, even manually via hermes
        with self.assertRaises(ValueError):
            hermes.decide_approval(b["id"], "approved", decided_by="hermes")
        # owner can still decide hard gate anytime
        done = hermes.decide_approval(b["id"], "rejected_zero_spending",
                                      decided_by="owner")
        self.assertEqual(done["state"], "decided_owner")
        for kind in hermes.NEVER_AUTO_DECIDE:
            self.assertNotIn(kind, hermes.AUTO_DECIDABLE)
