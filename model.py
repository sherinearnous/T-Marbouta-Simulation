"""Restaurant DES, including fork/join preparation and table allocation."""
from collections import Counter, defaultdict
from math import inf, log1p
from .calendar import Calendar, Party, Request, Resource
from .config import ROUTES, STATIONS, config, horizon
from .metrics import Signals, summarize, time_breakdown
from .randoms import Streams, positive_sample, weighted

class Restaurant:
    def __init__(self, settings: dict, replication: int = 0, trace: bool = False, salt: str = ""):
        self.c = config(settings, require_inputs=True)
        c = self.c
        self.group_sizes=([int(size) for size in c["group_sizes"]],list(c["group_sizes"].values()))
        self.close = horizon(c)
        self.calendar = Calendar()
        self.random = Streams(c["seed"],replication,c["antithetic"],"" if c["crn"] else salt)
        self.trace = trace
        self.log = []
        self.signals = Signals()
        self.parties = []
        self.wip = Counter()
        self.inside = self.occupied = self.seats = self.throughput = 0
        self.wait_total = self.completed = 0
        self.measures,self.seizes,self.process_in,self.processes = (defaultdict(list) for _ in range(4))
        self.turns,self.seat_turns,self.food_starts,self.remakes,self.pickups = [],[],[],[],[]
        self.tables = []
        self.table_seats = {}
        for area,counts in c["tables"].items():
            for size,count in sorted(counts.items(),key=lambda p:int(p[0])):
                for _ in range(count):
                    table=dict(id=len(self.tables)+1,area=area,seats=int(size),state="free")
                    self.tables.append(table)
                    self.table_seats[table["id"]]={}
        self.resources = {name:Resource(name,c["capacity"][name],c["orders_per_worker"][name]) for name in STATIONS}
        self.stations = {**self.resources,"seating":Resource("seating",sum(self.usable(t) for t in self.tables))}
        for name in self.stations:
            self.resource_state(name)
            schedule = dict(sorted(c["schedule"].get(name,[])))
            for time,capacity in schedule.items():
                if time<self.close:
                    self.calendar.at(time,self.change_capacity,name,capacity)
            if c["failures_enabled"] and name in c["failures"]:
                self.schedule_failure(name,0,False)
        if c["mode"]=="terminating":
            self.calendar.at(self.close,self.draining)
        self.schedule_arrival(1,0)

    @property
    def now(self) -> float:
        return self.calendar.now

    def emit(self, event: str, station: str, p: Party | None = None, **detail) -> None:
        if self.trace:
            row = dict(time=self.now,entity_id=p.id if p else None,event=event,station=station,**detail)
            if p:
                row.update(size=p.size,kind=p.kind)
            self.log.append(row)

    def draw(self, key: str, i: int, draw: int = 0) -> float:
        return positive_sample(self.c["distributions"][key],self.random.uniform(key,i,draw))

    def resource_state(self, name: str) -> None:
        r,s,t = self.stations[name],self.signals,self.now
        slots=r.scheduled*r.orders_per_worker
        for key,value in (("queue",len(r.queue)),("busy",r.busy),("scheduled",slots),("staff",r.scheduled),
                          ("util",r.busy/r.available if r.available else 0)):
            s.set((key,name),t,value)
        staff={"staff":r.scheduled} if name in self.resources else {}
        self.emit("resource" if staff else "seating_state",name,busy=r.busy,scheduled=slots,
                  available=r.available,queue=len(r.queue),**staff,
                  people=sum(r.active.values())+sum(q.party.size for q in r.queue),
                  average_wait=r.wait_total/r.wait_count if r.wait_count else None,wait_count=r.wait_count)

    def system_state(self, p: Party | None = None, delta: int = 0) -> None:
        if p and delta:
            for k in ("All",p.kind,f"Group {p.size}"):
                self.wip[k] += delta
                self.signals.set(("wip",k),self.now,self.wip[k])
        self.signals.set("occupied",self.now,self.occupied)
        self.signals.set("seats",self.now,self.seats)
        from bisect import bisect_right
        hour_pickups = len(self.pickups)-bisect_right(self.pickups,self.now-60)
        self.emit("system","restaurant",wip=self.wip["All"],persons=self.inside,
                  occupied=self.occupied,seats=self.seats,throughput=self.throughput,
                  throughput_last_hour=hour_pickups,
                  average_wait=self.wait_total/self.completed if self.completed else None)

    def change_capacity(self, name: str, capacity: int) -> None:
        self.resources[name].scheduled = capacity
        self.resource_state(name)
        self.dispatch(name)

    def draining(self) -> None:
        self.emit("closing","restaurant")
        for name,r in self.resources.items():
            r.down = 0
            if not r.scheduled and name!="seating":
                r.scheduled = self.c["capacity"][name]
            self.resource_state(name)
            self.dispatch(name)

    def schedule_failure(self, name: str, n: int, repairing: bool) -> None:
        u = self.random.uniform(f"failure:{name}",n,int(repairing))
        duration = -self.c["failures"][name][int(repairing)]*log1p(-u)
        if self.now+duration < self.close:
            self.calendar.after(duration,self.toggle_failure,name,n,repairing)

    def toggle_failure(self, name: str, n: int, repairing: bool) -> None:
        self.resources[name].down = 0 if repairing else 1
        self.emit("repair" if repairing else "failure",name)
        self.resource_state(name)
        self.dispatch(name)
        self.schedule_failure(name,n+int(repairing),not repairing)

    def schedule_arrival(self, i: int, after: float) -> None:
        c = self.c
        u = self.random.uniform("arrival",i)
        surge = c["surge"] if c["surge_enabled"] else (inf,inf,1)
        a,b,m = surge
        if c["rush_enabled"]:
            points = sorted({after,self.close,*[row[0] for row in c["arrival_rates"] if after<row[0]<self.close],
                             *[t for t in (a,b) if after<t<self.close]})
            budget = -log1p(-u)
            for left,right in zip(points,points[1:]):
                rate = next(r for t,r in reversed(c["arrival_rates"]) if t<=left)/60*c["arrival_multiplier"]
                rate *= m if a<=left<b else 1
                if rate and budget < (right-left)*rate:
                    self.calendar.at(left+budget/rate,self.arrive,i)
                    return
                budget -= (right-left)*rate
        else:
            budget = max(1e-4,positive_sample(c["distributions"]["arrival"],u))/c["arrival_multiplier"]
            left = after
            for right in sorted({self.close,*[t for t in (a,b) if after<t<self.close]}):
                factor = m if a<=left<b else 1
                if budget < (right-left)*factor:
                    self.calendar.at(left+budget/factor,self.arrive,i)
                    return
                budget -= (right-left)*factor
                left = right

    def arrive(self, i: int) -> None:
        self.schedule_arrival(i+1,self.now)
        c = self.c
        u = lambda key: self.random.uniform(key,i)
        menu=weighted(u("menu"),list(c["menu"]),list(c["menu"].values()))
        pattern=ROUTES[menu]
        size=weighted(u("group_size"),*self.group_sizes)
        p=Party(i,self.now,size,c["takeaway_enabled"] and u("takeaway")<c["takeaway_share"],menu,
                u("area")<c["indoor_share"],recipe=pattern)
        self.parties.append(p)
        meal=[name for name,match in (("hot",any(k in pattern for k in ("grill","fryer","assembly"))),
              ("cold","cold" in pattern),("drink","drink" in pattern)) if match]
        self.emit("arrival","entrance",p,menu=menu,meal=meal)
        if c["occupancy_limit"] and self.inside+p.size>c["occupancy_limit"]:
            self.depart(p,"capacity",outside=True)
            return
        self.inside+=p.size
        self.system_state(p,1)
        self.request(p,"cashier",self.draw("cashier",i),lambda:self.prepare(p),True)

    def priority(self, name: str, q: Request) -> tuple:
        rule = self.c["discipline"]
        return (q.party.size if rule=="smallest" else int(not q.party.takeout) if rule=="takeaway" else 0,q.queued,q.party.id)

    def eligible_table(self, p: Party) -> dict | None:
        preferred = "indoor" if p.indoor else "outdoor"
        suitable = [t for t in self.tables if self.usable(t)-len(self.table_seats[t["id"]])>=p.size]
        return min(suitable,key=lambda t:(t["area"]!=preferred,t["id"]),default=None)

    def usable(self, table: dict) -> int:
        return max(1,table["seats"]-self.c["seat_spacing"])

    def request(self, p: Party, name: str, duration: float, done, patience: bool = False) -> None:
        r,c = self.stations[name],self.c
        has_slot = self.eligible_table(p) is not None if name=="seating" else r.busy<r.available
        if patience and not has_slot and c["balking_enabled"] and len(r.queue)>=c["balk_threshold"]:
            self.depart(p,"balked")
            return
        q = Request(p,name,self.now,duration,done,patience)
        r.queue.append(q)
        self.process_in[name].append(self.now)
        self.emit("queue",name,p,position=len(r.queue)-1,priority=self.priority(name,q)[0])
        self.resource_state(name)
        self.dispatch(name)
        if q.pending and patience and c["reneging_enabled"]:
            self.calendar.after(c["patience"],self.abandon,q)

    def abandon(self, q: Request) -> None:
        if q.pending:
            r = self.stations[q.process]
            q.pending = False
            r.queue.remove(q)
            elapsed=self.now-q.queued
            self.measures[q.process].append((self.now,elapsed))
            r.wait_total+=elapsed
            r.wait_count+=1
            q.party.intervals.append((q.queued,self.now,"Wait"))
            self.emit("renege",q.process,q.party)
            self.resource_state(q.process)
            self.depart(q.party,"abandoned")
            self.dispatch(q.process)

    def dispatch(self, name: str) -> None:
        r = self.stations[name]
        while r.queue and (name=="seating" or r.busy<r.available):
            q = None
            for candidate in sorted(r.queue,key=lambda req:self.priority(name,req)):
                table = self.eligible_table(candidate.party) if name=="seating" else candidate.table
                if name!="seating" or table:
                    q = candidate
                    q.table = table
                    break
            if q is None:
                break
            p = q.party
            q.pending = False
            r.queue.remove(q)
            r.busy += p.size if name=="seating" else 1
            r.active[p.id]=p.size
            wait = self.now-q.queued
            r.wait_total+=wait
            r.wait_count+=1
            self.measures[name].append((self.now,wait))
            self.seizes[name].append(self.now)
            p.intervals.append((q.queued,self.now,"Wait"))
            p.intervals.append((self.now,self.now+q.duration,"Value added"))
            if name=="seating":
                table=q.table
                taken=self.table_seats[table["id"]]
                self.occupied += not taken
                self.seats += p.size
                seats=[i for i in range(self.usable(table)) if i not in taken][:p.size]
                taken.update(dict.fromkeys(seats,p.id))
                self.emit("start",name,p,duration=q.duration,table=table["id"],seat_indices=seats)
                self.set_table(table,p)
                self.system_state()
            else:
                self.emit("start",name,p,duration=q.duration,table=None)
            self.resource_state(name)
            self.calendar.after(q.duration,self.finish,q,self.now,wait)

    def finish(self, q: Request, began: float, wait: float) -> None:
        name,p = q.process,q.party
        self.stations[name].busy -= p.size if name=="seating" else 1
        self.stations[name].active.pop(p.id,None)
        self.processes[name].append((began,wait,q.duration))
        self.emit("end",name,p,table=q.table["id"] if q.table else None)
        self.resource_state(name)
        q.done(q.table) if name=="seating" else q.done()
        self.dispatch(name)

    def prepare(self, p: Party, attempt: int = 0) -> None:
        c = self.c
        if not attempt and c["stockout_enabled"] and self.random.uniform("stockout",p.id)<c["stockout_probability"]:
            self.depart(p,"stockout")
            return
        tasks=p.recipe
        food = tuple(t for t in tasks if t!="drink")
        self.food_starts.append(self.now)
        self.emit("food_wait","pickup",p)
        remaining = set(food)
        def ready():
            if "drink" in tasks:
                self.request(p,"drink",self.draw("drink",p.id,attempt),pickup)
            else:
                pickup()
        def pickup():
            if not attempt and c["remake_enabled"] and self.random.uniform("remake",p.id)<c["remake_probability"]:
                self.remakes.append(self.now)
                self.emit("remake","kitchen",p)
                self.prepare(p,1)
            else:
                self.picked(p)
        def task_done(task):
            if task=="cold":
                self.emit("cold_ready","cold",p,menu=p.menu)
            remaining.remove(task)
            if not remaining:
                ready()
        for task in food:
            duration=0. if task=="cold" else self.draw(task,p.id,attempt)
            self.request(p,task,duration,lambda task=task: task_done(task))
        if not food:
            ready()

    def picked(self, p: Party) -> None:
        p.picked,p.pickup_at = True,self.now
        self.pickups.append(self.now)
        self.throughput += 1
        stops=["drink"] if "drink" in p.recipe else []
        hot_stations=[task for task in p.recipe if task in ("grill","fryer","assembly")]
        if hot_stations:
            stops.append(hot_stations[-1] if self.random.uniform("counter_handoff",p.id)<.5 else "pickup")
        if "cold" in p.recipe:
            stops.append("cold")
        self.emit("picked_up",stops[-1],p,stops=stops)
        self.system_state()
        if p.takeout:
            self.depart(p,"served")
        elif self.c["leave_enabled"] and self.random.uniform("leave_unseated",p.id)<self.c["leave_probability"]:
            self.depart(p,"left_unseated")
        else:
            self.seek_table(p)

    def seek_table(self, p: Party) -> None:
        if not any(self.usable(t)>=p.size for t in self.tables):
            self.depart(p,"no_table")
            return
        duration=self.draw("dining",p.id)
        self.request(p,"seating",duration,lambda t:self.finish_dining(p,t),True)

    def set_table(self, t: dict, p: Party) -> None:
        occupied=len(self.table_seats[t["id"]])
        state="occupied" if occupied else "free"
        self.emit("table","seating",p,table=t["id"],state=state,occupied_seats=occupied)

    def finish_dining(self, p: Party, t: dict) -> None:
        taken=self.table_seats[t["id"]]
        for seat in [i for i,guest in taken.items() if guest==p.id]:
            del taken[seat]
        self.seat_turns.extend([self.now]*p.size)
        if not taken:
            self.turns.append(self.now)
            self.occupied -= 1
        self.seats -= p.size
        self.system_state()
        self.set_table(t,p)
        self.depart(p,"served")

    def depart(self, p: Party, reason: str, outside: bool = False) -> None:
        p.ended,p.reason = self.now,reason
        self.emit("departure","dispose",p,reason=reason)
        if not outside:
            self.inside -= p.size
            if p.arrived>=self.c["warmup"]:
                self.completed += 1
                self.wait_total += time_breakdown(p)["Wait"]
            self.system_state(p,-1)

    def staff_cost(self,name:str,start:float,end:float) -> float:
        scheduled=self.signals.describe(("staff",name),start,end)[0]
        return scheduled*(end-start)/60*self.c["cost"]["wage"]

    def run(self) -> dict:
        self.calendar.run(self.close if self.c["mode"]=="steady" else inf)
        end = self.close
        if self.c["mode"]=="terminating":
            if self.inside:
                raise RuntimeError("Terminating run failed to clear all admitted parties.")
            end = max(end,self.now)
        return summarize(self,end)

def simulate(settings: dict, replication: int = 0, trace: bool = False, salt: str = "") -> dict:
    """Run one replication and optionally include every replay event."""
    return Restaurant(settings,replication,trace,salt).run()

