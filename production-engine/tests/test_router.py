import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from providers import (load_multi, stage_chain, select_stage_provider,
                       run_with_failover, QuotaLedger, director_style_prompt, STAGES,
                       candidate_status, dependency_report)
class TestRouter(unittest.TestCase):
    def test_every_stage_4to5_hosted_3_oss(self):
        reg = load_multi()
        self.assertEqual(set(reg["stages"]), STAGES)
        for s, ps in reg["stages"].items():
            h = [p for p in ps if p["kind"] == "hosted_free"]
            o = [p for p in ps if p["kind"] == "open_source"]
            if s == "packaging":
                # Packaging is local-only (FFmpeg core + HyperFrames test
                # candidate); no hosted free-tier pattern applies.
                self.assertGreaterEqual(len(o), 2, s)
            else:
                self.assertTrue(4 <= len(h) <= 5, s)
                self.assertGreaterEqual(len(o), 3, s)
            for p in ps:
                for f in ("licence", "quota", "commercial_ok", "quality"):
                    self.assertIn(f, p, f"{s}/{p['id']}")
    def test_licence_gate_monetized(self):
        chain = {p["id"]: p for p in stage_chain("animation", monetized=True)}
        self.assertFalse(chain["kling-free"]["eligible"])
        self.assertEqual(chain["kling-free"]["reason"], "licence_noncommercial_free_tier")
        self.assertTrue({p["id"]: p for p in stage_chain("animation", monetized=False)}["kling-free"]["eligible"])
        bgm = {p["id"]: p for p in stage_chain("bgm")}
        self.assertFalse(bgm["suno-free"]["eligible"]); self.assertFalse(bgm["udio-free"]["eligible"])
        voice = {p["id"]: p for p in stage_chain("voice", hindi=True)}
        self.assertFalse(voice["elevenlabs-free"]["eligible"])
    def test_quota_failover(self):
        h = {"gemini-api": {"quota_remaining": 0}, "groq-llm": {"status": "failed"}}
        self.assertNotIn(select_stage_provider("script", health=h)["id"], ("gemini-api", "groq-llm"))
    def test_cpu_only_still_completes(self):
        # 0 VRAM + hosted exhausted: OSS CPU path per stage EXCEPT animation
        # (rig route owner-rejected/closed 2026-12-21; honest None -> DLQ/wait)
        reg = load_multi()
        for s in STAGES:
            h = {p["id"]: {"status": "quota_exhausted"} for p in reg["stages"][s] if p["kind"] == "hosted_free"}
            sel = select_stage_provider(s, health=h, vram_gb=0)
            if s == "animation":
                self.assertTrue(sel is None or sel["id"] != "local-2d-rig", s)
            else:
                self.assertIsNotNone(sel, s)
    def test_run_with_failover_and_dlq(self):
        ledger = QuotaLedger({"gemini-api": 1})
        calls = []
        def attempt(p):
            calls.append(p["id"])
            if len(calls) < 3: raise RuntimeError("429 quota")
            return "ok"
        out = run_with_failover("script", attempt, ledger=ledger)
        self.assertEqual(out["result"], "ok"); self.assertEqual(len(out["attempts"]), 2)
        with self.assertRaises(RuntimeError):
            run_with_failover("script", lambda p: (_ for _ in ()).throw(RuntimeError("down")), ledger=ledger)
        self.assertEqual(len(ledger.dlq), 1)
    def test_quota_alert_and_style(self):
        ledger = QuotaLedger({"x": 10}); ledger.record("x", 8)
        self.assertEqual(ledger.alert_80(), ["x"])
        s = director_style_prompt({"public_brand": "Midnight Horror Studios", "art_style": "anime horror"}, "Meera close-up")
        self.assertIn("anime horror", s); self.assertIn("Meera", s)
    def test_2026_12_22_test_candidates_gated(self):
        reg = load_multi()
        by_stage = {s: {p["id"]: p for p in ps} for s, ps in reg["stages"].items()}
        # Presence + stage + licence/status
        hf = by_stage["packaging"]["hyperframes"]
        self.assertEqual(hf["status"], "test_candidate"); self.assertEqual(hf["licence"], "Apache-2.0")
        self.assertIn("NOT character animation", hf["notes"])
        wx = by_stage["subtitles"]["whisperx"]
        self.assertEqual(wx["status"], "test_candidate"); self.assertFalse(wx["commercial_ok"])
        self.assertIn("whisperx", by_stage["qc_upscale"])
        cb = by_stage["voice"]["chatterbox"]
        self.assertEqual(cb["status"], "test_candidate"); self.assertTrue(cb["hindi"])
        self.assertIn("MIT", cb["licence"])
        for p in (hf, wx, cb):
            self.assertTrue(p["proof_gates"], p["id"])
        # Default routing: never selected, even monetized/Hindi/CPU-only
        for stage, pid in (("packaging", "hyperframes"), ("subtitles", "whisperx"),
                           ("qc_upscale", "whisperx"), ("voice", "chatterbox")):
            chain = {p["id"]: p for p in stage_chain(stage, hindi=True, vram_gb=0)}
            self.assertFalse(chain[pid]["eligible"], f"{stage}/{pid}")
            self.assertEqual(chain[pid]["reason"], "test_candidate_proof_gates_pending")
            sel = select_stage_provider(stage, hindi=True, vram_gb=0)
            self.assertTrue(sel is None or sel["id"] != pid, stage)
        # Explicit test opt-in: HyperFrames/Chatterbox eligible for tests;
        # WhisperX still licence-blocked for monetized use.
        self.assertTrue({p["id"]: p for p in stage_chain(
            "packaging", allow_test_candidates=True)}["hyperframes"]["eligible"])
        self.assertTrue({p["id"]: p for p in stage_chain(
            "voice", hindi=True, allow_test_candidates=True)}["chatterbox"]["eligible"])
        wx_m = {p["id"]: p for p in stage_chain(
            "subtitles", hindi=True, allow_test_candidates=True)}["whisperx"]
        self.assertFalse(wx_m["eligible"])
        self.assertEqual(wx_m["reason"], "licence_noncommercial_free_tier")
        # Fish/AudioCraft never in monetized routing
        all_ids = {p["id"] for ps in reg["stages"].values() for p in ps}
        self.assertFalse(any("fish" in i or "audiocraft" in i or "musicgen" in i
                             for i in all_ids))
        # Availability check is download-free and reports proof gates
        status = candidate_status()
        self.assertEqual(set(status), {"hyperframes", "whisperx", "chatterbox"})
        for v in status.values():
            self.assertIn("installed_or_on_path", v); self.assertTrue(v["proof_gates"])
    def test_hyperframes_template_packaging_only(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        path = os.path.join(root, "templates", "hyperframes",
                            "nightfall-ward7-endcard.html")
        with open(path, encoding="utf-8") as f:
            html = f.read()
        self.assertIn("1080px", html); self.assertIn("1920px", html)
        self.assertIn("Ghanti baje", html)
        self.assertNotIn("http://", html); self.assertNotIn("https://", html)
    def test_no_single_model_dependency(self):
        reg = load_multi()
        self.assertIn("dependency_policy", reg)
        self.assertTrue(reg["dependency_policy"]["zero_cost_only"])
        report = dependency_report()
        self.assertEqual(set(report), STAGES)
        for stage, r in report.items():
            self.assertGreaterEqual(r["candidates"], 3, stage)
            self.assertGreaterEqual(r["open_source"], 1, stage)
            # Kill-switch: fallback selected OR honest blocked+gap, never silent
            if r["selected"]:
                self.assertTrue(r["kill_switch_fallback"] or r["blocked"], stage)
                self.assertNotEqual(r["kill_switch_fallback"], r["selected"], stage)
            if r["blocked"]:
                self.assertIn("kill_switch_blocked_no_fallback", r["gaps"], stage)
            self.assertEqual(r["concentration_cap_hero_percent"], 50, stage)
        # Test candidates are bench, never sole/live dependency
        self.assertIn("hyperframes", report["packaging"]["test_candidates"])
        self.assertIn("whisperx", report["subtitles"]["test_candidates"])
        self.assertIn("chatterbox", report["voice"]["test_candidates"])
        for stage in ("packaging", "subtitles", "voice"):
            self.assertNotIn(report[stage]["selected"],
                             ("hyperframes", "whisperx", "chatterbox"), stage)
        # Packaging honestly flagged: only FFmpeg is licence-safe live bench
        self.assertIn("fewer_than_3_licence_safe_live_candidates",
                      report["packaging"]["gaps"])
        self.assertFalse(report["packaging"]["resilient_by_design"])
    def test_revenue_territory_gates(self):
        c = {p["id"]: p for p in stage_chain("animation", revenue_usd=20_000_000, territory="EU")}
        self.assertFalse(c["ltx-2.3"]["eligible"]); self.assertFalse(c["hunyuanvideo-1.5"]["eligible"])
if __name__ == "__main__":
    unittest.main()
