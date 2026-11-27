"""Arena-style fit diagnostics using SciPy and explicit parameter conventions."""
import math
import warnings
import numpy as np
from scipy import stats
from engine.config import dist

CONTINUOUS = ("normal","lognormal","exponential","gamma","weibull","erlang","beta","triangular","uniform")
DISCRETE = ("poisson","geometric","negative_binomial")

def number(v):
    return float(v) if np.isfinite(v) else None

def clean(values: list, unit: str, discrete: bool, outliers: str) -> tuple:
    factor = {"seconds":1/60,"minutes":1,"hours":60,"count":1}[unit]
    valid = []
    missing = 0
    for v in values:
        try:
            v = float(v)*factor
            if not np.isfinite(v) or v<0 or discrete and v!=int(v):
                raise ValueError
            valid.append(v)
        except (TypeError,ValueError):
            missing += 1
    x = np.array(valid,dtype=float)
    flagged = np.zeros(len(x),dtype=bool)
    if len(x)>3:
        q1,q3 = np.quantile(x,[.25,.75])
        iqr = q3-q1
        flagged = (x<q1-1.5*iqr)|(x>q3+1.5*iqr)
    if outliers=="drop":
        x = x[~flagged]
    return x,{"input":len(values),"invalid":missing,"outliers_flagged":int(sum(flagged)),"outliers_removed":int(sum(flagged)) if outliers=="drop" else 0,"output_unit":"count" if discrete else "minutes"}

def fmt(x):
    return f"{x:.6g}"

def expression(d: dict) -> str:
    f,a = d["family"],d.get("args",[])
    loc,scale = d.get("loc",0),d.get("scale",1)
    logn = ([math.exp(a[0]+a[1]**2/2),math.exp(a[0]+a[1]**2/2)*math.sqrt(math.expm1(a[1]**2))]
            if f=="lognormal" else a)
    args = {"normal":("NORM",a),"lognormal":("LOGN",logn),"exponential":("EXPO",a),
            "gamma":("GAMM",a[::-1]),"erlang":("ERLA",a[::-1]),"weibull":("WEIB",a[::-1]),
            "beta":("BETA",a),"triangular":("TRIA",a),"uniform":("UNIF",a),"poisson":("POIS",a)}
    if f=="fixed":
        return fmt(a[0])
    if f.startswith("empirical"):
        values,weights = d["values"],d["weights"]
        total = sum(weights)
        cs = np.cumsum(weights)/total
        if f.endswith("continuous"):
            if len(values)==1:
                return fmt(values[0])
            cs = np.r_[0,((np.cumsum(weights)-np.array(weights)/2)/total)[1:-1],1]
        entries = ", ".join(f"{fmt(p)}, {fmt(x)}" for p,x in zip(cs,values))
        return f"{'DISC' if f.endswith('discrete') else 'CONT'}({entries})"
    if f=="geometric":
        return f"{fmt(loc+1)} + AINT(LOG(UNIF(0, 1)) / LOG({fmt(1-a[0])}))" if a[0]<1 else fmt(loc+1)
    if f=="negative_binomial":
        return (f"{fmt(loc)} + " if loc else "")+f"POIS(GAMM({fmt((1-a[1])/a[1])}, {fmt(a[0])}))" if a[1]<1 else fmt(loc)
    name,pa = args[f]
    return (f"{fmt(loc)} + " if loc else "")+(f"{fmt(scale)} * " if scale!=1 else "")+f"{name}({', '.join(map(fmt,pa))})"

