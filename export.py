"""Portable HTML, PDF, XLSX and CSV reports from the same simulation results."""
import csv
import json
from html import escape
from io import BytesIO, StringIO
from itertools import groupby
from zipfile import ZipFile, ZIP_DEFLATED
from openpyxl import Workbook
from openpyxl.styles import Alignment,Font,PatternFill
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4,landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import LongTable,Paragraph,SimpleDocTemplate,Spacer,TableStyle
from reportlab.graphics.shapes import Drawing, Line, PolyLine, Polygon, String
from engine.model import simulate
from engine.config import TIME_FACTORS

OVERVIEW = {"category":"Category","stat":"Statistic","item":"Name","average":"Average","half_width":"Half Width (95%)",
            "min_average":"Minimum average","max_average":"Maximum average","min_value":"Minimum value",
            "max_value":"Maximum value","independent_n":"CI observations"}
DETAIL = {"replication":"Replication","category":"Category","stat":"Statistic","item":"Name","value":"Average / Value",
          "low":"Minimum value","high":"Maximum value"}

def header(r:dict) -> dict:
    c = r["config"]
    return {"Project":c["project"],"Scenario":r["name"],"Analyst":c["analyst"],"Revision":c["revision"],
            "Run date (UTC)":r["run_date"],"Mode":c["mode"],"Replications":c["replications"],
            "Opening window":f"{c['start']}–{c['end']}","Replication length (min)":r["duration"],
            "Warm-up (min)":c["warmup"],"Base time unit":c.get("base_unit","minutes"),"Raw event/series time unit":"minutes",
            "Input basis":c.get("input_basis","Scenario assumptions"),
            "Revenue basis":"Receipt estimates at 90,000 LBP/USD" if c["revenue_mode"]=="receipt" else "Fixed USD per fulfilled order",
            "95% CI basis":"Antithetic pair means" if c["antithetic"] else "Independent replication averages"}

def formatted(x):
    if x is None:
        return "—"
    if isinstance(x,float):
        return f"{x:,.4f}".rstrip("0").rstrip(".")
    return str(x)

TIME_STATS = {"Entity":{"Total time","Wait","Value added","Other"},
              "Queue":{"Waiting time"},"Process":{"Total time","Waiting time","Value added time","Interarrival time"},
              "User specified":{"Average wait","P90 wait","P95 wait","Mean cycle time","Peak hour start offset",
                                "Observed duration","Drain time"}}

def convert_row(row,unit):
    factor=TIME_FACTORS[unit]
    if factor==1 or row["stat"] not in TIME_STATS.get(row["category"],set()):
        return row
    fields=("value","low","high","average","half_width","min_average","max_average","min_value","max_value")
    return {k:(v*factor if k in fields and v is not None else v) for k,v in row.items()}

def sheet_rows(r:dict):
    yield "Run header",["Field","Value"],list(header(r).items())
    yield "Findings",["Finding","Value","Unit"],([x["label"],x["value"],x["unit"]] for x in r["findings"])
    for title,fields,collection in [("Category Overview",OVERVIEW,r["overview"]),("Category by Replication",DETAIL,r["details"])]:
        converted=(convert_row(j,r["config"].get("base_unit","minutes")) for j in collection)
        yield title,list(fields.values()),([j.get(k) for k in fields] for j in converted)
    keys = list(r["summary"])
    yield "KPI by Replication",["Replication",*keys],([i,*[d[k] for k in keys]] for i,d in enumerate(r["rep_kpis"],1))
    s=r["series"]
    keys=[k for k in s if k!="time"]
    yield "Time Series",["Minute",*[f"{k} {part}" for k in keys for part in ("average","lower","upper")]],(
        [t,*[s[k][p][i] if s[k][p] is not None else None for k in keys for p in ("average","lower","upper")]]
        for i,t in enumerate(s["time"]))
    yield "Histograms",["Metric","Bin start","Bin end","Count"],([label,*row] for label,h in r["histogram"].items() for row in h)
    if r.get("risk"):
        yield "Replication Risk",["Outcome","Value"],list(r["risk"].items())
    if r["batches"]:
        keys = list(r["batches"][0])
        yield "Batch Means",keys,([row[k] for k in keys] for row in r["batches"])
    if r["events"]:
        keys=event_columns(r["events"])
        yield "Event Log",keys,event_rows(keys,r["events"])

