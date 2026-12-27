import copy, os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import org_chart

class TestOrgChart(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(org_chart.validate(), [])

    def test_only_jarvis_active(self):
        chart = copy.deepcopy(org_chart.load())
        chart["director_fleet"]["chart_slots"][1]["status"] = "active"
        self.assertTrue(any("registered_reserved" in e for e in org_chart.validate(chart)))

    def test_ben10_ip_gate_required(self):
        chart = copy.deepcopy(org_chart.load())
        del chart["director_fleet"]["chart_slots"][2]["ip_gate"]
        self.assertTrue(any("ip_gate" in e for e in org_chart.validate(chart)))

    def test_ads_owner_direct(self):
        chart = copy.deepcopy(org_chart.load())
        chart["hierarchy"]["ads_affiliate"]["control"] = "hermes"
        self.assertTrue(org_chart.validate(chart))

    def test_gap_audit_covers_chart(self):
        boxes = [r["box"] for r in org_chart.gap_audit()]
        for needle in ("Owner / Founder", "HERMES", "ECC", "D-01", "D-02", "D-03", "D-04",
                       "YouTube", "Bilibili", "Owner Console"):
            self.assertTrue(any(needle in b for b in boxes), needle)
        self.assertTrue(all(r["state"] in
            {"verified", "local", "demo", "planned", "missing", "owner_gated"}
            for r in org_chart.gap_audit()))

if __name__ == "__main__":
    unittest.main()
