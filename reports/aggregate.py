"""Arena-style confidence intervals across replication averages."""
from collections import defaultdict
from datetime import datetime, timezone
from math import ceil, sqrt
from statistics import mean, stdev
from functools import lru_cache
import numpy as np
from scipy import stats
from engine.model import simulate
from engine.config import config,horizon

@lru_cache(maxsize=2500)
def critical(n: int) -> float:
    return float(stats.t.ppf(.975,n-1))

def estimate(values, antithetic=False):
    valid = [float(x) for x in values if x is not None]
    groups = ([mean((a,b)) for a,b in zip(values[::2],values[1::2]) if a is not None and b is not None]
              if antithetic else valid)
    y = mean(groups) if groups else mean(valid) if valid else None
    hw = critical(len(groups))*stdev(groups)/sqrt(len(groups)) if len(groups)>1 else None
    return {"average":y,"half_width":hw,"n":len(valid),"independent_n":len(groups),
            "lower":y-hw if hw is not None else None,"upper":y+hw if hw is not None else None}

def replication_count(values, relative=.02, target=None, antithetic=False):
    e = estimate(values,antithetic)
    width = float(target) if target is not None else abs(e["average"] or 0)*relative
    if width<=0 or e["half_width"] is None:
        return {"required":None,"target":width,"pilot_half_width":e["half_width"]}
    n = e["independent_n"]
    sd = e["half_width"]*sqrt(n)/critical(n)
    low = max(2,ceil((1.95996398454*sd/width)**2))
    high = low
    while critical(high)*sd/sqrt(high)>width:
        high *= 2
    while low<high:
        middle=(low+high)//2
        if critical(middle)*sd/sqrt(middle)>width:
            low=middle+1
        else:
            high=middle
    count=low
    return {"required":count*(2 if antithetic else 1),"target":width,"pilot_half_width":e["half_width"]}

