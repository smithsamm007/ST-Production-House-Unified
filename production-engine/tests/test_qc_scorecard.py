import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import qc_scorecard as qc

SRT = """1
00:00:01,000 --> 00:00:04,000
Ghanti baje to jawab mat dena.

2
00:00:05,000 --> 00:00:08,000
Ward number saat bees saal se band hai.
"""
SCRIPT = """Meera: braid, red hair tie, nurse uniform, stethoscope. (close-up, lip-sync)
RAMESH: khaki uniform, moustache, torch, keys. (close-up)
GHOST: red saree, hair covering face, bare feet.
NARRATOR: Sparse BGM, no doom-doom, no bright daylight.
MEERA: Sir ghanti baji teen baar. (ECU lip-sync)
"""

class TestQC(unittest.TestCase):
    def test_parse_srt(self):
        cues = qc.parse_subtitles(SRT)
        self.assertEqual(len(cues), 2); self.assertEqual(cues[0][0], 1.0)
    def test_parse_ass(self):
        ass = "Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,{\\an2}Hello"
        self.assertEqual(qc.parse_subtitles(ass), [(1.0, 4.0, "Hello")])
    def test_subtitle_score_good_and_fast(self):
        good, _ = qc.score_subtitles(qc.parse_subtitles(SRT), 12)
        fast, iss = qc.score_subtitles([(0, 1, "x"*60)], 20)
        self.assertGreater(good, 80); self.assertLess(fast, good); self.assertTrue(iss)
    def test_subtitle_empty_is_zero(self):
        self.assertEqual(qc.score_subtitles([])[0], 0.0)
    def test_script_good(self):
        lip, cont, _ = qc.score_script(SCRIPT)
        self.assertGreaterEqual(lip, 80); self.assertGreaterEqual(cont, 80)
    def test_script_no_dialogue(self):
        self.assertEqual(qc.score_script("just prose")[:2], (0.0, 0.0))
    def test_script_violation_not_ban(self):
        _, cont, iss = qc.score_script(SCRIPT + "\nMEERA: bright daylight scene, doom doom beat\n")
        self.assertTrue(any("violation" in i for i in iss))
    def test_audio_clipping_and_quiet(self):
        self.assertLess(qc.score_audio(-20, -0.2)[0], 100)
        self.assertLess(qc.score_audio(-40, -10)[0], 100)
        self.assertEqual(qc.score_audio(-20, -3, 0.1)[0], 100)
    def test_bgm_flat_and_sparse(self):
        self.assertLess(qc.score_bgm(0.0, 2)[0], 50)
        self.assertEqual(qc.score_bgm(0.15, 12)[0], 100)
    def test_black_frames(self):
        self.assertEqual(qc.score_black_frames(0, 1200)[0], 100)
        self.assertLess(qc.score_black_frames(60, 1200, 5)[0], 60)
    def test_panel_duplicates(self):
        self.assertEqual(qc.score_panel_reuse({"a": "x", "b": "y"})[0], 100)
        self.assertLess(qc.score_panel_reuse({"a": "x", "b": "x"})[0], 100)
    def test_overall_gate_and_hard_fail(self):
        full = {k: 90 for k in qc.WEIGHTS}
        self.assertEqual(qc.overall(full)[1], "PASS")
        full["subtitles"] = 0
        self.assertEqual(qc.overall(full)[1], "FAIL")
    def test_build_report_no_video(self):
        rep = qc.build_report(None, SRT, SCRIPT)
        self.assertEqual(rep["subtitle_cues"], 2)
        self.assertIn(rep["gate"], ("PASS", "WARN", "FAIL"))
        self.assertIn("proxies", rep["note"])

if __name__ == "__main__":
    unittest.main()