def xlsx(r:dict) -> bytes:
    book = Workbook()
    book.remove(book.active)
    for title,heads,rows in sheet_rows(r):
        s=book.create_sheet(title)
        s.append(heads)
        for cell in s[1]:
            cell.font=Font(name="Aptos",bold=True,color="FFFFFF")
            cell.fill=PatternFill("solid",fgColor="214D43")
            cell.alignment=Alignment(wrap_text=True,vertical="center")
        s.row_dimensions[1].height=33
        width=[max(14,min(36,len(str(v))+3)) for v in heads]
        for index,row in enumerate(rows,2):
            s.append(row)
            for i,v in enumerate(row):
                cell=s.cell(index,i+1)
                if isinstance(v,str):
                    cell.data_type="s"
                    width[i]=max(width[i],min(53,len(v)+3))
                elif isinstance(v,float):
                    cell.number_format="#,##0.0000"
        s.freeze_panes="C2" if title=="Category by Replication" else "A2"
        s.auto_filter.ref=s.dimensions
        for i,w in enumerate(width,1):
            s.column_dimensions[get_column_letter(i)].width=w
    out=BytesIO()
    book.save(out)
    return out.getvalue()

def event_columns(events):
    first = ["entity_id","event","station","time"]
    return first+sorted({k for row in events for k in row}-set(first))

def event_rows(keys,events):
    for row in events:
        yield [json.dumps(v,separators=(",",":")) if isinstance(v,(list,tuple,dict)) else v
               for v in (row.get(k) for k in keys)]

def csv_bytes(heads,rows):
    b=StringIO(newline="")
    w=csv.writer(b)
    w.writerow(heads)
    for row in rows:
        w.writerow(["'"+v if isinstance(v,str) and v.startswith(("=","+","-","@")) else v for v in row])
    return b.getvalue().encode("utf-8-sig")

def csv_bundle(r:dict, logs=False) -> bytes:
    b=BytesIO()
    with ZipFile(b,"w",ZIP_DEFLATED) as z:
        for title,heads,rows in sheet_rows(r):
            z.writestr(title.lower().replace(" ","_")+".csv",csv_bytes(heads,rows))
        if logs and not r["events"]:
            for i in range(r["config"]["replications"]):
                e=simulate(r["config"],i,True,r.get("stream_salt",r["name"]))["events"]
                keys=event_columns(e)
                z.writestr(f"events/replication_{i+1:04}.csv",csv_bytes(keys,event_rows(keys,e)))
    return b.getvalue()

def chart_axes(title,kind):
    if kind=="bar":
        return title, "Replications" if title.startswith("Profit") else "Parties"
    return "Elapsed time (min)", ("Parties in restaurant" if title=="wip" else "Orders per hour" if title=="throughput"
                                 else "Parties waiting" if title.startswith("queue:") else "Busy / available")

def plot(points, title, lower=None, upper=None, kind="line"):
    if not points:
        return ""
    width,height=440,181
    x_axis,y_axis=chart_axes(title,kind)
    x=[p[0] for p in points]
    y=[p[1] for p in points]
    lo=min([0,*y,*(lower or [])])
    hi=max([0,*y,*(upper or [])])
    if hi==lo:
        hi=lo+1
    def pos(a,b):
        return f"{38+(a-min(x))/(max(x)-min(x) or 1)*382:.2f},{132-(b-lo)/(hi-lo or 1)*111:.2f}"
    def coords(a,b):
        return " ".join(pos(xx,yy) for xx,yy in zip(a,b))
    band=f'<polygon points="{coords(x,upper)} {coords(x[::-1],lower[::-1])}" fill="#9ed0bb" opacity=".45"/>' if lower is not None else ""
    if kind=="bar":
        w=max(2,365/len(points))
        marks="".join(f'<path d="M {pos(a,0)} L {pos(a,b)}" stroke="#417863" stroke-width="{w}"/>' for a,b in points)
    else:
        marks=f'<polyline fill="none" stroke="#236352" stroke-width="2" points="{coords(x,y)}"/>'
    return f'<figure><figcaption>{escape(title)} · {escape(y_axis)}</figcaption><svg viewBox="0 0 {width} {height}" role="img" aria-label="{escape(title)}"><path d="M38 18V132H423" fill="none" stroke="#a4afa8"/>{band}{marks}<text x="4" y="24">{formatted(hi)}</text><text x="4" y="132">{formatted(lo)}</text><text x="38" y="151">{formatted(min(x))}</text><text x="385" y="151">{formatted(max(x))}</text><text x="230" y="172" text-anchor="middle">{escape(x_axis)}</text></svg></figure>'

