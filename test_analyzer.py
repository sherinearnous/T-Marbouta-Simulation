import unittest
import numpy as np
from analyzer.fitting import analyze,expression
from engine.config import dist
from analyzer.arrivals import arrival_rates

class AnalyzerTests(unittest.TestCase):
    def test_known_exponential(self):
        x=np.random.default_rng(504).exponential(4,4000)
        r=analyze(x)
        self.assertEqual(min((f for f in r["fits"] if f["bic"] is not None),key=lambda f:f["bic"])["family"],"exponential")
        self.assertEqual(len(r["fits"]),10)
        self.assertAlmostEqual(r["summary"]["mean"],4,delta=.2)
        for f in r["fits"]:
            self.assertEqual(set(f["plots"]),{"density","cdf","qq","pp"})

    def test_known_poisson(self):
        x=1+np.random.default_rng(504).poisson(3.2,5000)
        r=analyze(x,discrete=True)
        self.assertEqual(len(r["fits"]),4)
        self.assertEqual(min((f for f in r["fits"] if f["bic"] is not None),key=lambda f:f["bic"])["family"],"poisson")
        self.assertIn(r["best"],("poisson","negative_binomial"))

    def test_cleaning_and_arrival_exposure(self):
        r=analyze([None,"bad",30,40,50,60,70,80,1500],"seconds",outliers="drop")
        self.assertEqual(r["quality"]["outliers_removed"],1)
        self.assertEqual(r["quality"]["invalid"],2)
        self.assertAlmostEqual(r["summary"]["minimum"],.5)
        rate=arrival_rates([.1,.2,.3,1,5,33],45,30,2)
        self.assertEqual([x["per_hour"] for x in rate["intervals"]],[5,2])

    def test_constant_values(self):
        self.assertEqual(len(analyze([1,1,1,1])["fits"]),10)

    def test_arena_logn_uses_arithmetic_moments(self):
        self.assertEqual(expression(dist("lognormal",0,1)|{"loc":2}),"2 + LOGN(1.64872, 2.1612)")


