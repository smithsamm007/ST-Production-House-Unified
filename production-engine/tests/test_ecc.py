import sys,pathlib,unittest
sys.path.insert(0,str(pathlib.Path(__file__).parent.parent))
from ecc import health_audit,qc_gate,runbook,daily_report
class T(unittest.TestCase):
 def test_audit(self):
  a=health_audit(); assert a["directors"]==50 and a["distinct_styles"]>=40
  assert a["engine_modules"]["ecc.py"]
 def test_qc_pass(self):
  assert qc_gate(dict(width=1920,height=1080,duration=120,target_duration=120,audio_mean_db=-18,audio_max_db=-2,subtitles=True,motion_score=1))["pass"]
 def test_qc_rejects_slideshow_doom(self):
  r=qc_gate(dict(width=1920,height=1080,duration=120,target_duration=120,audio_mean_db=-16,audio_max_db=-1,subtitles=True,motion_score=0,flags=["doom_bgm"]))
  assert not r["pass"] and len(r["fails"])>=2
 def test_runbook_and_report(self):
  assert runbook("qc_fail"); assert "ECC Daily Report" in daily_report()
if __name__=="__main__":
 unittest.main()
