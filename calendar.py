"""Single-threaded event calendar and deterministic resource arbitration."""
from dataclasses import dataclass, field
from heapq import heappop, heappush
from itertools import count
from typing import Callable

class Calendar:
    def __init__(self):
        self.now = 0.
        self.events = []
        self.sequence = count()

    def at(self, time: float, action: Callable, *args) -> None:
        heappush(self.events,(time,next(self.sequence),action,args))

    def after(self, delay: float, action: Callable, *args) -> None:
        self.at(self.now+delay,action,*args)

    def run(self, until: float = float("inf")) -> None:
        executed = 0
        while self.events and self.events[0][0] <= until:
            self.now,_,action,args = heappop(self.events)
            action(*args)
            executed += 1
            if executed >= 2_000_000:
                raise ValueError("Replication exceeded two million events. Reduce demand or runtime.")

@dataclass
class Party:
    id: int
    arrived: float
    size: int
    takeout: bool
    menu: str
    indoor: bool
    intervals: list = field(default_factory=list)
    ended: float | None = None
    reason: str = ""
    picked: bool = False
    pickup_at: float | None = None
    recipe: tuple[str,...] = ()

    @property
    def kind(self) -> str:
        return "Takeaway" if self.takeout else "Dine-in"

@dataclass
class Request:
    party: Party
    process: str
    queued: float
    duration: float
    done: Callable
    patience: bool = False
    pending: bool = True
    table: dict | None = None

@dataclass
class Resource:
    name: str
    scheduled: int
    orders_per_worker: int = 1
    busy: int = 0
    down: int = 0
    queue: list = field(default_factory=list)
    active: dict = field(default_factory=dict)
    wait_total: float = 0.
    wait_count: int = 0

    @property
    def available(self) -> int:
        return max(0,self.scheduled-self.down)*self.orders_per_worker

