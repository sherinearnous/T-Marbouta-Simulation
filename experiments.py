"""Scenario comparison, sensitivity, constrained search and validation."""
from copy import deepcopy
from itertools import product
from math import sqrt
from statistics import mean,stdev
from scipy import stats
from engine.config import config,dist
from engine.model import simulate
from reports.aggregate import estimate,run

OBJECTIVES = ("Average wait","Throughput per hour","Profit","Total cost","Customers lost","P95 wait")
MAXIMIZE = {"Throughput per hour","Profit"}

def path_set(c:dict,path:str,v):
    keys=path.split(".")
    node=c
    for k in keys[:-1]:
        node=node[k]
    if keys[-1] not in node:
        raise ValueError(f"Unknown control {path}")
    node[keys[-1]]=v

def path_get(c:dict,path:str):
    for k in path.split("."):
        c=c[k]
    return c

def paired(r1,r2,key):
    a,b = r1["config"],r2["config"]
    if not (a["crn"] and b["crn"] and a["seed"]==b["seed"] and a["antithetic"]==b["antithetic"]):
        a_values=[x[key] for x in r1["rep_kpis"]]
        b_values=[x[key] for x in r2["rep_kpis"]]
        if a["antithetic"]:
            a_values=[mean((x,y)) for x,y in zip(a_values[::2],a_values[1::2]) if x is not None and y is not None]
        if b["antithetic"]:
            b_values=[mean((x,y)) for x,y in zip(b_values[::2],b_values[1::2]) if x is not None and y is not None]
        return {"method":"Welch independent samples",**independent(a_values,b_values)}
    diffs=[b[key]-a[key] if a[key] is not None and b[key] is not None else None for a,b in zip(r1["rep_kpis"],r2["rep_kpis"])]
    ans=estimate(diffs,a["antithetic"])
    if ans["half_width"] is None:
        p=None
    elif ans["half_width"]==0:
        p=1. if ans["average"]==0 else 0.
    else:
        from reports.aggregate import critical
        t=ans["average"]*critical(ans["independent_n"])/ans["half_width"]
        p=float(2*stats.t.sf(abs(t),ans["independent_n"]-1))
    return {"method":"Paired t (common random numbers)","p":p,**ans}

def independent(base,sample):
    a=[float(x) for x in base if x is not None]
    b=[float(x) for x in sample if x is not None]
    delta=mean(b)-mean(a) if a and b else None
    if min(len(a),len(b))<2:
        return dict(average=delta,half_width=None,lower=None,upper=None,p=None,n=min(len(a),len(b)))
    v1=stdev(a)**2/len(a)
    v2=stdev(b)**2/len(b)
    if v1+v2==0:
        h,p=0.,float(delta==0)
    else:
        df=(v1+v2)**2/(v1*v1/(len(a)-1)+v2*v2/(len(b)-1))
        se=sqrt(v1+v2)
        h=float(stats.t.ppf(.975,df)*se)
        p=float(2*stats.t.sf(abs(delta/se),df))
    return dict(average=delta,half_width=h,lower=delta-h,upper=delta+h,p=p,n=min(len(a),len(b)))

def controls(c):
    return {"Cashiers":c["capacity"]["cashier"],"Hot station staff":sum(c["capacity"][n] for n in ("grill","fryer","assembly")),
            "Cold station staff":c["capacity"]["cold"],"Drink station staff":c["capacity"]["drink"],
            "Tables":sum(sum(area.values()) for area in c["tables"].values()),
            "Demand":c["arrival_multiplier"],"Replications":c["replications"]}

def compare(results:list,objective:str="Average wait") -> dict:
    if not results or objective not in OBJECTIVES:
        raise ValueError("Choose at least one scenario and a valid objective.")
    baseline=results[0]
    rows=[]
    for i,r in enumerate(results):
        rows.append(dict(name=r["name"],controls=controls(r["config"]),responses={k:r["summary"][k] for k in OBJECTIVES},
                         delta={k:paired(baseline,r,k) for k in OBJECTIVES} if i else {},
                         delta_report=[{"category":x["category"],"item":x["item"],"stat":x["stat"],"baseline":old["average"],
                             "scenario":x["average"],"delta":x["average"]-old["average"]}
                             for x in r["overview"] for old in [next((m for m in baseline["overview"]
                                if (m["category"],m["item"],m["stat"])==(x["category"],x["item"],x["stat"])),None)]
                             if old and x["average"] is not None and old["average"] is not None] if i else []))
    eligible=[i for i,x in enumerate(rows) if x["responses"][objective]["average"] is not None]
    best=min(eligible,key=lambda i:rows[i]["responses"][objective]["average"]*(-1 if objective in MAXIMIZE else 1),default=None)
    return {"baseline":baseline["name"],"objective":objective,"rows":rows,"best":best}