def warmup_analysis(series: dict, key: str = "wip") -> dict:
    times = series["time"]
    mean_values = np.asarray(series[key]["average"])
    n = len(times)
    w = min(9, max(1,n//12))
    radius = w//2
    smooth = np.array([mean_values[max(0,i-radius):min(n,i+radius+1)].mean() for i in range(n)])
    tail = smooth[(2*n)//3:]
    stable = float(np.mean(tail))
    tolerance = max(.05*abs(stable),float(np.std(tail)),.1)
    span = max(3,n//10)
    welch = next((i for i in range(max(0,n-span)) if np.all(np.abs(smooth[i:i+span]-stable)<=tolerance)),None)
    m = n//5
    mser = None
    if m>=6:
        grouped = mean_values[:5*m].reshape(-1,5).mean(axis=1)
        d = min(range(m//2+1),key=lambda i:np.var(grouped[i:])/(m-i))
        mser = times[d*5]
    return {"welch":[[t,float(v)] for t,v in zip(times,smooth)],"welch_cutoff":times[welch] if welch is not None else None,
            "welch_window":2*radius+1,"mser5_cutoff":mser,"metric":key}

def pack_series(raw: list, antithetic: bool) -> dict:
    times = [row["time"] for row in raw[0]]
    keys = [k for k in raw[0][0] if k!="time"]
    array = np.array([[[row[k] for k in keys] for row in s] for s in raw],dtype=float)
    units = (array[:len(array)//2*2:2]+array[1:len(array)//2*2:2])/2 if antithetic and len(array)>=2 else array
    avg = units.mean(axis=0)
    h = critical(len(units))*units.std(axis=0,ddof=1)/sqrt(len(units)) if len(units)>1 else None
    return {"time":times,**{k:{"average":avg[:,i].tolist(),"lower":(avg[:,i]-h[:,i]).tolist() if h is not None else None,
                              "upper":(avg[:,i]+h[:,i]).tolist() if h is not None else None} for i,k in enumerate(keys)}}

def run(settings: dict, animated: bool = False, name: str = "Baseline", stream_salt: str | None = None) -> dict:
    c = config(settings)
    if animated:
        c["replications"] = 1
    totals = defaultdict(lambda:[None]*c["replications"])
    ranges = defaultdict(lambda:[[],[]])
    details,rep_kpis,rawseries,wait_all,cycle_all,batches = [],[],[],[],[],[]
    events,tables,end = [],[],0
    salt = stream_salt if stream_salt is not None else name
    for i in range(c["replications"]):
        r = simulate(c,i,animated,salt)
        for row in r["rows"]:
            key = (row["category"],row["item"],row["stat"])
            totals[key][i] = row["value"]
            for j,col in enumerate(("low","high")):
                if row[col] is not None:
                    ranges[key][j].append(row[col])
            details.append({"replication":i+1,**row})
        rep_kpis.append(r["kpi"])
        rawseries.append(r["series"])
        wait_all.extend(r["waits"])
        cycle_all.extend(r["cycles"])
        batches.extend({"replication":i+1,**b} for b in r["batches"])
        if i==0:
            events,tables,end = r["events"],r["tables"],r["end"]
    overview = []
    for (category,item,stat),values in totals.items():
        valid = [x for x in values if x is not None]
        lo,hi = ranges[(category,item,stat)]
        overview.append(dict(category=category,item=item,stat=stat,**estimate(values,c["antithetic"]),
                             min_average=min(valid,default=None),max_average=max(valid,default=None),
                             min_value=min(lo,default=min(valid,default=None)),max_value=max(hi,default=max(valid,default=None))))
    details.sort(key=lambda row:row["replication"])
    series = pack_series(rawseries,c["antithetic"])
    summary = {key:estimate([r.get(key) for r in rep_kpis],c["antithetic"]) for key in rep_kpis[0]}
    queues = [r for r in overview if r["category"]=="Queue" and r["stat"]=="Number waiting"]
    resources = [r for r in overview if r["category"]=="Resource" and r["stat"]=="Scheduled utilization"]
    busy = max(resources,key=lambda r:r["average"] or 0)
    queue = max(queues,key=lambda r:r["average"] or 0)
    advice=("No positive mean queue was measured." if not queue["average"] else
            f"{queue['item']} reached {queue['max_value']:.0f} waiting at its observed peak.")
    peak=max(queues,key=lambda r:r["max_value"] or 0)
    rate=lambda key:summary[key]["average"]
    findings=[
        {"label":"Mean gross revenue (LBP)","value":rate("Gross revenue (LBP)"),"unit":"per replication"},
        {"label":"Mean gross revenue (USD)","value":rate("Gross revenue (USD)"),"unit":"per replication"},
        {"label":"Mean people arriving","value":rate("People arrived"),"unit":"people / replication"},
        {"label":"Mean people disposed","value":rate("People disposed"),"unit":"people / replication"},
        {"label":"Mean chair loans","value":rate("Chair loans"),"unit":"chairs moved / replication"},
        {"label":"Mean waiting time","value":rate("Average wait"),"unit":"minutes"},
        {"label":"Mean P95 waiting time","value":rate("P95 wait"),"unit":"minutes"},
        {"label":"Waits above target","value":None if rate("Wait above target") is None else rate("Wait above target")*100,"unit":"% of parties"},
        {"label":f"Highest scheduled utilization · {busy['item']}","value":busy["average"]*100,"unit":"%"},
        {"label":f"Largest observed queue · {peak['item']}","value":peak["max_value"],"unit":"parties"},
        {"label":"Mean people unfinished at run end","value":rate("People unfinished"),"unit":"people / replication"},
    ]
    def histogram(xs):
        if not xs:
            return []
        y,x = np.histogram(xs,bins=min(32,max(5,int(sqrt(len(xs))))))
        return [[float(l),float(r),int(n)] for l,r,n in zip(x,x[1:],y)]
    profits=[r["Profit"] for r in rep_kpis]
    replica_waits=[r["Average wait"] for r in rep_kpis if r["Average wait"] is not None]
    risk={"Mean wait above target":sum(x>c["service_target"] for x in replica_waits)/len(replica_waits) if replica_waits else None,
          "Queue wait target (min)":c["service_target"]}
    hist={"Wait (minutes)":histogram(wait_all),"Cycle (minutes)":histogram(cycle_all)}
    if any(c["cost"].values()):
        risk.update({"Profit below zero":sum(x<0 for x in profits)/len(profits),"Profit 5th percentile":float(np.quantile(profits,.05))})
        hist["Profit (USD)"]=histogram(profits)
    return dict(config=c,name=name,stream_salt=salt,run_date=datetime.now(timezone.utc).isoformat(timespec="seconds"),
                duration=horizon(c),end=end,events=events,tables=tables,overview=overview,details=details,
                rep_kpis=rep_kpis,summary=summary,series=series,warmup=warmup_analysis(series),
                histogram=hist,risk=risk,findings=findings,
                batches=batches,batch_ci={k:estimate([b[k] for b in batches]) for k in ("Average wait","WIP","Throughput per hour")} if batches and c["replications"]==1 else {},
                bottleneck={"utilization":busy["item"],"util_value":busy["average"],"queue":queue["item"],"queue_value":queue["average"],"suggestion":advice},
                replication_plan=replication_count([r["Average wait"] for r in rep_kpis],antithetic=c["antithetic"]))

