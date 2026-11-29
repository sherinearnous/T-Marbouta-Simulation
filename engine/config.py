"""Configuration for the six-resource T-Marbouta model."""
from copy import deepcopy
from math import isfinite
from .receipt_pricing import RECEIPT_MENU

STATIONS = ("cashier", "grill", "fryer", "assembly", "cold", "drink")
PROCESSES = ("arrival", "cashier", "grill", "fryer", "assembly", "cold", "drink", "dining")
PROCESS_LABELS = {"arrival":"Interarrivals", "cashier":"Payment at cashier", "grill":"Grill prep",
                  "fryer":"Fry prep", "assembly":"Assembly / toasting prep", "cold":"Cold Station prep", "drink":"Drink prep", "dining":"Dining"}
STATION_LABELS = {"cashier":"Cashier", "grill":"Grill", "fryer":"Fryer", "assembly":"Assembly / Toasting",
                  "cold":"Cold Station", "drink":"Drink Station", "seating":"Dining"}
ROUTES = {"mixed":("grill","fryer","assembly","cold","drink"), "sandwich":("grill","assembly"),
          "platter":("grill","fryer","assembly"), "manakish":("assembly",),
          "cold":("cold",), "drinks":("drink",), "fries":("fryer",),
          "hot_cold":("grill","fryer","assembly","cold"),
          "hot_drink":("grill","fryer","assembly","drink"), "cold_drink":("cold","drink")}
FAMILIES = {"fixed":1,"normal":2,"lognormal":2,"exponential":1,"gamma":2,"weibull":2,"erlang":2,
            "beta":2,"triangular":3,"uniform":2,"poisson":1,"geometric":1,"negative_binomial":2}
TIME_FACTORS = {"seconds":60, "minutes":1, "hours":1/60}
MAX_GROUP_SIZE = 12

def dist(family: str, *args: float) -> dict:
    return {"family":family,"args":list(args)}

DEFAULT = {
    "project":"T-Marbouta Restaurant","analyst":"INDE 504","revision":"3.1",
    "start":"08:00","end":"19:00","mode":"terminating","warmup":0,
    "input_basis":"User-entered model inputs",
    "replications":30,"seed":504,"crn":True,"antithetic":False,"batch_means":0,
    "display_unit":"minutes","base_unit":"minutes","sample_interval":5,"arrival_multiplier":1,
    "rush_enabled":False,"arrival_rates":[],
    "surge_enabled":False,"surge":[420,480,1.5],
    "capacity":dict.fromkeys(STATIONS,1),
    "orders_per_worker":dict.fromkeys(STATIONS,1)|{"grill":3,"fryer":6,"assembly":3},
    "schedule":{},"failures_enabled":False,"failures":{},
    "tables":{"indoor":{"2":2,"4":4,"6":0},"outdoor":{"2":6,"4":13,"6":6}},
    "indoor_share":20/120,"seat_spacing":0,"occupancy_limit":0,"chair_borrowing":True,
    "discipline":"fifo","balking_enabled":False,"balk_threshold":12,"reneging_enabled":False,"patience":12,
    "takeaway_enabled":False,"takeaway_share":0,"menu":RECEIPT_MENU,
    "revenue_mode":"receipt","group_sizes":{"1":1},
    "remake_enabled":False,"remake_probability":0,"stockout_enabled":False,"stockout_probability":0,
    "leave_enabled":False,"leave_probability":0,"service_target":5,
    "cost":{"wage":0,"food":0,"revenue":0,"table_hour":0,"lost_sale":0},
    "distributions":dict.fromkeys(PROCESSES),
}

def clock(value: str) -> int:
    h,m=map(int,value.split(":"))
    if not 0<=h<24 or not 0<=m<60:
        raise ValueError("Clock times must use HH:MM.")
    return 60*h+m

def horizon(c: dict) -> int:
    return (clock(c["end"])-clock(c["start"]))%1440 or 1440

def merge(base: dict, updates: dict) -> dict:
    result=deepcopy(base)
    for key,value in updates.items():
        result[key]=(merge(result[key],value) if isinstance(value,dict) and isinstance(result.get(key),dict)
                     and key not in {"menu","group_sizes"} and "family" not in value else deepcopy(value))
    return result