def fit_parametric(f: str,x: np.ndarray):
    """Return an evaluated frozen model, engine configuration and fitted parameter count."""
    if f in DISCRETE:
        if f=="geometric":
            offset = 1 if x.min()>=1 else 0
            p = min(1.,1/(x.mean()-offset+1))
            return stats.geom(p,loc=offset-1),dist(f,p)|{"loc":offset-1},1
        offset = int(x.min()>=1)
        y = x-offset
        mu = max(float(y.mean()),1e-10)
        if f=="poisson":
            return stats.poisson(mu,loc=offset),dist(f,mu)|{"loc":offset},1
        from scipy.optimize import minimize_scalar
        def loss(log_r):
            r = math.exp(log_r)
            return -stats.nbinom.logpmf(y,r,r/(r+mu)).sum()
        r = math.exp(minimize_scalar(loss,bounds=(-8,16),method="bounded").x)
        p = r/(r+mu)
        return stats.nbinom(r,p,loc=offset),dist(f,r,p)|{"loc":offset},2
    sd = max(x.std(),1e-8)
    span = max(float(np.ptp(x)),1e-6)
    positive_loc = 0 if x.min()>0 else -max(span*1e-7,1e-9)
    if f=="normal":
        return stats.norm(x.mean(),sd),dist(f,float(x.mean()),float(sd)),2
    if f=="exponential":
        loc = positive_loc
        scale = max(float((x-loc).mean()),1e-10)
        return stats.expon(loc=loc,scale=scale),dist(f,scale)|{"loc":loc},1
    if f=="lognormal":
        y = np.log(x-positive_loc)
        mu,sigma = float(y.mean()),max(float(y.std()),1e-8)
        return stats.lognorm(sigma,loc=positive_loc,scale=math.exp(mu)),dist(f,mu,sigma)|{"loc":positive_loc},2
    if f in {"gamma","weibull","erlang"}:
        family = stats.weibull_min if f=="weibull" else stats.gamma
        if f=="erlang":
            y = x-positive_loc
            k = min(range(1,101),key=lambda k:-stats.gamma.logpdf(y,k,scale=y.mean()/k).sum())
            scale = float(y.mean()/k)
            return stats.gamma(k,loc=positive_loc,scale=scale),dist(f,k,scale)|{"loc":positive_loc},2
        if np.ptp(x)==0:
            k = 100.
            scale = max(float(x.mean()-positive_loc)/(k if f=="gamma" else 1),1e-10)
        else:
            k,_,scale = family.fit(x,floc=positive_loc)
        return family(k,loc=positive_loc,scale=scale),dist(f,float(k),float(scale))|{"loc":positive_loc},2
    if f=="triangular":
        if np.ptp(x)>0:
            mode,lo,width = stats.triang.fit(x)
        else:
            mode,lo,width = .5,float(x[0])-5e-7,1e-6
        return stats.triang(mode,loc=lo,scale=width),dist(f,float(lo),float(lo+mode*width),float(lo+width)),3
    lo,hi = float(x.min()-span*.001),float(x.max()+span*.001)
    if hi<=lo:
        hi=lo+1e-6
    if f=="beta":
        if np.ptp(x)>0:
            a,b,_,_ = stats.beta.fit(x,floc=lo,fscale=hi-lo)
        else:
            a,b = 2.,2.
        return stats.beta(a,b,loc=lo,scale=hi-lo),dist(f,float(a),float(b))|{"loc":lo,"scale":hi-lo},4
    return stats.uniform(loc=lo,scale=hi-lo),dist(f,lo,hi),2

class Empirical:
    def __init__(self,x: np.ndarray,discrete: bool):
        self.values,self.counts = np.unique(x,return_counts=True)
        self.n = len(x)
        self.discrete = discrete
        self.cumulative = np.cumsum(self.counts)/self.n
        self.midpoints = (np.cumsum(self.counts)-self.counts/2)/self.n
        self.probs = np.r_[0,self.midpoints[1:-1],1] if len(self.values)>1 else np.array([1.])
        self.knots = self.values

    def cdf(self,v):
        if self.discrete:
            return np.r_[0,self.cumulative][np.searchsorted(self.values,v,side="right")]
        return np.interp(v,self.knots,self.probs,left=0,right=1)

    def ppf(self,p):
        if self.discrete:
            return self.values[np.searchsorted(self.cumulative,p,side="left")]
        return np.interp(p,self.probs,self.knots)

    def pdf(self,x):
        if len(self.values)==1:
            return np.zeros_like(x)
        dx = np.diff(self.values)
        slopes = np.diff(self.probs)/dx
        ix = np.searchsorted(self.values,x)-1
        return np.where((ix>=0)&(ix<len(slopes)),slopes[np.clip(ix,0,len(slopes)-1)],0)

    def pmf(self,x):
        return np.array([self.counts[np.searchsorted(self.values,v)]/self.n if v in self.values else 0 for v in x])

