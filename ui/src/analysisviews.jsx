import React,{useEffect,useMemo,useState} from 'react';
import {api,atClock,Button,Chart,ChartExpansion,Field,fmt,JsonField,NumberInput,Panel,Table,title} from './shared.jsx';
import {parseCsv} from './analyzer.jsx';

const objectiveList=['Average wait','Throughput per hour','Profit','Total cost','Customers lost','P95 wait'];
const note=(v)=>fmt(v.average,3)+(v.half_width==null?'':' ± '+fmt(v.half_width,3));
const labels={item:'Name',average:'Average',half_width:'Half Width (95%)',min_average:'Minimum Average',max_average:'Maximum Average',min_value:'Minimum Value',max_value:'Maximum Value',value:'Average / Value',low:'Minimum',high:'Maximum'};
const ov=['item','average','half_width','min_average','max_average','min_value','max_value'];
const det=['item','value','low','high'];
const categories=['Entity','Process','Queue','Resource','User specified'];
const timeStats={Entity:['Total time','Wait','Value added','Other'],
  Queue:['Waiting time'],Process:['Total time','Waiting time','Value added time','Interarrival time'],
  'User specified':['Average wait','P90 wait','P95 wait','Mean cycle time','Peak hour start offset','Observed duration','Drain time']};