def validate_dist(d: dict) -> None:
    f=d["family"]
    p=d.get("args",[])
    if f.startswith("empirical"):
        v=d.get("values",[])
        w=d.get("weights",[1]*len(v))
        if f not in {"empirical_discrete","empirical_continuous"} or not v or len(v)!=len(w) or not all(isfinite(a) and a>=0 for a in [*v,*w]) or not sum(w)>0:
            raise ValueError("Empirical distributions need values and nonnegative weights of positive total.")
        return
    if f not in FAMILIES or len(p)!=FAMILIES[f] or any(not isinstance(x,(float,int)) or not isfinite(x) for x in p):
        raise ValueError(f"Invalid parameters for {f}.")
    if not isfinite(d.get("loc",0)) or not isfinite(d.get("scale",1)) or d.get("scale",1)<=0:
        raise ValueError("Enter a finite location and positive scale.")
    if f=="fixed" and p[0]<0:
        raise ValueError("Fixed durations must be nonnegative.")
    if f in {"normal","lognormal"} and p[1]<=0 or f in {"exponential","gamma","erlang","weibull","beta","poisson","negative_binomial"} and min(p)<=0:
        raise ValueError(f"Positive distribution parameters required for {f}.")
    if f=="erlang" and int(p[0])!=p[0] or f=="geometric" and not 0<p[0]<=1 or f=="negative_binomial" and not 0<p[1]<=1:
        raise ValueError(f"Invalid shape or probability for {f}.")
    if f=="uniform" and p[0]>=p[1] or f=="triangular" and (not p[0]<=p[1]<=p[2] or p[0]==p[2]):
        raise ValueError(f"Parameters must be ordered for {f}.")

def input_number(value, label: str) -> float | int:
    """Accept numeric entries from JSON fields and identify invalid values."""
    if isinstance(value,str):
        try:
            value=float(value)
        except ValueError:
            pass
    if type(value) not in (int,float) or not isfinite(value):
        raise ValueError(f"{label} must be a finite number. Received {value!r}.")
    return value

def input_row(values, label: str, size: int | None=None) -> list:
    if not isinstance(values,(list,tuple)) or (size is not None and len(values)!=size):
        expected=f"{size} numbers" if size is not None else "numbers"
        raise ValueError(f"{label} must be a list of {expected}.")
    return [input_number(value,f"{label}, value {i}") for i,value in enumerate(values,1)]

def input_rows(values, label: str) -> list:
    if not isinstance(values,(list,tuple)):
        raise ValueError(f"{label} must be a list of two-number rows.")
    return [input_row(row,f"{label}, row {i}",2) for i,row in enumerate(values,1)]

def normalize_numbers(c: dict) -> None:
    for key,default in DEFAULT.items():
        if type(default) in (int,float):
            c[key]=input_number(c[key],key.replace("_"," ").capitalize())
    for key,label in (("capacity","Worker count"),("orders_per_worker","Orders per worker"),("menu","Menu weight"),
                      ("group_sizes","Arrival group weight"),("cost","Cost")):
        c[key]={name:input_number(value,f"{label} for {STATION_LABELS.get(name,name)}")
                for name,value in c[key].items()}
    for area,counts in c["tables"].items():
        if not isinstance(counts,dict):
            raise ValueError(f"{area.capitalize()} tables must specify a count for each seat size.")
        c["tables"][area]={size:input_number(count,f"{area.capitalize()} {size}-seat table count")
                           for size,count in counts.items()}
    c["surge"]=input_row(c["surge"],"Surge window",3)
    c["arrival_rates"]=input_rows(c["arrival_rates"],"Arrival rates")
    for name,shifts in c["schedule"].items():
        c["schedule"][name]=input_rows(shifts,f"{STATION_LABELS[name]} shift schedule")
    for name,means in c["failures"].items():
        c["failures"][name]=input_row(means,f"{STATION_LABELS[name]} failure and repair means",2)
    for key,d in c["distributions"].items():
        if d is None:
            continue
        label=PROCESS_LABELS[key]
        if not isinstance(d,dict) or not isinstance(d.get("family"),str):
            raise ValueError(f"{label} must specify a distribution family.")
        for name in ("args","values","weights"):
            if name in d:
                d[name]=input_row(d[name],f"{label} distribution {name}")
        for name in ("loc","scale"):
            if name in d:
                d[name]=input_number(d[name],f"{label} distribution {name}")
        try:
            validate_dist(d)
        except ValueError as exc:
            raise ValueError(f"{label}: {exc}") from exc