def ks_distance(x,cdf,discrete=False):
    v,counts = np.unique(x,return_counts=True)
    post = np.cumsum(counts)/len(x)
    pre = post-counts/len(x)
    lo = cdf(v-1) if discrete else cdf(v)
    hi = cdf(v)
    return float(max(np.max(np.abs(pre-lo)),np.max(np.abs(post-hi))))

def chi_test(observed,expected,k):
    obs,exp = [],[]
    o=e=0.
    for a,b in zip(observed,expected):
        o+=a
        e+=b
        if e>=5:
            obs.append(o)
            exp.append(e)
            o=e=0.
    if exp:
        obs[-1]+=o
        exp[-1]+=e
    dof = len(exp)-1-k
    if dof<=0:
        return {"statistic":None,"df":max(0,dof),"p":None,"bins":len(exp)}
    statistic = sum((a-b)**2/b for a,b in zip(obs,exp))
    return {"statistic":statistic,"df":dof,"p":float(stats.chi2.sf(statistic,dof)),"bins":len(exp)}

def independence(x):
    z = x-x.mean()
    den = z@z
    acf = [[k,float(z[k:]@z[:len(z)-k]/den) if den else 0.] for k in range(1,min(31,len(z)))]
    median = np.median(x)
    bits = x[x!=median]>median
    n1,n0 = int(bits.sum()),len(bits)-int(bits.sum())
    n = len(bits)
    runs = int(1+np.count_nonzero(bits[1:]!=bits[:-1])) if n else 0
    var = 2*n1*n0*(2*n1*n0-n)/(n*n*(n-1)) if n>1 else 0
    rz = (runs-1-2*n1*n0/n)/math.sqrt(var) if var>0 else None
    return {"acf":acf,"bound":1.96/math.sqrt(len(x)),"runs":runs,"runs_z":rz,
            "runs_p":float(2*stats.norm.sf(abs(rz))) if rz is not None else None,"ties_removed":len(x)-n}

