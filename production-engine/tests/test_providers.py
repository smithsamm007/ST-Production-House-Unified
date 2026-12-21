import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from providers import fallback_chain, load_registry, select_provider


class TestProviders(unittest.TestCase):
    def test_registry_complete(self):
        reg = load_registry()
        ids = [p["id"] for p in reg["providers"]]
        self.assertEqual(ids, ["muse-media", "wan2.2-ti2v-5b", "ltx-2.3", "hunyuanvideo-1.5",
                               "cogvideox1.5-5b-i2v", "kandinsky-6-video",
                               "svd-wan2.1-1.3b", "local-2d-rig"])
        for p in reg["providers"]:
            for field in ("licence", "vram_gb_min", "resolution", "fps", "duration_s",
                          "audio", "lip_sync", "install_route", "free_execution"):
                self.assertIn(field, p, f"{p['id']} missing {field}")

    def test_primary_when_healthy(self):
        self.assertEqual(select_provider("environment")["id"], "muse-media")

    def test_quota_fallback_environment(self):
        h = {"muse-media": {"status": "quota_exhausted"}}
        self.assertEqual(select_provider("environment", health=h)["id"], "wan2.2-ti2v-5b")

    def test_speaking_closeup_needs_lipsync(self):
        h = {"muse-media": {"status": "quota_exhausted"}}
        # Wan/Hunyuan/CogVideoX have no audio/lip-sync -> LTX selected
        self.assertEqual(select_provider("speaking_closeup", health=h)["id"], "ltx-2.3")

    def test_rig_route_closed_owner_rejected(self):
        # Owner rejected rig clip 2026-12-21; rig disabled, never selected.
        chain = {p["id"]: p for p in fallback_chain("speaking_closeup")}
        self.assertFalse(chain["local-2d-rig"]["eligible"])
        h = {pid: {"status": "failed"} for pid in
             ("muse-media", "wan2.2-ti2v-5b", "ltx-2.3", "hunyuanvideo-1.5",
              "cogvideox1.5-5b-i2v", "svd-wan2.1-1.3b")}
        self.assertIsNone(select_provider("speaking_closeup", health=h))
        self.assertIsNone(select_provider("environment", health=h))

    def test_vram_filter(self):
        h = {"muse-media": {"quota_remaining": 0}}
        # 8GB: Wan(8) ok for environment; LTX(16) skipped, rig closed -> None
        self.assertEqual(select_provider("environment", health=h, vram_gb=8)["id"], "wan2.2-ti2v-5b")
        self.assertIsNone(select_provider("speaking_closeup", health=h, vram_gb=8))
        # 0GB (Oracle Always Free): no GPU, rig closed -> honest None
        self.assertIsNone(select_provider("environment", health=h, vram_gb=0))

    def test_territory_and_revenue_licence(self):
        chain = {p["id"]: p for p in fallback_chain("environment", territory="EU")}
        self.assertFalse(chain["hunyuanvideo-1.5"]["eligible"])
        chain_in = {p["id"]: p for p in fallback_chain("environment", territory="IN")}
        self.assertTrue(chain_in["hunyuanvideo-1.5"]["eligible"])
        h = {"muse-media": {"status": "quota_exhausted"}}
        sel = select_provider("speaking_closeup", health=h, revenue_usd=20_000_000)
        self.assertTrue(sel is None or sel["id"] != "ltx-2.3")  # rig closed -> may be None

    def test_kandinsky_experimental_gated(self):
        chain = {p["id"]: p for p in fallback_chain("speaking_closeup")}
        self.assertFalse(chain["kandinsky-6-video"]["eligible"])
        chain_x = {p["id"]: p for p in fallback_chain("speaking_closeup", allow_experimental=True)}
        self.assertTrue(chain_x["kandinsky-6-video"]["eligible"])


if __name__ == "__main__":
    unittest.main()