def sections(rows):
    categories=("Entity","Process","Queue","Resource","User specified")
    ranked=sorted(rows,key=lambda row:(categories.index(row["category"]),row["stat"],row["item"]))
    for category,block in groupby(ranked,key=lambda row:row["category"]):
        yield category,[(stat,list(items)) for stat,items in groupby(block,key=lambda row:row["stat"])]

def boxplot(r):
    import numpy as np
    entries=[]
    for key in ("Average wait","Mean cycle time","Throughput per hour","Profit"):
        x=[v[key] for v in r["rep_kpis"] if v[key] is not None]
        if not x:
            continue
        lo,q1,med,q3,hi=np.quantile(x,[0,.25,.5,.75,1])
        p=lambda v:32+382*(v-lo)/(hi-lo or 1)
        marks=f'<path d="M {p(lo)} 35 H {p(hi)} M {p(lo)} 24 V46 M {p(hi)} 24 V46" stroke="#236352"/><rect x="{p(q1)}" y="20" width="{max(1,p(q3)-p(q1))}" height="30" fill="#9ed0bb"/><path d="M {p(med)} 20 V50" stroke="#236352" stroke-width="3"/>'
        entries.append(f'<figure><figcaption>{key} · replication boxplot</figcaption><svg viewBox="0 0 440 72">{marks}<text x="25" y="65">{formatted(lo)}</text><text x="365" y="65">{formatted(hi)}</text></svg></figure>')
    return "".join(entries)

