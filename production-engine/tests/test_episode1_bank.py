import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import episode1_bank as bank

class TestEpisode1Bank(unittest.TestCase):
    def test_old_assumed_math_kept_for_comparison(self):
        self.assertEqual(bank.hero_clips(20, 25), 75)
        self.assertEqual(bank.hero_clips(20, 25, retry_percent=20), 90)
        self.assertEqual(bank.flow_days(75), 19)
        self.assertEqual(bank.flow_days(90), 23)

    def test_measured_shot_economy(self):
        gen = bank.shot_economy()
        self.assertEqual(gen, {"hero_speaking": 40, "reaction": 36, "insert": 25,
                               "broll_env": 23, "narration_over_env": 63,
                               "total": 187, "non_hero_bench": 147})
        s = bank.summary()
        self.assertEqual(s["target_hero_clips"], 40)
        self.assertEqual(s["target_with_retries"], 48)
        self.assertEqual(s["flow_only_days"], 10)
        self.assertEqual(s["flow_only_days_with_retries"], 12)

    def test_config_valid_and_banked(self):
        self.assertEqual(bank.validate(), [])
        s = bank.summary()
        self.assertEqual(s["banked"], 4)
        self.assertEqual(s["banked_hero"], 3)
        self.assertEqual(s["planned_next"], 10)
        self.assertEqual(s["planned_hero"], 8)
        self.assertEqual(s["remaining_hero_after_planned"], 29)
        self.assertEqual(s["weekly_need_3eps"], 120)
        self.assertEqual(s["flow_weekly_max"], 28)

if __name__ == "__main__":
    unittest.main()
