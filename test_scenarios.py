import unittest
from reports.aggregate import run
from tests.test_engine import settings
from scenarios.experiments import compare,optimize,paired,sensitivity,validation,verify

class ScenarioTests(unittest.TestCase):
    def setUp(self):
        self.c=settings(end="11:00",replications=3,seed=27)
    def test_identical_crn(self):
        a=run(self.c,name="A")
        b=run(self.c,name="B")
        d=paired(a,b,"Average wait")
        self.assertEqual((d["average"],d["half_width"],d["p"]),(0,0,1))
        self.assertEqual(compare([a,b])["best"],0)
        self.assertTrue(all(r["passed"] for r in verify()["checks"]))
        self.assertFalse(validation(a,{},"synthetic")["measured"])
    def test_grid_and_sensitivity(self):
        r=optimize(self.c,{"capacity.cashier":[1,2]},"Total cost",100)
        self.assertEqual(len(r["rows"]),2)
        self.assertEqual(r["best"],0)
        s=sensitivity(self.c,[{"path":"arrival_multiplier","low":.75,"high":1.25}],"Average wait")
        self.assertEqual(s["rows"][0]["path"],"arrival_multiplier")