def html(r:dict) -> bytes:
    def table(fields,rows):
        return "<table><thead><tr>"+"".join(f"<th>{escape(v)}</th>" for v in fields.values())+"</tr></thead><tbody>"+"".join(
            "<tr>"+"".join(f'<td>{escape(formatted(row.get(k)))}</td>' for k in fields)+"</tr>" for row in rows)+"</tbody></table>"
    fields={"key":"Field","value":"Value"}
    source=table(fields,[dict(key=k,value=v) for k,v in header(r).items()])
    unit=r["config"].get("base_unit","minutes")
    def category_tables(fields,rows,overview=False):
        columns={k:v for k,v in fields.items() if k not in {"category","stat","replication","independent_n"}}
        return "".join(f"<h3>{escape(category.title())}</h3>"+"".join(
            f"<h4>{escape(stat.title())}</h4>"+table(columns,(
                convert_row(row,unit)|({"half_width":"Insufficient"} if overview and row["average"] is not None
                                       and row["half_width"] is None else {}) for row in items))
            for stat,items in blocks) for category,blocks in sections(rows))
    summaries=category_tables(OVERVIEW,r["overview"],True)
    last=""
    for rep,rows in groupby(r["details"],key=lambda d:d["replication"]):
        last+=f'<details><summary>Replication {rep}</summary>'+category_tables(DETAIL,rows)+"</details>"
    series=r["series"]
    charts="".join(plot(list(zip(series["time"],data["average"])),key,data["lower"],data["upper"]) for key,data in series.items() if key!="time")
    charts+="".join(plot([((a+b)/2,n) for a,b,n in rows],name,kind="bar") for name,rows in r["histogram"].items())
    charts+=boxplot(r)
    diagnostics=table({"label":"Finding","value":"Value","unit":"Unit"},r["findings"])
    if r.get("risk"):
        risk=r["risk"]
        diagnostics+="<h3>Replication risk</h3>"+table(fields,[
            {"key":k,"value":v*100 if k in {"Profit below zero","Mean wait above target"} and v is not None else v}
            | ({"key":k+" (%)"} if k in {"Profit below zero","Mean wait above target"} else {})
            for k,v in risk.items()])
    if r["batches"]:
        bf={k:k for k in r["batches"][0]}
        diagnostics+="<h3>Batch means</h3>"+table(bf,r["batches"])
    return f"""<!doctype html><html lang="en"><meta charset="utf-8"><title>{escape(r['config']['project'])} | Category Report</title>
<style>
*{{box-sizing:border-box}}body{{margin:0;color:#172b23;background:#f5f7f4;font:14px "Segoe UI",Arial,sans-serif}}main{{margin:auto;max-width:1250px;background:white;padding:36px 45px}}header{{background:#214d43;color:white;margin:-36px -45px 30px;padding:32px 45px}}h1{{font-size:33px;margin:0}}h2{{margin-top:40px;color:#214d43}}h3{{margin-top:28px}}table{{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}}th,td{{text-align:left;padding:7px 9px;border-bottom:1px solid #dce4dd}}th{{background:#e5efe8}}tr:nth-child(even){{background:#f7faf7}}summary{{cursor:pointer;padding:8px;background:#eef4ef;margin:5px 0}}figure{{margin:0;border:1px solid #dce4dd;border-radius:8px;padding:10px}}svg{{width:100%;font-size:10px}}figcaption{{font-weight:650}}.charts{{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}}a{{color:#236352}}@media(max-width:850px){{.charts{{grid-template-columns:1fr 1fr}}main{{padding:22px}}header{{margin:-22px -22px 15px;padding:22px}}}}@media print{{main{{padding:0}}header{{margin:0;color:#214d43;background:white;padding:0}}figure,tr{{break-inside:avoid}}thead{{display:table-header-group}}details:not([open]){{display:none}}}}
</style><main><header><h1>{escape(r['config']['project'])}</h1><p>Simulation category report · {escape(r['name'])}</p></header>
<nav><a href="#overview">Category overview</a> · <a href="#plots">Charts</a> · <a href="#replications">Category by replication</a></nav>{source}
<h2>Run Findings</h2>{diagnostics}
<h2 id="overview">Category Overview</h2><p>Half widths are 95% Student's t intervals across replications. Time tallies use {escape(unit)}.</p>{summaries}
<h2 id="plots">Time Series and Distributions</h2><p>Time-series bands show pointwise 95% confidence intervals. The horizontal axis is elapsed minutes or the metric value for distributions.</p><div class="charts">{charts}</div>
<h2 id="replications">Category by Replication</h2>{last}</main></html>""".encode("utf-8")

