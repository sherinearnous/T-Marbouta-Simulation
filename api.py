"""Local FastAPI application and export endpoints."""
from collections import OrderedDict
from threading import Lock
from pathlib import Path
from uuid import uuid4
import os
import logging
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response, JSONResponse
from fastapi.staticfiles import StaticFiles
from analyzer.fitting import analyze, expression
from analyzer.arrivals import arrival_rates
from engine.config import DEFAULT,PROCESSES,config
from reports.aggregate import replication_count,run
from reports.export import csv_bundle,html,pdf,xlsx
from scenarios.experiments import compare,optimize,sensitivity,validation,verify
from workspace import Workspace

ROOT=Path(__file__).parent
app=FastAPI(title="T-Marbouta Simulation Lab",version="3.0")
workspace=Workspace(Path(os.environ.get("TM_WORKSPACE_STATE",ROOT/".tm-workspace.json")))
browser_workspace=os.environ.get("TM_WORKSPACE_MODE")=="browser"
storage=OrderedDict()
lock=Lock()
log=logging.getLogger("uvicorn.error")

@app.exception_handler(ValueError)
async def bad_input(request: Request, exc: ValueError):
    return JSONResponse({"detail":str(exc)},status_code=422)

@app.exception_handler(KeyError)
async def missing_input(request: Request, exc: KeyError):
    return JSONResponse({"detail":f"Missing or unrecognized field {exc}."},status_code=422)

@app.exception_handler(TypeError)
async def invalid_type(request: Request, exc: TypeError):
    return JSONResponse({"detail":f"Invalid input type. {exc}"},status_code=422)

def save(result):
    key=uuid4().hex[:12]
    with lock:
        storage[key]=result
        while len(storage)>12:
            storage.popitem(last=False)
    return key

def lookup(key):
    with lock:
        r=storage.get(key)
        if r is None:
            raise HTTPException(404,"Run not in this session. Import a saved project or rerun the scenario.")
        storage.move_to_end(key)
        return r

def public(r,key):
    return {"id":key,**{k:v for k,v in r.items() if k!="details"}}

@app.get("/api/defaults")
def defaults():
    return DEFAULT

@app.get("/api/model/assumptions")
def model_assumptions():
    from engine.config import MAX_GROUP_SIZE, ROUTES
    from engine.receipt_pricing import LBP_PER_USD, MEAN_LBP, PRICE_BASIS, RECEIPT_MENU
    from engine.seating import EXTRA, LAYOUT
    return {"routes":ROUTES,"max_group_size":MAX_GROUP_SIZE,
            "chair_borrowing":{"max_extra":EXTRA,"radius":LAYOUT["borrowingRadius"]},
            "receipt_menu":RECEIPT_MENU,"lbp_per_usd":LBP_PER_USD,
            "prices_lbp":MEAN_LBP,"price_basis":PRICE_BASIS}

@app.get("/api/workspace")
def read_workspace():
    if browser_workspace:
        return {"browserOnly":True}
    return workspace.read()

@app.post("/api/workspace")
def write_workspace(payload:dict):
    if browser_workspace:
        raise HTTPException(403,"This deployment saves workspaces in each visitor’s browser.")
    return workspace.save(payload)

@app.post("/api/model/distribution")
def validate_distribution(payload:dict):
    key=payload["process"]
    if key not in PROCESSES:
        raise ValueError("Choose one of the available model inputs.")
    distribution=config({"distributions":{key:payload["distribution"]}})["distributions"][key]
    if distribution is None:
        raise ValueError("Enter a distribution before applying it.")
    return {"distribution":distribution,"expression":expression(distribution)}

@app.post("/api/run")
def create_run(payload:dict):
    salt=payload.get("stream_salt")
    r=run(payload.get("config",{}),payload.get("animated",False),str(payload.get("name","Baseline"))[:100],
          str(salt)[:100] if salt is not None else None)
    key=save(r)
    log.info("Run %s | %s | %s replications",key,r["name"],r["config"]["replications"])
    return {"id":key,**r} if payload.get("include_details") is True else public(r,key)

@app.get("/api/run/{key}/details")
def details(key:str,replication:int=1):
    return [r for r in lookup(key)["details"] if r["replication"]==replication]

@app.get("/api/run/{key}/export/{kind}")
def export(key:str,kind:str):
    r=lookup(key)
    formats={"html":(html,"text/html","html"),"xlsx":(xlsx,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","xlsx"),
             "pdf":(pdf,"application/pdf","pdf"),"csv":(csv_bundle,"application/zip","zip"),
             "events":(lambda r:csv_bundle(r,True),"application/zip","zip")}
    if kind not in formats:
        raise HTTPException(404,"Unknown export format.")
    build,mime,ext=formats[kind]
    mode="inline" if kind=="html" else "attachment"
    return Response(build(r),media_type=mime,headers={"Content-Disposition":f'{mode}; filename="t-marbouta-{kind}.{ext}"'})

@app.post("/api/analyze")
def fit(payload:dict):
    return analyze(payload["values"],payload.get("unit","minutes"),payload.get("discrete",False),
                   payload.get("outliers","keep"),payload.get("bootstrap",0),payload.get("histogram_bins"))

@app.post("/api/arrivals")
def arrivals(payload:dict):
    return arrival_rates(payload["offsets"],payload["duration"],payload.get("width",30),payload.get("days",1))

@app.post("/api/compare")
def compare_runs(payload:dict):
    return compare([lookup(k) for k in payload["ids"]],payload.get("objective","Average wait"))

@app.post("/api/sensitivity")
def sensitivity_run(payload:dict):
    return sensitivity(payload["config"],payload["controls"],payload["objective"])

@app.post("/api/optimize")
def optimize_run(payload:dict):
    return optimize(payload["config"],payload["grid"],payload["objective"],payload["wait_limit"])

@app.get("/api/verify")
def deterministic_verification():
    return verify()

@app.post("/api/validation")
def validate_run(payload:dict):
    return validation(lookup(payload["id"]),payload.get("observations",{}),payload.get("source","measured"))

@app.post("/api/replications")
def estimate_n(payload:dict):
    return replication_count(payload["values"],payload.get("relative",.02),payload.get("target"),payload.get("antithetic",False))

dist=ROOT/"ui/dist"
if dist.exists():
    app.mount("/",StaticFiles(directory=dist,html=True),name="frontend")
else:
    @app.get("/")
    def ui_missing():
        return Response("Build the UI with npm run build in the ui directory.",media_type="text/plain")

