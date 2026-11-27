"""Replication statistics with exact area integration and explicit observation windows."""
from collections import defaultdict
from math import floor
from statistics import mean
from .config import PROCESS_LABELS, STATION_LABELS
from .receipt_pricing import LBP_PER_USD, MEAN_LBP

def make_row(category: str, item: str, stat: str, value, low=None, high=None) -> dict:
    return dict(category=category,item=item,stat=stat,value=value,low=low,high=high)

class Signals:
    def __init__(self):
        self.values = defaultdict(list)

    def set(self, key, t: float, value: float) -> None:
        series = self.values[key]
        if not series or series[-1][1] != value:
            if series and series[-1][0] == t:
                series[-1] = (t,value)
            else:
                series.append((t,value))

    def get(self, key, t: float):
        from bisect import bisect_right
        series = self.values[key]
        i = bisect_right(series,(t,float("inf")))
        return series[i-1][1] if i else 0

    def describe(self, key, start: float, end: float) -> tuple:
        previous,value = start,self.get(key,start)
        area,low,high = 0.,value,value
        for t,v in self.values[key]:
            if t <= start:
                continue
            if t >= end:
                break
            area += (t-previous)*value
            previous,value = t,v
            low,high = min(low,v),max(high,v)
        return (area+(end-previous)*value)/(end-start),low,high

def time_breakdown(party) -> dict:
    """Combine overlapping kitchen tasks without double-counting wall-clock time."""
    bounds = sorted({party.arrived,party.ended,*[v for a,b,_ in party.intervals for v in (a,b)]})
    totals = dict.fromkeys(("Wait","Value added","Non-value added","Transfer","Other"),0.)
    for a,b in zip(bounds,bounds[1:]):
        if a >= party.ended:
            break
        active = {key for x,y,key in party.intervals if x<=a<y}
        key = next((k for k in ("Value added","Wait","Transfer","Non-value added") if k in active),"Other")
        totals[key] += min(b,party.ended)-a
    return totals

def percentile(values: list, p: float):
    if not values:
        return None
    xs = sorted(values)
    i = (len(xs)-1)*p
    lo = floor(i)
    return xs[lo]+(i-lo)*(xs[min(lo+1,len(xs)-1)]-xs[lo])