def pdf(r:dict) -> bytes:
    out=BytesIO()
    doc=SimpleDocTemplate(out,pagesize=landscape(A4),rightMargin=36,leftMargin=36,topMargin=32,bottomMargin=36)
    styles=getSampleStyleSheet()
    story=[Paragraph(escape(r["config"]["project"]),styles["Title"]),
           Paragraph(f"Simulation category report | {escape(r['name'])}",styles["Heading2"])]
    def add_table(heads,rows,widths,padding=5):
        rows=[[formatted(v).replace("—","-") for v in x] for x in rows]
        tb=LongTable([heads,*rows],colWidths=widths,repeatRows=1)
        tb.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#214d43")),
            ("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONTSIZE",(0,0),(-1,-1),8),
            ("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#eff5ef")]),
            ("BOTTOMPADDING",(0,0),(-1,-1),padding),("TOPPADDING",(0,0),(-1,-1),padding)]))
        story.extend([tb,Spacer(1,10)])
    add_table(["Field","Value"],list(header(r).items()),[175,585],padding=2)
    story.append(Paragraph("Run Findings",styles["Heading1"]))
    add_table(["Finding","Value","Unit"],([x["label"],x["value"],x["unit"]] for x in r["findings"]),[450,110,200],padding=3)
    story.append(Paragraph("Category Overview",styles["Heading1"]))
    unit=r["config"].get("base_unit","minutes")
    keys=["item","average","half_width","min_average","max_average","min_value","max_value"]
    for category,blocks in sections(r["overview"]):
        story.append(Paragraph(category.title(),styles["Heading2"]))
        for stat,rows in blocks:
            story.append(Paragraph(stat.title(),styles["Heading3"]))
            converted=[convert_row(row,unit) for row in rows]
            add_table([OVERVIEW[k] for k in keys],
                      (["Insufficient" if k=="half_width" and row[k] is None and row["average"] is not None else row[k]
                        for k in keys] for row in converted),[215,82,88,94,94,92,95])
    story.append(Paragraph("Time Series and Distributions",styles["Heading1"]))
    charts = []
    for name,d in r["series"].items():
        if name!="time":
            charts.append(pdf_chart(name,list(zip(r["series"]["time"],d["average"])),d["lower"],d["upper"]))
    for name,h in r["histogram"].items():
        if h:
            charts.append(pdf_chart(name,[((a+b)/2,n) for a,b,n in h],bars=True))
    for i in range(0,len(charts),2):
        sheet=LongTable([charts[i:i+2]],colWidths=[380]*len(charts[i:i+2]))
        sheet.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"TOP")]))
        story.append(sheet)
    story.append(Paragraph("Category by Replication",styles["Heading1"]))
    for rep,rows in groupby(r["details"],key=lambda d:d["replication"]):
        story.append(Paragraph(f"Replication {rep}",styles["Heading3"]))
        keys=list(DETAIL)[1:]
        add_table([DETAIL[k] for k in keys],([j.get(k) for k in keys] for j in (convert_row(row,unit) for row in rows)),[116,119,170,115,115,115])
    def footer(canvas, doc):
        canvas.setFillColor(colors.HexColor("#46685c"))
        canvas.drawString(36,20,"T-Marbouta Simulation Lab")
        canvas.drawRightString(806,20,f"Page {doc.page}")
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    return out.getvalue()

def pdf_chart(name,points,lower=None,upper=None,bars=False):
    image=Drawing(360,145)
    xmin,xmax=points[0][0],points[-1][0]
    ys=[v for _,v in points]
    ymin=min([0,*ys,*(lower or [])])
    ymax=max([0,*ys,*(upper or [])])
    if ymax==ymin:
        ymax=ymin+1
    green=colors.HexColor("#236352")
    grid=colors.HexColor("#c6d4cb")
    px=lambda v:36+300*(v-xmin)/(xmax-xmin or 1)
    py=lambda v:22+95*(v-ymin)/(ymax-ymin or 1)
    x_axis,y_axis=chart_axes(name,"bar" if bars else "line")
    image.add(String(36,131,f"{name} | {y_axis}",fontName="Helvetica-Bold",fontSize=9,fillColor=green))
    image.add(Line(36,22,336,22,strokeColor=grid))
    image.add(Line(36,22,36,118,strokeColor=grid))
    for v in (ymin,ymax):
        image.add(String(6,py(v)-2,formatted(v),fontSize=7,fillColor=green))
    image.add(String(36,9,formatted(xmin),fontSize=7,fillColor=green))
    image.add(String(336,9,formatted(xmax),textAnchor="end",fontSize=7,fillColor=green))
    image.add(String(185,7,x_axis,textAnchor="middle",fontSize=7,fillColor=green))
    if lower is not None:
        x=[x for x,_ in points]
        fill=[v for a,b in [*zip(x,upper),*zip(x[::-1],lower[::-1])] for v in (px(a),py(b))]
        image.add(Polygon(fill,fillColor=colors.HexColor("#d6e9db"),strokeColor=None))
    if bars:
        for x,y in points:
            image.add(Line(px(x),py(0),px(x),py(y),strokeColor=green,strokeWidth=min(16,295/len(points))))
    else:
        image.add(PolyLine([(px(x),py(y)) for x,y in points],strokeColor=green,strokeWidth=1.3))
    return image

