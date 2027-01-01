import json, os, shutil, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import render_optimizer as ro


def make_image(path, color=(20, 20, 60)):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (640, 360), color)
    d = ImageDraw.Draw(im)
    d.ellipse([220, 60, 420, 300], fill=(200, 120, 40))
    im.save(path)
    return path


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.img = make_image(os.path.join(self.tmp, "a.png"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_profiles(self):
        self.assertEqual((ro.PROFILES["final"].width, ro.PROFILES["final"].height), (1920, 1080))
        self.assertEqual(ro.PROFILES["final"].crf, 20)  # same as proof-v10
        self.assertLess(ro.PROFILES["preview"].width, ro.PROFILES["draft"].width)
        with self.assertRaises(ValueError):
            ro.RenderProfile("bad", 853, 480)
        with self.assertRaises(ValueError):
            ro.CameraMove(zoom_start=0.9)
        with self.assertRaises(ValueError):
            ro.Shot(self.img, 0)

    def test_camera_filter_is_ffmpeg_side(self):
        shot = ro.Shot(self.img, 4.0, camera=ro.CameraMove(
            1.05, 1.25, 0.4, 0.6, 0.5, 0.5, rotation_end_deg=2.6, breathing=True))
        f = ro.camera_filter(shot, ro.PROFILES["final"])
        self.assertIn("eval=frame", f)
        self.assertIn("crop=1920:1080", f)
        self.assertIn("rotate=", f)
        self.assertIn("sin(2*PI*t/3.2)", f)
        # commas inside expressions must be escaped for the filtergraph parser
        self.assertIn("\\,", f)
        punch = ro.camera_filter(
            ro.Shot(self.img, 4.0, camera=ro.CameraMove(ease="punch")),
            ro.PROFILES["preview"])
        self.assertIn("exp(-6*", punch)
        self.assertIn("crop=854:480", punch)

    def test_grade_filters(self):
        f = ro.grade_filters(ro.Shot(self.img, 4.0, flicker=True, fade_in=1.2, fade_out=2.5),
                             ro.PROFILES["final"])
        for token in ("eq=contrast=1.05:saturation=0.95", "noise=c0s=",
                      "eq=brightness=", "fade=t=in", "fade=t=out:st=1.500"):
            self.assertIn(token, f)

    def test_segment_key_stable_and_sensitive(self):
        shot = ro.Shot(self.img, 4.0, subtitle="Ward saat")
        k1 = ro.segment_key(shot, ro.PROFILES["final"])
        self.assertEqual(k1, ro.segment_key(shot, ro.PROFILES["final"]))
        # subtitle / profile / image-content changes must invalidate
        self.assertNotEqual(k1, ro.segment_key(
            ro.Shot(self.img, 4.0, subtitle="changed"), ro.PROFILES["final"]))
        self.assertNotEqual(k1, ro.segment_key(shot, ro.PROFILES["preview"]))
        other = make_image(os.path.join(self.tmp, "b.png"), (60, 20, 20))
        self.assertNotEqual(k1, ro.segment_key(
            ro.Shot(other, 4.0, subtitle="Ward saat"), ro.PROFILES["final"]))

    def test_overlays_rendered_once_and_cached(self):
        cache = os.path.join(self.tmp, "cache")
        shot = ro.Shot(self.img, 4.0, subtitle="Ghanti baje to jawab mat dena.")
        p1 = ro.static_overlay_png(shot, ro.PROFILES["preview"], cache)
        mtime = os.path.getmtime(p1)
        self.assertEqual(p1, ro.static_overlay_png(shot, ro.PROFILES["preview"], cache))
        self.assertEqual(mtime, os.path.getmtime(p1))
        # no-subtitle shot still gets the vignette overlay (different file)
        self.assertNotEqual(p1, ro.static_overlay_png(
            ro.Shot(self.img, 4.0), ro.PROFILES["preview"], cache))
        fog = ro.fog_png(ro.PROFILES["preview"], cache)
        self.assertTrue(os.path.getsize(fog) > 0)

    def test_segment_command_video_only(self):
        cache = os.path.join(self.tmp, "cache")
        cmd = ro.segment_command(ro.Shot(self.img, 4.0, subtitle="x"),
                                 ro.PROFILES["final"], "/tmp/out.mp4", cache, threads=2)
        joined = " ".join(cmd)
        self.assertIn("libx264", joined)
        self.assertIn("-threads 2", joined)
        self.assertNotIn("aac", joined)  # audio muxed once, never per segment
        self.assertIn("loop=loop=-1:size=1", joined)  # decode still once
        self.assertIn("eof_action=repeat", joined)
        self.assertNotIn("-loop 1", joined)  # would re-decode per frame

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg required")
    def test_tiny_render_and_cache_hit(self):
        shots = [ro.Shot(self.img, 1.0, subtitle="Ek"),
                 ro.Shot(self.img, 1.0, subtitle="Do",
                         camera=ro.CameraMove(1.2, 1.05, 0.4, 0.6))]
        out = os.path.join(self.tmp, "out.mp4")
        cache = os.path.join(self.tmp, "cache")
        r1 = ro.render(shots, out, ro.PROFILES["preview"], cache_dir=cache)
        self.assertEqual((r1["cache_hits"], r1["cache_misses"]), (0, 2))
        self.assertFalse(r1["publishable"])
        v = [s for s in r1["probe"]["streams"] if s["codec_type"] == "video"][0]
        self.assertEqual((v["width"], v["height"]), (854, 480))
        self.assertAlmostEqual(float(r1["probe"]["format"]["duration"]), 2.0, delta=0.2)
        # second render: every segment reused, only concat/mux runs
        r2 = ro.render(shots, out, ro.PROFILES["preview"], cache_dir=cache)
        self.assertEqual((r2["cache_hits"], r2["cache_misses"]), (2, 0))
        frames = ro.extract_qc_frames(out, [0.5, 1.5], os.path.join(self.tmp, "qc"))
        self.assertTrue(all(os.path.getsize(p) > 0 for p in frames))

    def test_manifest_round_trip(self):
        path = os.path.join(self.tmp, "shots.json")
        with open(path, "w") as fh:
            json.dump({"audio": None, "shots": [
                {"image": self.img, "duration": 3.0, "subtitle": "Hi",
                 "camera": {"zoom_start": 1.1, "zoom_end": 1.3}}]}, fh)
        shots, audio = ro.shots_from_manifest(path)
        self.assertEqual(len(shots), 1)
        self.assertEqual(shots[0].camera.zoom_end, 1.3)
        self.assertIsNone(audio)


if __name__ == "__main__":
    unittest.main()