def summarize(model, end: float) -> dict:
    c,s = model.c,model.signals
    start,close = c["warmup"],model.close
    operating = close-start
    completed = [p for p in model.parties if p.ended is not None and start <= p.arrived < close]
    admitted = [p for p in model.parties if start <= p.arrived < close]
    out = [p for p in model.parties if p.ended is not None and start <= p.ended <= end]
    included = [p for p in completed if p.reason != "capacity"]
    picked = [p for p in admitted if p.picked]
    lost = [p for p in completed if p.reason != "served"]
    rows = []
    def value(cat,item,key,v,lo=None,hi=None):
        rows.append(make_row(cat,item,key,v,lo,hi))
    def tally(cat,item,key,xs):
        value(cat,item,key,mean(xs) if xs else None,min(xs,default=None),max(xs,default=None))
    def persistent(cat,item,key,signal):
        value(cat,item,key,*s.describe(signal,start,end))

    splits = {"All": lambda p: True,"Dine-in": lambda p: not p.takeout,"Takeaway": lambda p: p.takeout}
    splits.update({f"Group {size}":lambda p,size=int(size):p.size==size for size,weight in c["group_sizes"].items() if weight>0})
    split_times = {p.id:time_breakdown(p) for p in included}
    for label,predicate in splits.items():
        group = [p for p in included if predicate(p)]
        value("Entity",label,"Number in",sum(predicate(p) and p.reason!="capacity" for p in admitted))
        value("Entity",label,"Number out",sum(predicate(p) and p.reason!="capacity" for p in out))
        tally("Entity",label,"Total time",[p.ended-p.arrived for p in group])
        for k in ("Wait","Value added","Other"):
            tally("Entity",label,k,[split_times[p.id][k] for p in group])
        persistent("Entity",label,"WIP",("wip",label))

    for name in model.stations:
        label=STATION_LABELS[name]
        queue=[q for q in model.measures[name] if start<=q[0]<=end]
        tally("Queue",label+".Queue","Waiting time",[q[1] for q in queue])
        persistent("Queue",label+".Queue","Number waiting",("queue",name))
        if name in model.resources:
            persistent("Resource",label,"Instantaneous utilization",("util",name))
            persistent("Resource",label,"Number busy",("busy",name))
            persistent("Resource",label,"Number scheduled",("scheduled",name))
            persistent("Resource",label,"Workers scheduled",("staff",name))
            busy=s.describe(("busy",name),start,end)[0]
            scheduled=s.describe(("scheduled",name),start,end)[0]
            value("Resource",label,"Scheduled utilization",busy/scheduled if scheduled else 0)
            seized=sum(start<=t<=end for t in model.seizes[name])
            value("Resource",label,"Total number seized",seized)
            value("Resource",label,"Seized per hour",seized*60/(end-start))
            if c["cost"]["wage"]:
                wage=model.staff_cost(name,start,end)
                allocated=wage*min(1,busy/scheduled) if scheduled else 0
                value("Resource",label,"Staff cost",wage)
                value("Resource",label,"Busy staff cost",allocated)
                value("Resource",label,"Idle staff cost",wage-allocated)
        if name=="cold":
            continue
        process=PROCESS_LABELS["dining" if name=="seating" else name]
        jobs=[j for j in model.processes[name] if start<=j[0]<=end]
        tally("Process",process,"Total time",[j[1]+j[2] for j in jobs])
        tally("Process",process,"Waiting time",[j[1] for j in jobs])
        tally("Process",process,"Value added time",[j[2] for j in jobs])
        value("Process",process,"Number in",sum(start<=t<=end for t in model.process_in[name]))
        value("Process",process,"Number out",sum(start<=j[0]+j[2]<=end for j in model.processes[name]))
    gaps=[b.arrived-a.arrived for a,b in zip(admitted,admitted[1:])]
    tally("Process","Interarrivals","Interarrival time",gaps)
    value("Process","Interarrivals","Number created",len(admitted))
    disposed=sum(p.reason!="capacity" for p in out)
    value("Process","Dispose customers","Number disposed",disposed)

    waits = [split_times[p.id]["Wait"] for p in included]
    cycles = [p.ended-p.arrived for p in included]
    admitted_inside = [p for p in model.parties if p.reason!="capacity" and p.arrived<close]
    exposure = sum(max(0,min(p.ended if p.ended is not None else end,end)-max(p.arrived,start)) for p in admitted_inside)
    wip = s.describe(("wip","All"),start,end)[0]
    complete_w = mean(cycles) if cycles else 0.
    standard_l = len(included)/(end-start)*complete_w
    table_count = len(model.tables)
    seats = sum(t["seats"] for t in model.tables)
    turns = sum(start <= t <= end for t in model.turns)
    table_use = s.describe("occupied",start,end)[0]
    seat_use = s.describe("seats",start,end)[0]
    staffing = sum(model.staff_cost(n,start,end) for n in model.resources)
    food = sum(start<=t<end for t in model.food_starts)*c["cost"]["food"]
    revenue_lbp = (sum(MEAN_LBP[p.menu] for p in picked) if c["revenue_mode"]=="receipt"
                   else len(picked)*c["cost"]["revenue"]*LBP_PER_USD)
    revenue = revenue_lbp/LBP_PER_USD
    space = (end-start)/60*table_count*c["cost"]["table_hour"]
    loss = len(lost)*c["cost"]["lost_sale"]
    throughput = len(picked)*60/operating
    peak = defaultdict(int)
    for p in picked:
        peak[int(max(0,p.pickup_at-start)//60)] += 1
    peak_bin = max(peak,key=peak.get,default=0)
    kpi = {
        "Average wait": mean(waits) if waits else None,"P90 wait":percentile(waits,.90),"P95 wait":percentile(waits,.95),
        "Mean cycle time":mean(cycles) if cycles else None,"Throughput per hour":throughput,
        "Arrivals per hour":len(admitted)*60/operating,
        "Customers lost":sum(p.size for p in lost),"Lost orders":len(lost),"Orders picked up":len(picked),
        "Number disposed":disposed,"Parties unfinished":len(admitted)-len(completed),"Balked":sum(p.reason=="balked" for p in lost),
        "People arrived":sum(p.size for p in admitted),
        "People disposed":sum(p.size for p in out if p.reason!="capacity"),
        "People unfinished":sum(p.size for p in admitted if p.ended is None),
        "Abandoned":sum(p.reason=="abandoned" for p in lost),"Stockouts":sum(p.reason=="stockout" for p in lost),
        "Capacity refusals":sum(p.reason=="capacity" for p in lost),"Left without eating":sum(p.reason in ("left_unseated","no_table") for p in lost),
        "Remakes":sum(start<=t<end for t in model.remakes),"Wait above target":sum(w>c["service_target"] for w in waits)/len(waits) if waits else None,
        "Table turnover":turns,"Seat turns":sum(start<=t<=end for t in model.seat_turns),
        "Turns per table-hour":turns*60/(table_count*(end-start)) if table_count else None,
        "Table utilization":table_use/table_count if table_count else None,"Seat occupancy":seat_use/seats if seats else None,
        "WIP":wip,"Little Law cohort L":standard_l,"Little Law exposure L":exposure/(end-start),
        "Little Law cohort gap":wip-standard_l,"Little Law balance error":wip-exposure/(end-start),
        "Peak hour start offset":start+60*peak_bin,"Peak hour pickups":peak[peak_bin],
        "Staff cost":staffing,"Food cost":food,"Table cost":space,"Lost-sales cost":loss,
        "Total cost":staffing+food+space+loss,"Revenue":revenue,"Gross revenue (LBP)":revenue_lbp,
        "Gross revenue (USD)":revenue,"Profit":revenue-staffing-food-space-loss,
        "Observed duration":end-start,"Drain time":max(0,end-close)
    }
    for key,v in kpi.items():
        value("User specified","Restaurant",key,v)
    for name in ("served","capacity","balked","abandoned","stockout","left_unseated","no_table"):
        value("User specified","Departure reason",name,sum(p.reason==name for p in completed))
    pickups = model.pickups
    from bisect import bisect_right
    interval = c["sample_interval"]
    times = [i*interval for i in range(int(close/interval)+1)]
    if times[-1] != close:
        times.append(close)
    series = []
    for t in times:
        left = max(start,t-60)
        per_hour = (bisect_right(pickups,t)-bisect_right(pickups,left))*60/(t-left) if t>left else 0
        series.append({"time":t,"wip":s.get(("wip","All"),t),"throughput":per_hour,
                       **{f"queue:{name}":s.get(("queue",name),t) for name in model.stations},
                       **{f"util:{name}":s.get(("util",name),t) for name in model.resources}})
    batches = []
    if c["mode"]=="steady" and c["batch_means"]>=2:
        count = c["batch_means"]
        for i in range(count):
            a = start+(end-start)*i/count
            b = start+(end-start)*(i+1)/count
            cohort = [p for p in included if a<=p.ended<b]
            sl = [split_times[p.id]["Wait"] for p in cohort]
            batches.append({"batch":i+1,"start":a,"end":b,"Average wait":mean(sl) if sl else None,
                            "WIP":s.describe(("wip","All"),a,b)[0],
                            "Throughput per hour":(bisect_right(pickups,b)-bisect_right(pickups,a))*60/(b-a)})
    return {"rows":rows,"kpi":kpi,"series":series,"waits":waits,"cycles":cycles,"batches":batches,
            "end":end,"closing":close,"tables":model.tables,"events":model.log}