def sensitivity(settings:dict,controls_to_vary:list,objective:str) -> dict:
    if objective not in OBJECTIVES or not 1<=len(controls_to_vary)<=8:
        raise ValueError("Choose one to eight valid controls and a supported objective.")
    c=config(settings)
    base=run(c,name="Sensitivity baseline")
    rows=[]
    for item in controls_to_vary:
        path,low,high=item["path"],item["low"],item["high"]
        points=[]
        for v in (low,high):
            alternative=deepcopy(c)
            path_set(alternative,path,v)
            r=run(alternative,name=f"{path}={v}")
            points.append({"value":v,"outcome":r["summary"][objective],**paired(base,r,objective)})
        rows.append({"path":path,"base":path_get(c,path),"low":points[0],"high":points[1]})
    rows.sort(key=lambda row:abs((row["high"]["average"] or 0)-(row["low"]["average"] or 0)),reverse=True)
    return {"objective":objective,"baseline":base["summary"][objective],"rows":rows}

def optimize(settings:dict,grid:dict,objective:str,wait_limit:float) -> dict:
    c=config(settings)
    if objective not in OBJECTIVES or not grid or any(not v for v in grid.values()):
        raise ValueError("Specify nonempty candidate values and a supported objective.")
    from math import prod
    if prod(map(len,grid.values()))>81:
        raise ValueError("Grid search supports at most 81 combinations.")
    if objective in MAXIMIZE:
        sign=-1
    else:
        sign=1
    rows=[]
    for values in product(*grid.values()):
        variant=deepcopy(c)
        inputs=dict(zip(grid,values))
        for path,v in inputs.items():
            path_set(variant,path,v)
        r=run(variant,name=str(inputs))
        wait=r["summary"]["Average wait"]["average"]
        value=r["summary"][objective]["average"]
        rows.append({"inputs":inputs,"feasible":wait is not None and wait<=wait_limit,"wait":wait,
                     "objective":value,"estimate":r["summary"][objective],"config":variant})
    rows.sort(key=lambda r:(not r["feasible"],sign*r["objective"] if r["objective"] is not None else float("inf")))
    return {"objective":objective,"wait_limit":wait_limit,"rows":rows,"best":next((i for i,r in enumerate(rows) if r["feasible"] and r["objective"] is not None),None)}

def verify() -> dict:
    c=config({"start":"10:00","end":"10:11","takeaway_enabled":True,"takeaway_share":1,"menu":{"cold":1},
              "distributions":{"arrival":dist("fixed",2),"cashier":dist("fixed",3)}})
    r=simulate(c,trace=True)
    k=r["kpi"]
    checks=[("Picked up",k["Orders picked up"],5),("Mean wait",k["Average wait"],2),("Elapsed with drain",r["end"],17),
            ("Little's Law exposure error",k["Little Law balance error"],0)]
    return {"checks":[dict(test=label,observed=value,expected=expected,passed=abs(value-expected)<1e-9)
                      for label,value,expected in checks]}

def validation(result:dict,observations:dict,source:str) -> dict:
    """Compare independent observed window means with simulated replication means."""
    keys={"Arrival rate":"Arrivals per hour","Average wait":"Average wait","Cycle time":"Mean cycle time",
          "Throughput":"Throughput per hour"}
    processes={"Interarrivals":"Interarrivals","Payment at cashier":"Payment at cashier","Grill prep":"Grill prep",
               "Fry prep":"Fry prep","Assembly / toasting prep":"Assembly / toasting prep","Drink prep":"Drink prep","Dining":"Dining"}
    rows=[]
    for key in [*keys,*processes]:
        real=observations.get(key,[])
        if key in keys:
            sims=[r[keys[key]] for r in result["rep_kpis"]]
        else:
            name=processes[key]
            metric="Interarrival time" if key=="Interarrivals" else "Value added time"
            sims=[j["value"] for j in result["details"] if j["category"]=="Process" and j["item"]==name and j["stat"]==metric]
        anti=result["config"]["antithetic"]
        inference=[mean((a,b)) for a,b in zip(sims[::2],sims[1::2]) if a is not None and b is not None] if anti else sims
        numeric_inference=[x for x in inference if x is not None]
        delta=independent(real,numeric_inference) if source=="measured" else {"average":mean(numeric_inference)-mean(real) if numeric_inference and real else None,
                    "half_width":None,"lower":None,"upper":None,"p":None}
        rows.append({"metric":key,"source":source,"observed":estimate(real),"simulated":estimate(sims,anti),
                     "difference":delta,"method":"Welch t on independent window means" if source=="measured" else "Descriptive timing-reference check"})
    return {"rows":rows,"verification":verify(),"measured":source=="measured" and bool(observations)}

