import unittest
from datetime import datetime, timezone
from ingest.programs import extract_program, program_by_key

class TaiwanProgramTests(unittest.TestCase):
    def test_exact_tiip_application_window(self):
        spec = program_by_key("academia-sinica-tiip")
        page = "<h1>Taiwan International Internship Program online application, 2027</h1>Apply Now<p>LAUNCH 2026-12-28 00:00:00 ~ 2027-01-15 23:59:59 GMT+8</p>Department of International Affairs, Academia Sinica"
        active = extract_program(spec, page, datetime(2027,1,1,tzinfo=timezone.utc))
        self.assertEqual(active["external_id"], "official:academia-sinica-tiip:2027")
        self.assertEqual(active["listing_status"],"open")
        self.assertEqual(active["application_deadline"],"2027-01-15T15:59:59+00:00")
        self.assertEqual(active["country"],"Taiwan")
        self.assertEqual(active["opportunity_type"],"research_internship")
        self.assertEqual(extract_program(spec,page,datetime(2026,12,20,tzinfo=timezone.utc))["availability_state"],"upcoming")
        self.assertEqual(extract_program(spec,page,datetime(2027,1,15,16,tzinfo=timezone.utc))["availability_state"],"closed")
        self.assertEqual(extract_program(spec,page+" Applications are now closed.",datetime(2027,1,1,tzinfo=timezone.utc))["availability_state"],"requires_manual")
        self.assertIsNone(extract_program(spec,page.replace("GMT+8",""),datetime(2027,1,1,tzinfo=timezone.utc)))
    def test_nstc_daily_amount_without_guessing_deadline(self):
        spec = program_by_key("nstc-iipp")
        page = """2027 NSTC International Internship Pilot Program in Taiwan.
        Interns will complete their internships at academic and research institutions in Taiwan.
        Interns will receive a daily subsidy of NT$1,000 for an internship period of 60 to 90 days."""
        row = extract_program(spec,page,datetime(2027,1,1,tzinfo=timezone.utc))
        self.assertEqual(row["opportunity_type"],"research_internship")
        self.assertEqual(row["stipend_min"],1000)
        self.assertEqual(row["compensation_currency"],"TWD")
        self.assertEqual(row["compensation_period"],"daily")
        self.assertFalse(row.get("application_deadline"))
        self.assertNotEqual(row["listing_status"],"open")

if __name__ == "__main__":
    unittest.main()
