import json, os, unittest
CFG = os.path.join(os.path.dirname(__file__), "..", "config", "quality_targets.json")
class TestQualityTargets(unittest.TestCase):
    def setUp(self):
        with open(CFG) as fh: self.q = json.load(fh)
    def test_owner_baseline_and_gaps(self):
        self.assertEqual(self.q["owner_baseline_percent"], 60)
        self.assertEqual(self.q["target_percent"], 90)
        self.assertEqual(len(self.q["gaps"]), 6)
    def test_flow_math_and_licence(self):
        f = self.q["flow"]
        self.assertEqual(f["credits_per_day"] // f["credits_per_clip"], f["clips_per_day"])
        self.assertEqual(f["clips_per_day"] * f["clip_seconds"], f["hero_seconds_per_day"])
        self.assertFalse(f["commercial_ok"]); self.assertTrue(f["watermark"])
    def test_episode_mix_and_qc(self):
        self.assertEqual(sum(self.q["episode_mix_percent"].values()), 100)
        self.assertIn("lip_sync", self.q["qc_gate"]["reject_on_zero"])
        self.assertIn("never_remove_watermark", self.q["rules"])
    def test_motion_director_rules(self):
        md = self.q["motion_director"]
        self.assertEqual(set(md["rules"]), {"movement", "light", "camera", "sound"})
        self.assertIn("follow-through", md["rules"]["movement"])
        self.assertIn("one motivated key source", md["rules"]["light"])
        self.assertIn("slow push-in", md["rules"]["camera"])
        self.assertIn("silence before scare", md["rules"]["sound"])
        self.assertGreaterEqual(len(md["prompt_checklist"]), 8)
        for reject in ("linear_mechanical_movement", "flat_lighting",
                       "unmotivated_camera_move", "character_design_drift"):
            self.assertIn(reject, md["qc_reject"])
if __name__ == "__main__":
    unittest.main()