def config(updates: dict | None=None, require_inputs: bool=False) -> dict:
    updates=updates or {}
    c=merge(DEFAULT,{k:v for k,v in updates.items() if k in DEFAULT})
    c["revision"]=DEFAULT["revision"]
    for key,label in (("capacity","Worker counts"),("orders_per_worker","Orders per worker"),
                      ("schedule","Workers scheduled by station"),("failures","Mean time to failure & repair"),
                      ("distributions","Distributions"),("tables","Tables"),("menu","Menu weights"),
                      ("group_sizes","Arrival group mix"),("cost","Costs")):
        if not isinstance(c[key],dict):
            raise ValueError(f"{label} must be entered as a JSON object using curly braces.")
    for kind,allowed in (("capacity",STATIONS),("orders_per_worker",STATIONS),("schedule",STATIONS),("failures",STATIONS),("distributions",PROCESSES)):
        c[kind]={k:v for k,v in c[kind].items() if k in allowed}
    normalize_numbers(c)
    if not isinstance(c["chair_borrowing"],bool):
        raise ValueError("Borrow chairs from nearby tables must be on or off.")
    group_sizes=c["group_sizes"]
    if set(group_sizes)-{str(size) for size in range(1,MAX_GROUP_SIZE+1)}:
        raise ValueError(f"Arrival groups must have between 1 and {MAX_GROUP_SIZE} people.")
    if any(weight<0 for weight in group_sizes.values()) or not 0<sum(group_sizes.values())<float("inf"):
        raise ValueError("Arrival group weights must be nonnegative and have a positive, finite total.")
    c["group_sizes"]={size:group_sizes[size] for size in sorted(group_sizes,key=int)}
    if "revenue_mode" not in updates and "cost" in updates and c["cost"]["revenue"]>0:
        c["revenue_mode"]="flat"
    if c["mode"] not in {"steady","terminating"} or c["discipline"] not in {"fifo","smallest","takeaway"}:
        raise ValueError("Invalid simulation mode or discipline.")
    if c["display_unit"] not in TIME_FACTORS or c["base_unit"] not in TIME_FACTORS:
        raise ValueError("Choose seconds, minutes or hours for display and report units.")
    if not 1<=c["replications"]<=2000 or not 0<=c["warmup"]<horizon(c) or not 0<=c["seed"]<2**32:
        raise ValueError("Choose 1–2000 replications, a valid warm-up, and a 32-bit seed.")
    for k in ("replications","seed","batch_means","balk_threshold","occupancy_limit","seat_spacing"):
        if int(c[k])!=c[k] or c[k]<0:
            raise ValueError(f"{k} must be a nonnegative integer.")
        c[k]=int(c[k])
    if not all(isfinite(c[k]) and c[k]>0 for k in ("sample_interval","arrival_multiplier","service_target")) or c["sample_interval"]<.1:
        raise ValueError("Intervals and multipliers must be positive. Minimum sample interval is 0.1 minute.")
    if not isfinite(c["patience"]) or c["patience"]<0:
        raise ValueError("Patience must be nonnegative.")
    for key in ("indoor_share","takeaway_share","remake_probability","stockout_probability","leave_probability"):
        if not 0<=c[key]<=1:
            raise ValueError(f"{key} must be between 0 and 1.")
    if c["revenue_mode"] not in {"receipt","flat"}:
        raise ValueError("Choose receipt-based revenue or a fixed USD price per order.")
    for name in STATIONS:
        value=c["capacity"][name]
        if int(value)!=value or not 1<=value<=100:
            raise ValueError(f"Choose 1 to 100 workers for {STATION_LABELS[name]}.")
        c["capacity"][name]=int(value)
        slots=c["orders_per_worker"][name]
        if int(slots)!=slots or not 1<=slots<=100:
            raise ValueError(f"Orders per worker for {STATION_LABELS[name]} must be a whole number from 1 to 100.")
        c["orders_per_worker"][name]=int(slots)
        for t,n in c["schedule"].get(name,[]):
            if not isfinite(t) or t<0 or not 0<=n<=100 or int(n)!=n:
                raise ValueError(f"Invalid shift on {name}.")
        if name in c["failures"]:
            pair=c["failures"][name]
            if len(pair)!=2 or any(not isfinite(x) or x<=0 for x in pair):
                raise ValueError(f"Invalid failure/repair means for {name}.")
    for area in c["tables"].values():
        if any(int(k)<1 or int(v)!=v or not 0<=v<=250 for k,v in area.items()):
            raise ValueError("Table sizes must be positive and counts in [0, 250].")
        for size,count in area.items():
            area[size]=int(count)
    if not c["menu"] or set(c["menu"])-set(ROUTES) or not all(isfinite(v) and v>=0 for v in c["menu"].values()) or not sum(c["menu"].values())>0:
        raise ValueError("Menu routing weights must have a positive total.")
    if any(not isfinite(v) or v<0 for v in c["cost"].values()):
        raise ValueError("Costs must be nonnegative.")
    rates=c["arrival_rates"]
    if (c["rush_enabled"] and not rates) or rates and (
        rates[0][0]!=0 or any(not all(map(isfinite,row)) or row[1]<0 for row in rates)
        or any(a[0]>=b[0] for a,b in zip(rates,rates[1:]))
    ):
        raise ValueError("Arrival rates must start at minute zero and have increasing offsets and nonnegative rates.")
    a,b,m=c["surge"]
    if not all(map(isfinite,(a,b,m))) or not 0<=a<b or m<=0:
        raise ValueError("Invalid special-event surge.")
    arrival=c["distributions"]["arrival"]
    if not c["rush_enabled"] and arrival and arrival["family"]=="fixed" and arrival["args"][0]<=0:
        raise ValueError("Fixed interarrivals must be greater than zero.")
    if require_inputs:
        needed={"cashier"}
        if not c["rush_enabled"]:
            needed.add("arrival")
        if not c["takeaway_enabled"] or c["takeaway_share"]<1:
            needed.add("dining")
        needed.update(k for route,w in c["menu"].items() if w>0 for k in ROUTES[route] if k!="cold")
        missing=[PROCESS_LABELS[k] for k in PROCESSES if k in needed and c["distributions"][k] is None]
        if missing:
            raise ValueError("Enter or apply model inputs for: "+", ".join(missing)+".")
    return c

