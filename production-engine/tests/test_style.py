import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import style_config as S
import engine, providers

class TestIndianShinkaiHorror(unittest.TestCase):
    def test_palette_exact(self):
        self.assertEqual(S.PALETTE["midnight_blue"], "#0A0A1F")
        self.assertEqual(S.PALETTE["diya_orange"], "#FF6B00")
        self.assertEqual(S.PALETTE["blood_red"], "#8B0000")
        self.assertIn("fog_grey", S.PALETTE); self.assertIn("moonlight_silver", S.PALETTE)
    def test_regions(self):
        self.assertEqual(set(S.LOCATIONS), {"Mumbai","Delhi","Kolkata","Varanasi","Village","Hill"})
        for spots in S.LOCATIONS.values(): self.assertGreaterEqual(len(spots), 3)
    def test_grading_bgm_thumbnail(self):
        self.assertEqual(S.GRADING["vignette_percent"], 20)
        self.assertIn("teal + orange", S.GRADING["look"])
        for w in ("bansuri","tabla","temple bell","rain"): self.assertIn(w, S.BGM_PROMPT)
        self.assertIn("NO repetitive beat", S.BGM_PROMPT)
        self.assertIn("glowing eyes in fog", S.THUMBNAIL_FORMULA)
    def test_sample_prompts_indian_no_japanese(self):
        self.assertEqual(set(S.SAMPLE_PROMPTS), {"Mumbai chawl","Varanasi ghat","Village kothi"})
        for fn in S.SAMPLE_PROMPTS.values():
            p = fn().lower()
            self.assertIn("india", p); self.assertIn("#0a0a1f", p); self.assertIn("fog", p)
            self.assertIn("indian locations preferred", p)
        self.assertEqual(S.FORBIDDEN_LOCATION_WORDS, [])
        # script-driven international location permitted, same grammar
        intl = S.image_prompt("ghost on a foggy pier", "old lighthouse pier", country="Scotland")
        self.assertIn("Scotland", intl); self.assertIn("#0A0A1F", intl); self.assertIn("fog", intl.lower())
        self.assertIn("primary", S.LOCATION_POLICY)
    def test_jarvis_registry_uses_style(self):
        j = engine.registry()["directors"][0]
        self.assertIn("Indian Shinkai Horror", j["visual_style"]["art_style"])
        self.assertIn("#0A0A1F", j["visual_style"]["palette"])
        self.assertEqual(j["visual_style"].get("style_id"), "indian-shinkai-horror")
        self.assertIn("bansuri", j["bgm_sfx_signature"])
    def test_provider_prompt_injects_style(self):
        j = engine.registry()["directors"][0]
        p = providers.director_style_prompt(j, "Meera opens Ward 7 door")
        self.assertIn("Indian Shinkai Horror", p); self.assertIn("Meera opens", p)
    def test_video_prompt_motion(self):
        p = S.video_prompt("ghost in corridor", "Delhi")
        self.assertIn("lip-sync", p); self.assertIn("Delhi, India", p)

if __name__ == "__main__":
    unittest.main()
