import unittest
from io import BytesIO
from zipfile import ZipFile
from openpyxl import load_workbook
from reports.aggregate import estimate,run
from tests.test_engine import settings
from reports.export import html,xlsx,pdf,csv_bundle,convert_row

class ReportsTests(unittest.TestCase):
    def test_exports(self):
        r=run(settings(end="10:12",replications=2),True)
        self.assertIn(b"Category Overview",html(r))
        self.assertTrue(pdf(r).startswith(b"%PDF"))
        w=load_workbook(BytesIO(xlsx(r)),read_only=True)
        self.assertEqual(w["Category Overview"]["D1"].value,"Average")
        self.assertIn("Event Log",w.sheetnames)
        self.assertIn("Findings",w.sheetnames)
        self.assertIn(b"Dispose customers",html(r))
        self.assertIn("event_log.csv",ZipFile(BytesIO(csv_bundle(r))).namelist())

    def test_antithetic_pairs_and_missing_values(self):
        r=estimate([2,4,3,7,99],True)
        self.assertEqual(r["average"],4)
        self.assertEqual(r["independent_n"],2)
        self.assertIsNone(estimate([None,2])["half_width"])

    def test_report_unit_conversion(self):
        row={"category":"Queue","stat":"Waiting time","average":1.5,"half_width":.1}
        self.assertEqual(convert_row(row,"seconds")["average"],90)
        self.assertEqual(convert_row(row,"seconds")["half_width"],6)
        row["stat"]="Number waiting"
        self.assertEqual(convert_row(row,"seconds")["average"],1.5)

