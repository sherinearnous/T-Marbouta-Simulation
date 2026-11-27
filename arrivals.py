"""Piecewise-constant Poisson arrival estimation from clock offsets and exposure."""
from math import ceil
import numpy as np
from scipy import stats

def arrival_rates(offsets: list, duration: float, width: float = 30, days: int = 1) -> dict:
    if not 0<duration<=1440 or not .5<=width<=duration or not 1<=days<=3660:
        raise ValueError("Provide a positive observation duration, interval and number of observed days.")
    x = np.asarray(offsets,float)
    if not len(x) or not np.isfinite(x).all() or (x<0).any() or (x>=duration).any():
        raise ValueError("Arrival offsets must be in [0, observation duration).")
    edges = np.r_[np.arange(ceil(duration/width))*width,duration]
    counts = np.histogram(x,bins=edges)[0]
    exposure = np.diff(edges)*days
    rates = 60*counts/exposure
    probs = exposure/exposure.sum()
    expected = len(x)*probs
    statistic = float(np.sum((counts-expected)**2/expected))
    dof = len(counts)-1
    stat = {"statistic":statistic,"df":dof,"p":None,"method":"one interval"}
    if dof:
        if min(expected)>=5:
            stat.update(p=float(stats.chi2.sf(statistic,dof)),method="Pearson conditional on total count")
        else:
            rs = np.random.default_rng(504).multinomial(len(x),probs,4000)
            exceed = np.sum(np.sum((rs-expected)**2/expected,axis=1)>=statistic-1e-10)
            stat.update(p=float((exceed+1)/4001),method="conditional multinomial Monte Carlo")
    return {"intervals":[{"start":float(a),"end":float(b),"count":int(n),"exposure":float(e),"per_hour":float(r)}
                         for a,b,n,e,r in zip(edges,edges[1:],counts,exposure,rates)],
            "stationarity":stat,"stationary_per_hour":60*len(x)/float(exposure.sum()),
            "arrival_rates":[[float(a),float(r)] for a,r in zip(edges,rates)]}

