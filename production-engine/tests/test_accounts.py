import json, os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import providers, hermes

class TestConnectedAccounts(unittest.TestCase):
    def test_registry_no_secrets(self):
        with open(providers.ACCOUNTS_CONFIG) as fh: raw = fh.read()
        for bad in ("access_"+"token", "pass"+"word=", "postgres"+":/", "ey"+"J"):
            self.assertNotIn(bad, raw)
        reg = providers.load_accounts()
        ids = {a["id"] for a in reg["accounts"]}
        self.assertTrue({"google-flow-veo","adobe-firefly-free","kling-free",
            "dreamina-seedance-free","neon-postgres","cloudflare",
            "oracle-cloud","huggingface"} <= ids)
        for a in reg["accounts"]:
            if a.get("secret_ref"):
                self.assertTrue(a["secret_ref"].startswith("vault:"))
    def test_flow_hero_proof_and_quota(self):
        a = providers.account_status("google-flow-veo")
        self.assertEqual(a["status"], "connected_proof_pass")
        self.assertEqual(a["quota"]["credits_per_day"], 50)
        self.assertEqual(a["quota"]["credits_per_clip"], 12)
        self.assertEqual(a["quota"]["remaining_2026-12-21"], 38)
        led = providers.seeded_quota_ledger()
        self.assertEqual(led.remaining("google-flow-veo"), 38)
        self.assertEqual(led.remaining("adobe-firefly-free"), 0)
        self.assertEqual(led.remaining("kling-free"), 6)
    def test_licence_and_account_gates(self):
        chain = {p["id"]: p for p in providers.stage_chain("animation", monetized=True)}
        self.assertFalse(chain["google-flow-veo"]["eligible"])  # watermark/commercial unclear
        self.assertIn("licence", chain["google-flow-veo"]["reason"])
        self.assertFalse(chain["kling-free"]["eligible"])
        self.assertEqual(chain["adobe-firefly-free"]["reason"],
                         "account:connected_credits_exhausted")
        self.assertEqual(chain["dreamina-seedance-free"]["reason"],
                         "account:unavailable_india")
        test = {p["id"]: p for p in providers.stage_chain("animation", monetized=False)}
        self.assertTrue(test["google-flow-veo"]["eligible"])  # hero for proof/private
        self.assertEqual(test["google-flow-veo"]["priority"], 1)
    def test_deploy_and_storage_plan(self):
        reg = providers.load_accounts()
        self.assertEqual(reg["storage"]["r2"], "skipped_card_required")
        self.assertIn("huggingface", reg["deploy"]["control_plane"])
        self.assertEqual(providers.account_status("oracle-cloud")["status"], "signup_failed")
        self.assertEqual(providers.account_status("neon-postgres")["status"],
                         "connected_live_verified")
        hf = providers.account_status("huggingface")
        self.assertEqual(hf["status"], "connected_live_verified")
        self.assertEqual(hf["username"], "SamSmiith007")
        self.assertEqual(hf["display_name"], "Mid Night Studio")
    def test_flow_daily_quota_resets_next_day(self):
        self.assertEqual(providers.seeded_quota_ledger("2026-12-21")
                         .remaining("google-flow-veo"), 38)
        self.assertEqual(providers.seeded_quota_ledger("2026-12-22")
                         .remaining("google-flow-veo"), 50)
    def test_quota_affordability_and_cost_recording(self):
        # 6 Flow credits left cannot afford a 12-credit clip
        chain = {p["id"]: p for p in providers.stage_chain(
            "animation", monetized=False,
            health={"google-flow-veo": {"quota_remaining": 6}})}
        self.assertFalse(chain["google-flow-veo"]["eligible"])
        self.assertEqual(chain["google-flow-veo"]["reason"],
                         "quota_insufficient_for_use")
        # Failover records the real 12-credit cost, not 1
        led = providers.seeded_quota_ledger("2026-12-22")
        out = providers.run_with_failover(
            "animation", lambda p: "clip", ledger=led, monetized=False)
        self.assertEqual(out["provider"], "google-flow-veo")
        self.assertEqual(led.remaining("google-flow-veo"), 38)
    def test_hermes_sees_accounts(self):
        cfg = hermes.hermes_config()
        statuses = {a["id"]: a["status"] for a in cfg["connected_accounts"]["accounts"]}
        self.assertEqual(statuses["google-flow-veo"], "connected_proof_pass")
        self.assertEqual(hermes.QUOTA_CAPS["flow_credits_day"], 50)
        self.assertEqual(hermes.QUOTA_CAPS["storage_gb"], 0)

if __name__ == "__main__":
    unittest.main()
