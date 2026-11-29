import unittest
from engine.config import PROCESSES,STATIONS,config,dist
from engine.model import simulate
from engine.calendar import Party
from engine.seating import Chairs

def settings(**updates):
    c={"start":"10:00","end":"10:11","takeaway_enabled":True,"takeaway_share":1,"menu":{"cold":1},
       "distributions":{"arrival":dist("fixed",2),"cashier":dist("fixed",3)}}
    c.update(updates)
    return config(c)

class EngineTests(unittest.TestCase):
    def test_cold_observations_drive_service_queue_and_report(self):
        c=settings()
        c["distributions"]["cold"]=dist("fixed",4)
        r=simulate(c,trace=True)
        begins=[e for e in r["events"] if e["station"]=="cold" and e["event"]=="start"]
        ready=[e for e in r["events"] if e["event"]=="cold_ready"]
        self.assertTrue(begins)
        self.assertTrue(all(e["duration"]==4 for e in begins))
        self.assertEqual([e["time"]-s["time"] for e,s in zip(ready,begins)],[4]*len(begins))
        self.assertTrue(any(row["item"]=="Cold Station prep" and row["stat"]=="Value added time" and row["value"]==4
                            for row in r["rows"]))

    def test_group_borrows_two_chairs_and_waiting_group_reuses_them_after_return(self):
        c=settings(end="10:03",takeaway_enabled=False,indoor_share=1,group_sizes={"4":1},
            tables={"indoor":{"2":2,"4":0},"outdoor":{"2":0,"4":0,"6":0}},
            distributions={k:dist("fixed",v) for k,v in dict(arrival=1,cashier=.1,dining=4).items()})
        r=simulate(c,trace=True)
        starts=[e for e in r["events"] if e["station"]=="seating" and e["event"]=="start"]
        borrowed=[e for e in r["events"] if e["event"]=="chair_borrowed"]
        returned=[e for e in r["events"] if e["event"]=="chair_returned"]
        self.assertEqual([e["seat_indices"] for e in starts],[[0,1,2,3]]*2)
        self.assertEqual([(e["source_table"],e["source_seat"]) for e in borrowed],[(2,0),(2,1)]*2)
        self.assertEqual(returned[0]["time"],borrowed[2]["time"])
        self.assertEqual(r["kpi"]["Chair loans"],4)
        self.assertEqual(max(e["seats"] for e in r["events"] if e["event"]=="system"),4)
        off=simulate(c|{"chair_borrowing":False},trace=True)
        self.assertFalse(any(e["event"]=="chair_borrowed" for e in off["events"]))
        self.assertEqual(off["kpi"]["Seat turns"],0)

    def test_chair_inventory_excludes_occupied_seats_couches_and_other_areas(self):
        tables=[
            dict(id=1,area="indoor",position=[0,0],seats=3,style="wood"),
            dict(id=2,area="indoor",position=[1,0],seats=4,style="wood"),
            dict(id=3,area="indoor",position=[0,1],seats=6,style="lounge"),
            dict(id=4,area="outdoor",position=[0,2],seats=4,style="wood"),
            dict(id=5,area="indoor",position=[0,6],seats=4,style="wood"),
        ]
        chairs=Chairs(tables,0,True)
        chairs.occupy(10,tables[1],[0,2],[],0)
        chairs.occupy(11,tables[2],[0,1,2,3,4,5],[],0)
        party=Party(1,0,5,False,"cold",True)
        host,seats,loans=chairs.plan(party)
        self.assertEqual(host["id"],1)
        self.assertEqual([(loan["source_table"],loan["source_seat"]) for loan in loans],[(2,1),(2,3)])
        chairs.occupy(party.id,host,seats,loans,1)
        self.assertEqual(chairs.native_free(tables[1]),[])
        chairs.release(party.id,host)
        self.assertEqual(chairs.native_free(tables[1]),[1,3])
        self.assertEqual([t["id"] for t in chairs.nearby[1]],[2])

    def test_four_person_arrivals_use_four_seats_and_one_ticket(self):
        c=settings(end="10:04",takeaway_enabled=False,indoor_share=1,group_sizes={"4":1},
            tables={"indoor":{"2":0,"4":1},"outdoor":{"2":0,"4":0,"6":0}},
            distributions={k:dist("fixed",v) for k,v in dict(arrival=1,cashier=.1,dining=3).items()})
        r=simulate(c,trace=True)
        arrivals=[e for e in r["events"] if e["event"]=="arrival"]
        starts=[e for e in r["events"] if e["station"]=="seating" and e["event"]=="start"]
        self.assertEqual([e["size"] for e in arrivals],[4,4,4])
        self.assertEqual([e["seat_indices"] for e in starts],[[0,1,2,3]]*3)
        self.assertEqual(r["kpi"]["Orders picked up"],3)
        self.assertEqual(r["kpi"]["People disposed"],12)
        self.assertEqual(r["kpi"]["Seat turns"],12)
        self.assertEqual(r["kpi"]["Gross revenue (LBP)"],3*312_500)
        self.assertTrue(any(row["item"]=="Group 4" for row in r["rows"]))
        refused=simulate(c|{"occupancy_limit":3},trace=True)
        self.assertEqual(refused["kpi"]["Customers lost"],12)
        self.assertEqual(refused["kpi"]["Orders picked up"],0)

    def test_group_weights_are_reproducible_and_validate_input(self):
        c=settings(end="10:40",group_sizes={"1":"2","2":3,"3":5})
        r=simulate(c,trace=True)
        self.assertEqual(r,simulate(c,trace=True))
        self.assertEqual({e["size"] for e in r["events"] if e["event"]=="arrival"},{1,2,3})
        for weights in ({"13":1},{"2":0},{"1":-1,"2":2}):
            with self.assertRaisesRegex(ValueError,"Arrival group"):
                config({"group_sizes":weights})

    def test_seating_uses_open_chairs_in_table_order(self):
        c=settings(end="10:06",takeaway_enabled=False,indoor_share=1,
            tables={"indoor":{"2":2,"4":0},"outdoor":{"2":0,"4":0,"6":0}},
            distributions={k:dist("fixed",v) for k,v in dict(arrival=1,cashier=.1,dining=12).items()})
        r=simulate(c,trace=True)
        starts=[(e["table"],e["seat_indices"]) for e in r["events"] if e["station"]=="seating" and e["event"]=="start"]
        self.assertEqual(starts[:4],[(1,[0]),(1,[1]),(2,[0]),(2,[1])])

    def test_shared_arrangement_fills_all_seats_and_reuses_only_the_released_seat(self):
        c=settings(end="10:10",takeaway_enabled=False,
            indoor_share=0,tables={"indoor":{"2":0,"4":0},"outdoor":{"2":0,"4":0,"6":1}},
            distributions={k:dist("fixed",v) for k,v in dict(arrival=1,cashier=.1,dining=12).items()})
        r=simulate(c,trace=True)
        starts=[e for e in r["events"] if e["station"]=="seating" and e["event"]=="start"]
        self.assertEqual([e["seat_indices"] for e in starts[:7]],[[0],[1],[2],[3],[4],[5],[0]])
        table=[e for e in r["events"] if e["event"]=="table"]
        self.assertEqual([e["occupied_seats"] for e in table[:7]],[1,2,3,4,5,6,5])
        self.assertEqual(table[6]["state"],"occupied")
        self.assertEqual(max(e["seats"] for e in r["events"] if e["event"]=="system"),6)
        self.assertEqual(r["kpi"]["Seat turns"],r["kpi"]["Orders picked up"])

    def test_cold_only_handoff_and_receipt_revenue(self):
        r=simulate(settings(),trace=True)
        pickups=[e for e in r["events"] if e["event"]=="picked_up"]
        self.assertTrue(pickups)
        self.assertTrue(all(e["station"]=="cold" and e["stops"]==["cold"] for e in pickups))
        self.assertEqual(r["kpi"]["Gross revenue (LBP)"],312_500*len(pickups))
        self.assertAlmostEqual(r["kpi"]["Gross revenue (USD)"],r["kpi"]["Gross revenue (LBP)"]/90_000)

    def test_orders_per_worker_concurrency_and_payroll(self):
        c=settings(menu={"sandwich":1},cost={"wage":60},
                   distributions={k:dist("fixed",v) for k,v in
                                  dict(arrival=1,cashier=.1,grill=6,assembly=1).items()})
        self.assertEqual([c["orders_per_worker"][k] for k in ("grill","fryer","assembly")],[3,6,3])
        r=simulate(c,trace=True)
        grill=[e for e in r["events"] if e["event"]=="resource" and e["station"]=="grill"]
        self.assertEqual(max(e["busy"] for e in grill),3)
        self.assertTrue(any(e["queue"]>0 for e in grill))
        self.assertTrue(all(e["staff"]==1 and e["scheduled"]==3 for e in grill))
        rows={row["stat"]:row for row in r["rows"] if row["category"]=="Resource" and row["item"]=="Grill"}
        self.assertEqual(rows["Workers scheduled"]["value"],1)
        self.assertAlmostEqual(rows["Staff cost"]["value"],r["end"])
        with self.assertRaisesRegex(ValueError,"Orders per worker for Fryer must be a whole number"):
            config({"orders_per_worker":{"fryer":0}})

    def test_numeric_text_in_model_settings(self):
        c=settings(schedule={"cashier":[["0","1"]]},tables={"indoor":{"2":"2"}},
                   failures={"fryer":["120","10"]},menu={"cold":"1"},
                   distributions={"arrival":dist("fixed","2")|{"loc":"0"},"cashier":dist("fixed",3)},
                   cost={"wage":"10"})
        self.assertEqual(c["schedule"]["cashier"],[[0,1]])
        self.assertTrue(simulate(c,trace=True)["events"])
        with self.assertRaisesRegex(ValueError,"Fryer failure and repair means, value 1"):
            config({"failures":{"fryer":["two hours",10]}})

    def test_empty_workspace_requires_entered_inputs(self):
        self.assertEqual(dict.fromkeys(PROCESSES),config()["distributions"])
        with self.assertRaisesRegex(ValueError,"Interarrivals, Payment at cashier"):
            simulate({})

    def test_six_staff_resources_and_site_capacity(self):
        c=settings()
        self.assertEqual([sum(int(s)*v for s,v in c["tables"][k].items()) for k in ("indoor","outdoor")],[20,100])
        self.assertAlmostEqual(c["indoor_share"],1/6)
        r=simulate(c,trace=True)
        initial={e["station"]:e["staff"] for e in r["events"] if e["event"]=="resource" and e["time"]==0}
        self.assertEqual(initial,dict.fromkeys(STATIONS,1))
        self.assertEqual({row["item"] for row in r["rows"] if row["category"]=="Resource"},
                         {"Cashier","Grill","Fryer","Assembly / Toasting","Cold Station","Drink Station"})
        self.assertFalse(any(e["station"]=="pickup" and e["event"] in {"resource","start","queue"} for e in r["events"]))

    def test_cashier_orders_and_pays_once_each(self):
        c=settings()
        r=simulate(c,trace=True)
        self.assertEqual(r,simulate(c,trace=True))
        cashier=[e for e in r["events"] if e["station"]=="cashier" and e["event"]=="start"]
        self.assertEqual([e["duration"] for e in cashier],[3]*5)
        self.assertEqual(r["kpi"]["Orders picked up"],5)
        self.assertEqual(r["kpi"]["Number disposed"],5)
        self.assertEqual(r["end"],17)
        self.assertAlmostEqual(r["kpi"]["Average wait"],2)
        self.assertAlmostEqual(r["kpi"]["Little Law balance error"],0)

    def test_applied_values_and_parallel_kitchen(self):
        c=settings(end="10:07",menu={"mixed":1},takeaway_enabled=False,
            distributions={k:dist("fixed",v) for k,v in dict(arrival=6,cashier=2,grill=5,fryer=3,assembly=4,drink=1,dining=8).items()})
        r=simulate(c,trace=True)
        starts={e["station"]:e["duration"] for e in r["events"] if e["event"]=="start"}
        self.assertEqual(starts,{"cashier":2,"grill":5,"fryer":3,"assembly":4,"cold":0,"drink":1,"seating":8})
        self.assertAlmostEqual(r["kpi"]["Mean cycle time"],16)
        self.assertIn({"event":"cold_ready","station":"cold"},[{k:e[k] for k in ("event","station")} for e in r["events"]])
        self.assertTrue(all(t["state"]=="free" for t in r["tables"]))

    def test_alternate_staff_counts(self):
        c=settings(capacity={"cashier":2,"grill":2})
        r=simulate(c,trace=True)
        self.assertEqual(r["kpi"]["Average wait"],0)
        assigned={e["station"]:e["staff"] for e in r["events"] if e["event"]=="resource" and e["time"]==0}
        self.assertEqual((assigned["cashier"],assigned["grill"]),(2,2))

    def test_mm1(self):
        c=settings(start="00:00",end="00:00",mode="steady",warmup=200,
                   distributions={"arrival":dist("exponential",.25),"cashier":dist("exponential",.15)})
        rs=[simulate(c,i)["kpi"] for i in range(5)]
        self.assertAlmostEqual(sum(x["Average wait"] for x in rs)/5,.225,delta=.025)
        self.assertAlmostEqual(sum(x["WIP"] for x in rs)/5,1.5,delta=.13)

    def test_shift_shutdown_drains(self):
        c=settings(schedule={"cashier":[[0,0],[5,1],[7,0]]},distributions={"arrival":dist("fixed",2),"cashier":dist("fixed",2)})
        r=simulate(c,trace=True)
        starts=[x["time"] for x in r["events"] if x["event"]=="start" and x["station"]=="cashier"]
        self.assertEqual(starts,[5,11,13,15,17])
        self.assertEqual(r["end"],19)