export function ExportLinks({id}){
  return <div className="inline wrap">{[['html','HTML'],['pdf','PDF'],['xlsx','Excel'],['csv','CSV bundle'],['events','Raw event logs']].map(([k,v])=>
    <a className="btn" key={k} href={'/api/run/'+id+'/export/'+k} target={k==='html'?'_blank':undefined} rel="noreferrer">{v}</a>)}</div>;
}
function BoxPlots({result}){
  const q=(x,p)=>{const n=(x.length-1)*p,i=Math.floor(n);return x[i]+(x[Math.min(i+1,x.length-1)]-x[i])*(n-i);};
  return <div className="two-col">{objectiveList.map(key=>{
    const x=result.rep_kpis.map(r=>r[key]).filter(v=>v!==null).sort((a,b)=>a-b);
    if(!x.length)return null;
    const a=x[0],b=x.at(-1),pos=v=>35+435*(v-a)/(b-a||1),l=pos(q(x,.25)),m=pos(q(x,.5)),u=pos(q(x,.75));
    const unit=key.includes('wait')?'min':key==='Throughput per hour'?'orders/hour':key==='Customers lost'?'people':'USD';
    return <ChartExpansion key={key} label={key+' boxplot ('+unit+')'}><figure className="chart"><figcaption>{key} ({unit})</figcaption><svg viewBox="0 0 500 88" role="img" aria-label={key+' boxplot'}>
      <path d={'M '+pos(a)+' 38 H '+pos(b)+' M '+pos(a)+' 27 V49 M '+pos(b)+' 27 V49'} stroke="#457664"/>
      <rect x={l} y="21" width={Math.max(1,u-l)} height="34" fill="#a3cbb2"/>
      <line x1={m} x2={m} y1="20" y2="56" stroke="#315b4d" strokeWidth="2.5"/>
      <text x={pos(a)} y="69">{fmt(a)}</text><text x={pos(b)} y="69" textAnchor="end">{fmt(b)}</text>
    </svg><div className="legend"><span>Min {fmt(a)} · Q1 {fmt(q(x,.25))} · Median {fmt(q(x,.5))} · Q3 {fmt(q(x,.75))} · Max {fmt(b)} {unit}</span></div></figure></ChartExpansion>;
  })}</div>;
}
export function Reports({result,notify}){
  const [view,setView]=useState('overview');
  const [category,setCategory]=useState('Entity');
  const [rep,setRep]=useState(1);
  const [details,setDetails]=useState([]);
  const [key,setKey]=useState('wip');
  useEffect(()=>{
    if(!result||result.details||view!=='replication')return;
    let active=true;
    api('run/'+result.id+'/details?replication='+rep).then(rows=>{if(active)setDetails(rows);}).catch(e=>notify(e.message,true));
    return ()=>{active=false;};
  },[result?.id,rep,view]);
  if(!result)return <div className="workspace"><Panel title="Simulation reports"><p className="empty">Run a replay or a batch to generate a report.</p></Panel></div>;
  const list=view==='overview'?ov:det;
  const entries=view==='overview'?result.overview:(result.details||details).filter(row=>row.replication===rep);
  function downloadSavedReport(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='t-marbouta-'+result.id+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const s=result.series[key]||result.series.wip;
  const responseAxis=key==='wip'?'Parties in restaurant':key==='throughput'?'Orders picked up per hour':
    key.startsWith('queue:')?'Parties waiting':'Busy / available (ratio)';
  const unit=result.config.base_unit||'minutes';
  const baseFactor=unit==='seconds'?60:unit==='hours'?1/60:1;
  return <div className="workspace">
    <div className="view-title"><div><h1>Simulation reports</h1><p>{result.name} · {result.config.replications} replications · {result.duration} minutes · {result.config.warmup} minute warm-up</p></div></div>
    <Panel title="Export report" sub="The saved report remains available here. PDF, Excel and other server exports are available while the run is in the current server session.">
      <div className="inline wrap"><ExportLinks id={result.id}/><Button onClick={downloadSavedReport}>Download report data</Button></div>
    </Panel>
    <Panel title="Run Findings" sub={'Wait target '+result.config.service_target+' min · '+result.bottleneck.suggestion}>
      <div className="stat-grid findings">{result.findings.map(x=><div key={x.label}><span>{x.label}</span>
        <strong>{fmt(x.value,3)}</strong><small>{x.unit}</small></div>)}</div>
    </Panel>
    <Panel title={view==='overview'?'Category Overview':'Category by Replication'} sub={'Time tallies in '+unit+'. Student t intervals require independent replications.'}>
      <div className="inline wrap">
        <select aria-label="Report view" value={view} onChange={e=>setView(e.target.value)}><option value="overview">Category Overview</option><option value="replication">Category by Replication</option></select>
        <select aria-label="Report category" value={category} onChange={e=>setCategory(e.target.value)}>{['All',...categories].map(x=><option key={x}>{x}</option>)}</select>
        {view==='replication'&&<select aria-label="Replication" value={rep} onChange={e=>setRep(+e.target.value)}>{result.rep_kpis.map((_,i)=><option key={i} value={i+1}>Replication {i+1}</option>)}</select>}
      </div>
      {(category==='All'?categories:[category]).map(cat=>{
        const rows=entries.filter(r=>r.category===cat);
        return <section className="report-category" key={cat}>
          <h3>{title(cat)}</h3>
          {[...new Set(rows.map(r=>r.stat))].map(stat=><div className="report-stat" key={stat}>
            <h4>{title(stat)}</h4>
            <Table headers={list.map(k=>labels[k])} rows={rows.filter(r=>r.stat===stat).map(r=>list.map(k=>typeof r[k]==='string'?r[k]:
              k==='half_width'&&r[k]==null&&r.average!=null?'Insufficient':fmt(r[k]==null?null:r[k]*(timeStats[r.category]?.includes(r.stat)?baseFactor:1),4)))}/>
          </div>)}
        </section>;
      })}
    </Panel>
    <Panel title="Time-series confidence bands" sub="Pointwise 95% intervals across replications." action={<select value={key} onChange={e=>setKey(e.target.value)}>{Object.keys(result.series).filter(k=>k!=='time').map(k=><option key={k}>{k}</option>)}</select>}>
      <Chart label={key} xLabel="Elapsed time (min)" yLabel={responseAxis} series={[{points:result.series.time.map((t,i)=>[t,s.average[i]])}]} band={s.lower?{lower:result.series.time.map((t,i)=>[t,s.lower[i]]),upper:result.series.time.map((t,i)=>[t,s.upper[i]])}:null}/>
    </Panel>
    {result.risk&&<Panel title="Replication risk" sub="Empirical outcomes across this run’s replications.">
      <div className="stat-grid">
        {Object.hasOwn(result.risk,'Profit below zero')&&<>
          <div><span>Profit below break-even</span><strong>{fmt(result.risk['Profit below zero']*100)}%</strong></div>
          <div><span>5th percentile profit (USD)</span><strong>{fmt(result.risk['Profit 5th percentile'])}</strong></div>
        </>}
        <div><span>Mean queue wait over {result.risk['Queue wait target (min)']} min</span><strong>{result.risk['Mean wait above target']===null?'—':fmt(result.risk['Mean wait above target']*100)+'%'}</strong></div>
      </div>
    </Panel>}
    <Panel title="Outcome distributions">
      <div className="two-col">{Object.entries(result.histogram).map(([k,v])=><Chart key={k} label={k} bars={v} xLabel={k} yLabel={k.startsWith('Profit')?'Replications':'Parties'}/>)}</div>
      <BoxPlots result={result}/>
    </Panel>
    {!!result.batches.length&&<Panel title="Steady-state batch means">
      <Table headers={Object.keys(result.batches[0])} rows={result.batches.map(r=>Object.values(r).map(v=>fmt(v,4)))}/>
      {!!Object.keys(result.batch_ci).length&&<div className="stat-grid">{Object.entries(result.batch_ci).map(([k,v])=><div key={k}><span>{k}</span><strong>{note(v)}</strong></div>)}</div>}
    </Panel>}
  </div>;
}

export function Scenarios({settings,scenarios,setScenarios,apply,runScenario,replayScenario,notify,busy}){
  const [name,setName]=useState('');
  const [obj,setObj]=useState('Average wait');
  const [data,setData]=useState(null);
  const [sens,setSens]=useState(null);
  const [opt,setOpt]=useState(null);
  const [running,setRunning]=useState('');
  const [varied,setVaried]=useState([{path:'capacity.cashier',low:1,high:2},{path:'arrival_multiplier',low:.8,high:1.2},{path:'tables.outdoor.4',low:14,high:21}]);
  const [grid,setGrid]=useState({'capacity.cashier':[1,2],'capacity.grill':[1,2],'tables.outdoor.4':[13,16]});
  const [limit,setLimit]=useState(5);
  const [selected,setSelected]=useState(1);
  const [pilot,setPilot]=useState(8);
  const [pairA,setPairA]=useState(0);
  const [pairB,setPairB]=useState(1);
  const save=(n,c)=>setScenarios(xs=>[...xs,{uid:globalThis.crypto.randomUUID(),name:n,config:structuredClone(c)}]);
  const update=(uid,change)=>setScenarios(xs=>xs.map(s=>s.uid===uid?{...s,...change}:s));
  async function execute(mode){
    setRunning(mode);
    try{
      if(mode==='Compare'||mode==='Current'){
        if(scenarios.length<(mode==='Current'?1:2))throw new Error(mode==='Current'?'Save a baseline scenario.':'Save at least two scenarios.');
        if(scenarios.length>10)throw new Error('Compare up to ten scenarios at a time.');
        const rs=[];
        const candidates=mode==='Current'?[scenarios[0],{name:'Current setup',config:settings,uid:'current'}]:scenarios;
        for(const s of candidates)rs.push(await runScenario(s.config,s.name,s.uid));
        const order=[rs[pairA]||rs[0],rs[pairB]||rs[1]];
        setSelected(1);
        setPair(null);
        setData(await api('compare',{ids:rs.map(r=>r.id),objective:obj}));
        if(order[0]!==order[1]){
          const d=await api('compare',{ids:order.map(r=>r.id),objective:obj});
          setPair(d);
        }
      }
      if(mode==='Sensitivity')setSens(await api('sensitivity',{config:{...settings,replications:pilot},controls:varied,objective:obj}));
      if(mode==='Search')setOpt(await api('optimize',{config:{...settings,replications:pilot},grid,objective:obj,wait_limit:limit}));
    }catch(e){notify(e.message,true);}finally{setRunning('');}
  }
  const [pair,setPair]=useState(null);
  const delta=data?.rows[selected]?.delta_report||[];
  return <div className="workspace">
    <div className="view-title"><div><h1>Scenario experiments</h1><p>Compare operating plans, test sensitivities, and search for feasible configurations.</p></div></div>
    <Panel title="Saved scenarios" sub="Change worker counts in Model setup, then save that setup here. The first saved row is the baseline.">
      <div className="inline wrap"><input aria-label="New scenario name" placeholder="Scenario name" value={name} onChange={e=>setName(e.target.value)}/>
        <Button onClick={()=>{save(name.trim()||(scenarios.length?'Scenario '+(scenarios.length+1):'Baseline'),settings);setName('');}}>Save current setup</Button></div>
      <Table headers={['Name','Cashiers','Demand','Replications','Actions']} rows={scenarios.map(s=>[
        <input className="name-input" aria-label={'Name '+s.name} value={s.name} onChange={e=>update(s.uid,{name:e.target.value})}/>,
        s.config.capacity.cashier,s.config.arrival_multiplier,s.config.replications,
        <div className="inline wrap"><Button icon="play" onClick={()=>replayScenario(s)} disabled={busy||!!running}>Replay</Button><Button onClick={()=>apply(s.config)}>Load</Button><Button onClick={()=>update(s.uid,{config:structuredClone(settings)})}>Update</Button>
          <Button onClick={()=>save(s.name+' copy',s.config)}>Duplicate</Button><Button onClick={()=>setScenarios(xs=>xs.filter(x=>x.uid!==s.uid))}>Delete</Button></div>])}/>
      <div className="form-grid separated">
        <Field label="Objective"><select value={obj} onChange={e=>setObj(e.target.value)}>{objectiveList.map(x=><option key={x}>{x}</option>)}</select></Field>
        <Field label="Paired-test reference"><select value={pairA} onChange={e=>setPairA(+e.target.value)}>{scenarios.map((s,i)=><option value={i} key={s.uid}>{s.name}</option>)}</select></Field>
        <Field label="Paired-test comparison"><select value={pairB} onChange={e=>setPairB(+e.target.value)}>{scenarios.map((s,i)=><option value={i} key={s.uid}>{s.name}</option>)}</select></Field>
      </div><div className="inline wrap"><Button primary onClick={()=>execute('Compare')} disabled={busy||!!running}>{running==='Compare'?'Running scenarios…':'Run & compare scenarios'}</Button>
        <Button onClick={()=>execute('Current')} disabled={busy||!!running}>{running==='Current'?'Running comparison…':'Run current vs baseline'}</Button></div>
    </Panel>
    {data&&<><Panel title="Process Analyzer" sub={'Objective · '+data.objective+' · best row highlighted'}>
      <Table headers={['Scenario','Controls',...objectiveList]} rows={data.rows.map((r,i)=>Object.assign(
        [r.name,Object.entries(r.controls).map(([k,v])=>k+' '+v).join(' · '),...objectiveList.map(k=>note(r.responses[k]))],{highlight:i===data.best}))}/>
      <Chart label={data.objective+' by scenario · 95% CI'} bars={data.rows.flatMap((r,i)=>r.responses[data.objective].average===null?[]:[[i+.66,i+1.34,r.responses[data.objective].average]])}
        whiskers={data.rows.flatMap((r,i)=>{const response=r.responses[data.objective];return response.lower===null?[]:[[i+1,response.lower,response.upper]];})}
        series={[{points:data.rows.map((r,i)=>[i+1,r.responses[data.objective].average]),dots:true}]} xLabel="Scenario row in table"
        yLabel={data.objective.includes('wait')?'Minutes':data.objective==='Throughput per hour'?'Orders per hour':data.objective==='Customers lost'?'People':'Currency units'}/>
    </Panel>
    {pair&&<Panel title="Scenario difference and significance" sub={pair.rows[1].name+' minus '+pair.baseline}>
      <Table headers={['Response','Difference','95% lower','95% upper','p-value','Method']} rows={Object.entries(pair.rows[1].delta).map(([k,x])=>[k,fmt(x.average,4),fmt(x.lower,4),fmt(x.upper,4),fmt(x.p,5),x.method])}/>
    </Panel>}
    <Panel title="Delta vs baseline" sub={data.baseline} action={<select value={selected} onChange={e=>setSelected(+e.target.value)}>{data.rows.map((s,i)=>i>0&&<option value={i} key={i}>{s.name}</option>)}</select>}>
      <Table headers={['Category','Item','Statistic','Baseline','Scenario','Change']} rows={delta.map(x=>[x.category,x.item,x.stat,fmt(x.baseline,4),fmt(x.scenario,4),fmt(x.delta,4)])}/>
    </Panel></>}
    <div className="two-col">
      <Panel title="One-at-a-time sensitivity" sub="Each low and high value is tested with the other controls held at baseline.">
        <Field label="Replications per experiment"><NumberInput value={pilot} onChange={setPilot} min="1" max="2000"/></Field>
        <JsonField label="Controls to vary" value={varied} onChange={setVaried} rows={9}/>
        <Button primary onClick={()=>execute('Sensitivity')} disabled={!!running}>{running==='Sensitivity'?'Running…':'Run sensitivity'}</Button>
        {sens&&<><h3>{sens.objective} · change from baseline</h3><Tornado rows={sens.rows}/>
          <Table headers={['Control','Low value','Low Δ','High value','High Δ']} rows={sens.rows.map(x=>[x.path,x.low.value,fmt(x.low.average,4),x.high.value,fmt(x.high.average,4)])}/></>}
      </Panel>
      <Panel title="Constrained grid search" sub="Each point changes the indicated station’s worker count or table inventory.">
        <Field label="Maximum mean waiting time · min"><NumberInput value={limit} onChange={setLimit} min="0" step=".1"/></Field>
        <JsonField label="Control grid" value={grid} onChange={setGrid} rows={9}/>
        <Button primary onClick={()=>execute('Search')} disabled={!!running}>{running==='Search'?'Searching…':'Search configurations'}</Button>
        {opt&&<><h3>{opt.objective}</h3>{opt.best===null&&<p className="muted">No grid point met the wait constraint.</p>}
          <Table headers={['Controls','Wait','Objective','Feasible','Actions']} rows={opt.rows.map((x,i)=>Object.assign(
            [Object.values(x.inputs).join(' / '),fmt(x.wait,3),note(x.estimate),x.feasible?'Yes':'No',<Button onClick={()=>apply(x.config)}>Load</Button>],{highlight:i===opt.best}))}/></>}
      </Panel>
    </div>
  </div>;
}
function Tornado({rows}){
  const extent=Math.max(.0001,...rows.flatMap(x=>[Math.abs(x.low.average||0),Math.abs(x.high.average||0)]));
  const pos=x=>318+x/extent*150;
  return <ChartExpansion label="Sensitivity tornado chart"><figure className="chart"><figcaption>Sensitivity tornado chart</figcaption><svg viewBox={'0 0 510 '+(45+rows.length*33)} role="img" aria-label="Sensitivity tornado chart">
    <line x1="318" x2="318" y1="6" y2={rows.length*33+10} stroke="#78978a"/>
    {rows.map((r,i)=><g key={r.path}><text x="8" y={26+i*33}>{r.path}</text>{[['low','#86a88d'],['high','#ce926f']].map(([k,c],j)=>{
      const p=pos(r[k].average||0);return <rect key={k} x={Math.min(318,p)} y={10+i*33+10*j} width={Math.abs(p-318)} height="9" fill={c}><title>{r.path} · {k} control · {fmt(r[k].average,6)}</title></rect>;})}</g>)}
    <text x="168" y={rows.length*33+30}>{fmt(-extent)}</text><text x="318" y={rows.length*33+30}>0</text><text x="462" y={rows.length*33+30}>{fmt(extent)}</text>
  </svg><div className="legend"><span><i style={{background:'#86a88d'}}/>Low control</span><span><i style={{background:'#ce926f'}}/>High control</span></div></figure></ChartExpansion>;
}

export function Validation({result,notify,patch,inputs,setInputs}){
  const [verified,setVerified]=useState(null);
  const observations=inputs._validation_observations||{};
  const setObs=value=>setInputs(old=>({...old,_validation_observations:value}));
  const [comparison,setComparison]=useState(null);
  const [relative,setRelative]=useState(2);
  const [absolute,setAbsolute]=useState('');
  const [planning,setPlanning]=useState(null);
  const [metric,setMetric]=useState('Average wait');
  useEffect(()=>{api('verify').then(setVerified).catch(e=>notify(e.message,true));},[]);
  async function doCompare(){
    try{setComparison(await api('validation',{id:result.id,observations,source:'measured'}));}catch(e){notify(e.message,true);}
  }
  async function calculate(){
    try{setPlanning(await api('replications',{values:result.rep_kpis.map(x=>x[metric]),relative:relative/100,
      target:absolute===''?null:absolute,antithetic:result.config.antithetic}));}catch(e){notify(e.message,true);}
  }
  const w=result?.warmup;
  return <div className="workspace">
    <div className="view-title"><div><h1>Verification & validation</h1><p>Check engine behavior, compare observations, and plan replication precision.</p></div></div>
    <div className="two-col">
      <Panel title="Deterministic test case">
        <Table headers={['Check','Expected','Simulated','Status']} rows={verified?.checks.map(r=>[r.test,fmt(r.expected,6),fmt(r.observed,6),r.passed?'Passed':'Failed'])}/>
        {result&&<div className="callout"><strong>Little’s Law</strong><span>Cohort L {fmt(result.summary['Little Law cohort L'].average,4)} · WIP {fmt(result.summary.WIP.average,4)} · exact exposure balance error {fmt(result.summary['Little Law balance error'].average,9)}</span></div>}
      </Panel>
      <Panel title="Replication calculator" sub="Use the sample variance from completed pilot replications.">
        <div className="form-grid">
          <Field label="Response"><select value={metric} onChange={e=>setMetric(e.target.value)}>{objectiveList.map(x=><option key={x}>{x}</option>)}</select></Field>
          <Field label="Relative half-width (%)"><NumberInput value={relative} onChange={setRelative} min=".01" step="any"/></Field>
          <Field label="Absolute half-width (optional)"><NumberInput value={absolute} onChange={setAbsolute} min=".0001" step="any"/></Field>
        </div><Button onClick={calculate} disabled={!result}>Calculate required replications</Button>
        {planning&&<div className="callout"><strong>{planning.required==null?'More pilot evidence required':planning.required+' replications'}</strong>
          <span>Target half-width {fmt(planning.target,4)} · pilot half-width {fmt(planning.pilot_half_width,4)}</span></div>}
      </Panel>
    </div>
    <Panel title="Observed vs simulated" sub="Use one independent measured window per row with comparable exposure. Service and wait fields use minutes.">
      <div className="form-grid">
        <Field label="Load observation CSV"><input type="file" accept=".csv,text/csv" onChange={async e=>{const file=e.target.files[0];if(!file)return;
          const rr=parseCsv(await file.text());if(!rr.length)return;
          setObs(Object.fromEntries(rr[0].map((k,i)=>[k,rr.slice(1).map(r=>r[i]?.trim()?Number(r[i]):null).filter(Number.isFinite)])));}}/></Field>
      </div>
      <JsonField label="Observed series by metric" value={observations} onChange={setObs} rows={5}
        hint="Use Interarrivals, Payment at cashier, Grill prep, Fry prep, Assembly / toasting prep, Drink prep, Dining or a measured run KPI."/>
      <Button primary onClick={doCompare} disabled={!result}>Compare against report</Button>
      {comparison&&<><p className="muted">{comparison.measured?'Welch t test · simulated minus observed.':'Enter independent measured windows to compare with the simulation.'}</p>
        <Table headers={['KPI','Observed (n)','Simulated (n)','Difference','95% lower','95% upper','p-value']} rows={comparison.rows.map(r=>
          [r.metric,note(r.observed)+' ('+r.observed.n+')',note(r.simulated)+' ('+r.simulated.n+')',fmt(r.difference.average,4),fmt(r.difference.lower,4),fmt(r.difference.upper,4),fmt(r.difference.p,5)])}/></>}
    </Panel>
    <Panel title="Warm-up diagnostics" sub="Welch smoothing and MSER-5 use the WIP trajectory. Interpret cutoffs in the context of a stationary operating regime.">
      {w?<><Chart label="Replication mean and smoothed WIP" xLabel="Elapsed time (min)" yLabel="Parties in restaurant" series={[
        {name:'Raw mean',points:result.series.time.map((t,i)=>[t,result.series.wip.average[i]])},{name:'Welch smoothed',points:w.welch}]}/>
        <div className="inline wrap">{[['Welch',w.welch_cutoff],['MSER-5',w.mser5_cutoff]].map(([k,v])=><Button key={k} disabled={v==null}
          onClick={()=>{patch('warmup',v);notify('Applied '+k+' warm-up cutoff.');}}>{k} · {fmt(v)} min</Button>)}</div></>:
        <p className="empty">Run a pilot simulation to estimate a warm-up cutoff.</p>}
    </Panel>
  </div>;
}

