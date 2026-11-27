"""Track each native seat and temporary loan against the rendered floor plan."""
import json
from math import dist
from pathlib import Path

LAYOUT=json.loads((Path(__file__).resolve().parents[1]/"floor-layout.json").read_text(encoding="utf-8"))
EXTRA=LAYOUT["extraChairsPerTable"]

def furnish(table: dict, index: int) -> None:
    if table["area"]=="indoor":
        f=LAYOUT["indoorFallback"]
        position=LAYOUT["indoor"][index] if index<len(LAYOUT["indoor"]) else [
            f["x"]+index%f["columns"]*f["dx"],f["z"]+index//f["columns"]*f["dz"]]
        table.update(position=position,style="wood")
    else:
        f=LAYOUT["outdoor"]
        style=("lounge" if table["seats"]>=6 and index>=f["loungeStart"]
               else {1:"linen",2:"round"}.get(index%4,"wood"))
        table.update(position=[f["x"]+index//f["rows"]*f["dx"],f["z"]+index%f["rows"]*f["dz"]],style=style)

class Chairs:
    def __init__(self,tables: list[dict],blocked: int,borrowing: bool):
        self.tables=tables
        self.blocked=blocked
        self.borrowing=borrowing
        self.taken={t["id"]:{} for t in tables}
        self.lent={t["id"]:set() for t in tables}
        self.loans={}
        self.nearby={}
        self.started=[]
        if borrowing:
            for table in tables:
                distances=[(dist(table["position"],t["position"]),t["id"],t) for t in tables
                           if t["id"]!=table["id"] and t["area"]==table["area"] and t["style"]!="lounge"]
                self.nearby[table["id"]]=[t for d,_,t in sorted(distances) if d<=LAYOUT["borrowingRadius"]]

    def usable(self,table: dict) -> int:
        return max(1,table["seats"]-self.blocked)

    def native_free(self,table: dict) -> list[int]:
        key=table["id"]
        return [i for i in range(self.usable(table)) if i not in self.taken[key] and i not in self.lent[key]]

    def can_ever_seat(self,size: int) -> bool:
        return any(self.usable(t)+min(EXTRA,sum(self.usable(d) for d in self.nearby.get(t["id"],())))>=size
                   for t in self.tables)

    def plan(self,p):
        preferred="indoor" if p.indoor else "outdoor"
        for area in (preferred,"outdoor" if p.indoor else "indoor"):
            choices=[(t,self.native_free(t)) for t in self.tables if t["area"]==area]
            for table,native in choices:
                if len(native)>=p.size:
                    return table,native[:p.size],[]
            if self.borrowing and p.size>1:
                for table,native in sorted(choices,key=lambda entry:-len(entry[1])):
                    end_seats=[i for i in range(table["seats"],table["seats"]+EXTRA) if i not in self.taken[table["id"]]]
                    short=p.size-len(native)
                    if short>len(end_seats):
                        continue
                    donors=[(d["id"],i) for d in self.nearby[table["id"]] for i in self.native_free(d)]
                    if len(donors)>=short:
                        return table,native+end_seats[:short],[
                            {"source_table":tid,"source_seat":i,"target_table":table["id"],"target_seat":j}
                            for (tid,i),j in zip(donors,end_seats[:short])]
        return None

    def occupy(self,party: int,table: dict,seats: list[int],loans: list,now: float) -> None:
        self.taken[table["id"]].update(dict.fromkeys(seats,party))
        if loans:
            self.loans[party]=loans
            self.started.append((now,len(loans)))
            for loan in loans:
                self.lent[loan["source_table"]].add(loan["source_seat"])

    def release(self,party: int,table: dict) -> list:
        taken=self.taken[table["id"]]
        for seat in [i for i,occupant in taken.items() if occupant==party]:
            del taken[seat]
        loans=self.loans.pop(party,[])
        for loan in loans:
            self.lent[loan["source_table"]].remove(loan["source_seat"])
        return loans
