"""Entity-indexed random streams preserve pairing even when a route changes."""
from bisect import bisect_left
from hashlib import blake2b
from math import ceil, exp, log, log1p, sqrt
from statistics import NormalDist

NORMAL = NormalDist()

class Streams:
    def __init__(self, seed: int, replication: int, antithetic: bool = False, salt: str = ""):
        self.root = f"{seed}/{replication//2 if antithetic else replication}/{salt}"
        self.flip = antithetic and replication % 2 == 1

    def uniform(self, stream: str, index: int, draw: int = 0) -> float:
        bits = int.from_bytes(blake2b(f"{self.root}/{stream}/{index}/{draw}".encode(), digest_size=8).digest(), "little")
        u = ((bits >> 12) + .5) / 2**52
        return 1-u if self.flip else u

def weighted(u: float, values: list, weights: list):
    target = u * sum(weights)
    for value, weight in zip(values, weights):
        target -= weight
        if target < 0:
            return value
    return values[-1]

def positive_sample(d: dict, u: float) -> float:
    """Return a nonnegative draw, using a SciPy inverse CDF for fitted families."""
    f, a = d["family"], d.get("args", [])
    if f == "fixed":
        value = a[0]
    elif f == "exponential":
        value = -a[0]*log1p(-u)
    elif f == "normal":
        value = a[0]+a[1]*NORMAL.inv_cdf(u)
    elif f == "lognormal":
        value = exp(a[0]+a[1]*NORMAL.inv_cdf(u))
    elif f == "uniform":
        value = a[0]+u*(a[1]-a[0])
    elif f == "triangular":
        lo, mode, hi = a
        value = lo+sqrt(u*(hi-lo)*(mode-lo)) if u < (mode-lo)/(hi-lo) else hi-sqrt((1-u)*(hi-lo)*(hi-mode))
    elif f == "weibull":
        value = a[1]*(-log1p(-u))**(1/a[0])
    elif f == "geometric":
        value = ceil(log1p(-u)/log1p(-a[0])) if a[0] < 1 else 1
    elif f.startswith("empirical"):
        counts = {}
        for x,w in zip(d["values"],d.get("weights",[1]*len(d["values"]))):
            if w:
                counts[x] = counts.get(x,0)+w
        pairs = sorted(counts.items())
        if f == "empirical_discrete":
            value = weighted(u, *map(list,zip(*pairs)))
        else:
            total = sum(w for _,w in pairs)
            cumulative = 0
            points = [(0,pairs[0][0])]
            for i,(x,w) in enumerate(pairs):
                if 0<i<len(pairs)-1:
                    points.append(((cumulative+w/2)/total,x))
                cumulative += w
            points.append((1,pairs[-1][0]))
            i = bisect_left(points,(u,float("-inf")))
            p0,x0 = points[i-1]
            p1,x1 = points[i]
            value = x0+(x1-x0)*(u-p0)/(p1-p0)
    else:
        from scipy import stats
        if f in {"gamma","erlang"}:
            value = stats.gamma.ppf(u,a[0],scale=a[1])
        elif f == "beta":
            value = stats.beta.ppf(u,*a)
        elif f == "poisson":
            value = stats.poisson.ppf(u,*a)
        elif f == "negative_binomial":
            value = stats.nbinom.ppf(u,*a)
        else:
            raise ValueError(f"Unknown distribution {f}")
    return max(0., float(d.get("loc",0)+d.get("scale",1)*value))

