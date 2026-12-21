import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from providers import (load_multi, stage_chain, select_stage_provider,
                       run_with_failover, QuotaLedger, director_style_prompt, STAGES)
class TestRouter(unittest.TestCase):
    def test_every_stage_4to5_hosted_3_oss(self):
        reg = load_multi()
        self.assertEqual(set(reg["stages"]), STAGES)
        for s, ps in reg["stages"].items():
            h = [p for p in ps if p["kind"] == "hosted_free"]
            o = [p for p in ps if p["kind"] == "open_source"]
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
    def test_revenue_territory_gates(self):
        c = {p["id"]: p for p in stage_chain("animation", revenue_usd=20_000_000, territory="EU")}
        self.assertFalse(c["ltx-2.3"]["eligible"]); self.assertFalse(c["hunyuanvideo-1.5"]["eligible"])
if __name__ == "__main__":
    unittest.main()