def analyze(values: list, unit: str = "minutes", discrete: bool = False, outliers: str = "keep",
            bootstrap: int = 0, histogram_bins: int | None = None) -> dict:
    """Fit every candidate applicable to the selected variable and return plot coordinates."""
    if discrete:
        unit = "count"
    x,quality = clean(values,unit,discrete,outliers)
    if len(x)<4:
        raise ValueError("At least four valid observations are required.")
    bootstrap = min(199,max(0,int(bootstrap)))
    if len(x)>100000:
        raise ValueError("Analyze at most 100,000 observations at a time.")
    n = len(x)
    sort = np.sort(x)
    unique = np.unique(x)
    q1,median,q3 = np.quantile(x,[.25,.5,.75])
    sd = x.std(ddof=1)
    summary = dict(count=n,mean=float(x.mean()),median=float(median),std=float(sd),minimum=float(sort[0]),
                   maximum=float(sort[-1]),q1=float(q1),q3=float(q3),cv=float(sd/x.mean()) if x.mean() else None,
                   skewness=number(stats.skew(x,bias=False)) if sd else None,
                   kurtosis=number(stats.kurtosis(x,bias=False)) if sd else None)
    if discrete and sort[-1]-sort[0] <= 100:
        edges = np.arange(sort[0]-.5,sort[-1]+1,1)
    else:
        if histogram_bins is not None and not 4<=histogram_bins<=80:
            raise ValueError("Choose 4 to 80 histogram bins.")
        bins = int(histogram_bins) if histogram_bins is not None else min(30,max(5,round(np.sqrt(n))))
        edges = np.histogram_bin_edges(x,bins=bins)
    observed,_ = np.histogram(x,edges)
    interior = edges[1:-1]
    hist = [[float(a),float(b),int(k)] for a,b,k in zip(edges,edges[1:],observed)]
    grid = np.linspace(edges[0],edges[-1],130)
    if discrete:
        grid = unique if unique.size>90 else np.unique(np.r_[np.ceil(grid),unique])
    p = (np.arange(n)+.5)/n
    ix = np.linspace(0,n-1,min(150,n),dtype=int)
    empirical = Empirical(x,discrete)
    rng = np.random.default_rng(504)
    results = []
    candidates = DISCRETE if discrete else CONTINUOUS
    for f in (*candidates,"empirical_discrete" if discrete else "empirical_continuous"):
        empirical_family = f.startswith("empirical")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore",RuntimeWarning)
            if empirical_family:
                model,k = empirical,0
                d = {"family":f,"values":empirical.values.tolist(),"weights":empirical.counts.tolist()}
            else:
                model,d,k = fit_parametric(f,x)
            cdf = model.cdf
            bin_edges = np.r_[-np.inf,interior,np.inf]
            expected = np.diff(cdf(np.floor(bin_edges) if discrete else bin_edges))*n
            actual = np.histogram(x,bin_edges)[0]
            sse = float(np.sum(((actual-expected)/n)**2))
            ks = ks_distance(x,cdf,discrete)
            if empirical_family:
                kp,method,likelihood = None,"in-sample empirical",None
            else:
                lp = model.logpmf(x) if discrete else model.logpdf(x)
                likelihood = number(np.sum(lp))
                if bootstrap:
                    exceed = 0
                    for _ in range(bootstrap):
                        sample = model.rvs(size=n,random_state=rng)
                        fitted,_,_ = fit_parametric(f,np.array(sample))
                        exceed += ks_distance(sample,fitted.cdf,discrete)>=ks
                    kp,method = (1+exceed)/(1+bootstrap),"parametric bootstrap with refitting"
                elif not discrete:
                    kp,method = float(stats.kstwo.sf(ks,n)),"nominal continuous reference, parameters estimated"
                else:
                    exceed = sum(ks_distance(model.rvs(size=n,random_state=rng),cdf,True)>=ks for _ in range(99))
                    kp,method = (1+exceed)/100,"discrete Monte Carlo, fitted parameters held fixed"
            density = model.pmf(grid) if discrete else model.pdf(grid)
            fit = dict(family=f,distribution=d,arena=expression(d),square_error=sse,
                       chi=chi_test(actual,expected,k) if not empirical_family else {"statistic":None,"df":None,"p":None,"bins":None},
                       ks={"statistic":ks,"p":kp,"method":method},
                       aic=2*k-2*likelihood if likelihood is not None else None,
                       bic=math.log(n)*k-2*likelihood if likelihood is not None else None,
                       plots={"density":[[number(a),number(b)] for a,b in zip(grid,density)],
                              "cdf":[[number(a),number(b)] for a,b in zip(grid,cdf(grid))],
                              "qq":[[number(a),number(b)] for a,b in zip(model.ppf(p[ix]),sort[ix])],
                              "pp":[[number(a),number(b)] for a,b in zip(cdf(sort[ix]),p[ix])]})
            results.append(fit)
    results.sort(key=lambda a:a["square_error"])
    best = next(r["family"] for r in results if not r["family"].startswith("empirical"))
    return {"summary":summary,"quality":quality,"independence":independence(x),"fits":results,
            "histogram":hist,"empirical_cdf":[[float(x),float(q)] for x,q in zip(sort[ix],(ix+1)/n)],
            "best":best,"discrete":discrete}


