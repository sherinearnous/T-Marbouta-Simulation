import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {api,atClock,Button,Chart,fmt,Icon,Panel,Toggle} from './shared.jsx';
import {Replay,colors,furnished} from './replay.js';
import Scene from './scene.jsx';
import Settings,{RunFields} from './settings.jsx';
import Analyzer from './analyzer.jsx';
import {Reports,Scenarios,Validation} from './analysisviews.jsx';
import {restoreWorkspace,useWorkspace} from './workspace.js';
import {restoreReports,saveReport} from './report-storage.js';
import './style.css';
import './restaurant.css';

const tabs=[['Simulation','cube'],['Model setup','tune'],['Input Analyzer','chart'],['Scenarios','layers'],['Reports','report'],['Validation','check']];
const stateNames={arriving:'Arriving',queue:'In queue',payment:'At cashier',food:'Waiting for food',pickup:'Collecting meal',search:'Waiting for a table',dining:'Dining',leaving:'Leaving'};
const emptySnapshot={time:0,end:0,system:{},resources:{},chart:[]};
const mph=[1,5,10,30,60,120,240,480,750,1000];
const stations={cashier:'Cashier',grill:'Grill',fryer:'Fryer',assembly:'Assembly / Toasting',cold:'Cold Station',
  drink:'Drink Station',seating:'Dining',outdoor:'Outdoor Area'};
const example=(config)=>Object.entries(config.tables).flatMap(([area,x])=>Object.entries(x).flatMap(([seats,n])=>Array.from({length:n},()=>({area,seats:+seats})))).map((t,i)=>({...t,id:i+1}));

function KPI({icon,label,value,unit}){
  return <div className="kpi"><span className="kpi-icon"><Icon name={icon} size={17}/></span>
    <div><span className="kpi-label">{label}</span><strong>{value}</strong>{unit&&<span className="kpi-unit"> {unit}</span>}</div></div>;
}
function Simulation({c,patch,result,replay,replayResult,snapshot,setSnapshot,onRun,playing,setPlaying,speed,setSpeed,busy,open}){
  const [preset,setPreset]=useState('Isometric');
  const [labels,setLabels]=useState(true);
  const [advanced,setAdvanced]=useState(false);
  const [full,setFull]=useState(false);
  const [cameraCommand,setCameraCommand]=useState(null);
  const sceneCard=useRef(null),viewport=useRef(null);
  const station=preset.startsWith('station:')?preset.split(':')[1]:null;
  const nudge=(action)=>setCameraCommand({action,stamp:performance.now()});
  useEffect(()=>{
    const node=viewport.current;
    function keepWheel(e){e.preventDefault();}
    function keepKeys(e){
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();
        nudge(e.key);
      }
    }
    node.addEventListener('wheel',keepWheel,{passive:false});
    node.addEventListener('keydown',keepKeys);
    return ()=>{node.removeEventListener('wheel',keepWheel);node.removeEventListener('keydown',keepKeys);};
  },[]);
  useEffect(()=>{
    function onFullscreen(){if(!document.fullscreenElement)setFull(false);}
    function escape(e){if(e.key==='Escape' && !document.fullscreenElement)setFull(false);}
    document.addEventListener('fullscreenchange',onFullscreen);
    document.addEventListener('keydown',escape);
    return ()=>{document.removeEventListener('fullscreenchange',onFullscreen);document.removeEventListener('keydown',escape);};
  },[]);
  useEffect(()=>{
    if(!full)return;
    const current=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{document.body.style.overflow=current;};
  },[full]);
  async function toggleFullscreen(){
    if(full){
      if(document.fullscreenElement)await document.exitFullscreen();
      setFull(false);
      return;
    }
    setFull(true);
    try{if(sceneCard.current.requestFullscreen)await sceneCard.current.requestFullscreen();}catch{}
  }
  const more=c.display_unit==='seconds'?60:c.display_unit==='hours'?1/60:1;
  const unit=c.display_unit==='seconds'?'sec':c.display_unit==='hours'?'hr':'min';
  const t=snapshot.system;
  const replaying=!!replayResult;
  const activeConfig=replayResult?.config||c;
  const layout=useMemo(()=>furnished(example(activeConfig)),[activeConfig.tables]);
  const tables=replay.current?.tables||layout;
  const seats=area=>tables.filter(t=>t.area===area).reduce((n,t)=>n+t.seats,0);
  const key=activeConfig.start;
  const seek=(time)=>{if(!replay.current)return;replay.current.seek(time);setSnapshot(replay.current.snapshot());};
  const s=snapshot.resources;
  const chart=snapshot.chart.slice(-100);
  const stationHistory=station?snapshot.chart.filter(row=>row[station]!==undefined).slice(-10):[];
  const queueDelta=stationHistory.length>1?stationHistory.at(-1)[station]-stationHistory[0][station]:null;
  const area=station==='seating'?'indoor':station==='outdoor'?'outdoor':null;
  const areaStats=area?snapshot.byArea?.[area]:null;
  return <div className="workspace sim">
    <div className="view-title home-title"><div><h1>The restaurant floor</h1>
      <p>Watch a service unfold, from the first order to the last table.</p></div>
      <div className="inline actions wrap"><Button icon="report" onClick={()=>open('Reports')} disabled={!result}>View report</Button>
        <Button primary icon="play" onClick={()=>onRun(true)} disabled={busy}>{busy?'Running…':'Run simulation'}</Button></div></div>
    <div className="kpi-grid">
      <KPI icon="clock" label="Simulation clock" value={atClock(key,snapshot.time,true)}/>
      <KPI icon="users" label="People in system" value={t.persons??0}/>
      <KPI icon="table" label="Occupied seats" value={t.seats??0} unit={'/ '+(seats('indoor')+seats('outdoor'))}/>
      <KPI icon="clock" label="Average wait" value={fmt(t.average_wait==null?null:t.average_wait*more)} unit={unit}/>
      <KPI icon="spark" label="Orders picked up" value={t.throughput??0} unit={t.throughput_last_hour!=null?t.throughput_last_hour+' last hour':undefined}/>
    </div>
    <div className="sim-layout">
      <div className="scene-column">
        <section ref={sceneCard} className={'scene-card '+(full?'scene-fullscreen':'')}>
          <div className="scene-header"><div className="scene-heading"><span className={'live-dot '+(playing?'running':'')}/><div><h2>Service replay</h2><span>{replayResult?.name||'Baseline'} · {playing?'Playing':replaying?'Paused':'Ready'}</span></div></div>
            <div className="scene-actions"><select aria-label="Camera preset" value={preset} onChange={e=>setPreset(e.target.value)}>
              <optgroup label="Floor views">{['Isometric','Top view','First person'].map(x=><option key={x}>{x}</option>)}</optgroup>
              <optgroup label="Station views">{Object.entries(stations).map(([k,v])=><option key={k} value={'station:'+k}>{v}</option>)}</optgroup></select>
              <Toggle checked={labels} onChange={setLabels}>Labels</Toggle>
              <button className="square" aria-label={full?'Exit full screen':'Full screen'} title={full?'Exit full screen':'Full screen'} onClick={toggleFullscreen}>{full?'⊡':'⤢'}</button></div></div>
          <div ref={viewport} className="scene" tabIndex={0} role="region" aria-label="Interactive three-dimensional T-Marbouta restaurant" onPointerDown={()=>viewport.current.focus({preventScroll:true})}>
            <Scene replay={replay} tables={tables} config={activeConfig} labels={labels} preset={preset} command={cameraCommand} playing={playing} speed={speed}
              snapshot={snapshot} onSnapshot={setSnapshot} onEnd={()=>setPlaying(false)}/>
            {station&&<aside className="station-float" aria-label="Live station statistics"><strong>{stations[station]}</strong>
              <span>{atClock(key,snapshot.time,true)}</span>
              {areaStats&&<span>{areaStats.seated}/{areaStats.seats} {area} seats occupied · {areaStats.occupied}/{areaStats.total} tables in use</span>}
              {station==='seating'&&<span>{snapshot.chairLoans||0} borrowed chairs in use</span>}
              {s[station]?<><span>{s[station].people??0} {station==='seating'?'people seated or waiting across both areas':'people in service or waiting'}</span><span>{s[station].queue} parties waiting · {s[station].busy}/{s[station].available} {station==='seating'?'seats in use':'order slots in use'}</span>
                <span>Mean queue wait {fmt(s[station].average_wait)} min · {s[station].wait_count??0} queue exits</span>
                {queueDelta!==null&&<span>Queue change {queueDelta>0?'+':''}{queueDelta} parties over {fmt(stationHistory.at(-1).time-stationHistory[0].time)} min</span>}</>:!areaStats&&<span>Waiting for the first station event.</span>}
            </aside>}
            <div className="camera-pad" aria-label="Camera controls">
              <button className="square" aria-label="Zoom in" onClick={()=>nudge('in')}>+</button>
              <button className="square" aria-label="Zoom out" onClick={()=>nudge('out')}>−</button>
              <button className="square" aria-label="Reset camera view" onClick={()=>nudge('reset')}><Icon name="restart" size={16}/></button>
            </div>
            <div className="scene-caption"><span/> {station?stations[station]:preset}<span className="scene-help">{station?'Drag to orbit the station · scroll to zoom':'Drag to orbit · Shift + drag to pan · scroll to zoom'}</span></div>
          </div>
          <div className="transport">
            <button className="square play" title={playing?'Pause':'Play'} aria-label={playing?'Pause':'Play'} disabled={!replaying} onClick={()=>{
              if(snapshot.time>=snapshot.end)seek(0);
              setPlaying(v=>!v);}}><Icon name={playing?'pause':'play'}/></button>
            <button className="square" title="Step to next event" aria-label="Step to next event" disabled={!replaying} onClick={()=>{setPlaying(false);replay.current.step();setSnapshot(replay.current.snapshot());}}><Icon name="step" size={17}/></button>
            <button className="square restart" title="Restart replay" aria-label="Restart replay" disabled={!replaying} onClick={()=>{setPlaying(false);replay.current.reset();seek(0);}}><Icon name="restart" size={17}/></button>
            <input aria-label="Replay timeline" type="range" min="0" max={snapshot.end||1} step=".01" value={snapshot.time} disabled={!replaying}
              onChange={e=>{setPlaying(false);seek(Number(e.target.value));}}/>
            <span className="timeline-time">{atClock(key,snapshot.time,true)}</span>
            <select aria-label="Replay speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>{mph.map(v=><option key={v} value={v}>{v}×</option>)}</select>
          </div>
          <div className="legend floor-legend">{Object.entries(stateNames).map(([k,v])=><span key={k}><i style={{background:colors[k]}}/>{v}</span>)}</div>
        </section>
        <div className="two-col sim-bottom">
          <Panel title="Live queue history"><Chart label={station&&station!=='outdoor'?stations[station]+' queue':'Cashier and dining queues'} compact
            series={(station&&station!=='outdoor'?[station]:['cashier','seating']).map(name=>({name:stations[name],points:chart.map(row=>[row.time,row[name]??0])}))}
            xLabel="Elapsed time (min)" yLabel="Parties waiting"/></Panel>
          <Panel title="Staff activity">
            <div className="queue-list">{Object.keys(stations).filter(k=>!['outdoor','seating'].includes(k)).map(k=>
              <div key={k}><span>{stations[k]}</span><span className="muted">{s[k]?.busy||0}/{s[k]?.available??(activeConfig.capacity[k]*(activeConfig.orders_per_worker?.[k]||1))} order slots in use</span><strong>{s[k]?.queue||0} waiting</strong></div>)}</div>
          </Panel>
        </div>
      </div>
      <aside className="sim-side">
        <Panel title="Run controls" sub="Configure the next simulation." className="controls">
          <Button onClick={()=>{patch('start','08:00');patch('end','19:00');}}>Use 8 AM–7 PM hours</Button>
          <div className="control-mode"><span>RUN MODE</span><div><button className={!advanced?'chosen':''} onClick={()=>setAdvanced(false)}>Animated</button>
            <button className={advanced?'chosen':''} onClick={()=>setAdvanced(true)}>Batch</button></div></div>
          <RunFields c={c} patch={patch} mini/>
          <div className="field-build"><span>RANDOM SEED</span><input aria-label="Random seed" type="number" min="0" max="4294967295" value={c.seed} onChange={e=>patch('seed',Number(e.target.value))}/></div>
          {c.rush_enabled&&<small className="runtime-note">Using the applied hourly arrival profile.</small>}
          <Button primary icon="play" onClick={()=>onRun(!advanced)} disabled={busy}>{advanced?'Run fast batch':'Start animated run'}</Button>
          <button className="text-button control-link" onClick={()=>open('Model setup')}>All model settings <Icon name="arrow" size={15}/></button>
        </Panel>
        <Panel title="Queue monitor" sub="Parties currently waiting" className="queue-side">
          <div className="queue-list">{['cashier','seating'].map(k=><div key={k}><span><i className={'queue-dot '+k}/>{stations[k]}</span><strong>{s[k]?.queue??0}</strong></div>)}</div>
          <small className="runtime-note">{seats('indoor')} indoor seats · {seats('outdoor')} outdoor seats</small>
        </Panel>
      </aside>
    </div>
  </div>;
}
function App(){
  const [settings,setSettings]=useState(null);
  const [assumptions,setAssumptions]=useState(null);
  const [browserWorkspace,setBrowserWorkspace]=useState(false);
  const [tab,setTab]=useState('Simulation'),[result,setResult]=useState(null),[replayResult,setReplayResult]=useState(null);
  const [reportHistory,setReportHistory]=useState([]),[snapshot,setSnapshot]=useState(emptySnapshot);
  const [inputs,setInputs]=useState({}),[scenarios,setScenarios]=useState([]);
  const [playing,setPlaying]=useState(false),[speed,setSpeed]=useState(120),[busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(null),[bootError,setBootError]=useState('');
  const replay=useRef(null),noticeTimer=useRef();
  const workspace=useWorkspace(settings,inputs,scenarios,browserWorkspace);
  function notify(message,error=false){
    setNotice({message,error});clearTimeout(noticeTimer.current);
    if(!error)noticeTimer.current=setTimeout(()=>setNotice(null),5000);
  }
  function open(name){
    setTab(name);
    if(name!=='Simulation')setPlaying(false);
    window.scrollTo({top:0,behavior:'instant'});
  }
  function accept(r){
    setReportHistory(xs=>[r,...xs.filter(x=>x.id!==r.id)]);setResult(r);
    saveReport(r).catch(()=>notify('The run completed, but this browser could not save the report. Export it before closing.',true));
  }
  function initializeReplay(r,t=0){
    const next=new Replay(r);next.seek(t);
    replay.current=next;setReplayResult(r);setSnapshot(next.snapshot());
  }
  useEffect(()=>{
    let active=true;
    Promise.all([api('defaults'),restoreWorkspace(),api('model/assumptions')]).then(([d,{draft:stored,browserOnly},details])=>{
      if(!active)return;
      setBrowserWorkspace(browserOnly);
      setInputs(stored?.inputs||{});
      setAssumptions(details);
      const withOrderLimits=({solo_seating_share,...config})=>({...config,orders_per_worker:{...d.orders_per_worker,...config.orders_per_worker},
        distributions:{...d.distributions,...config.distributions},
        group_sizes:config.group_sizes??d.group_sizes,
        chair_borrowing:config.chair_borrowing??d.chair_borrowing,
        revenue_mode:config.revenue_mode??(config.cost?.revenue>0?'flat':d.revenue_mode)});
      setScenarios((stored?.scenarios||[]).map(s=>({...s,config:withOrderLimits(s.config)})));
      setSettings(withOrderLimits(stored?.config||d));
    }).catch(e=>setBootError(e.message));
    restoreReports().then(saved=>{
      if(!active||!saved.length)return;
      setReportHistory(current=>[...current,...saved.filter(run=>!current.some(existing=>existing.id===run.id))]);
      setResult(current=>current||saved[0]);
      if(!replay.current){
        const animated=saved.find(run=>run.events?.length);
        if(animated)initializeReplay(animated);
      }
    }).catch(()=>{if(active)notify('This browser could not reopen saved reports.',true);});
    return ()=>{active=false;};
  },[]);
  function patch(path,value){
    setSettings(old=>{
      const next=structuredClone(old);
      const ks=path.split('.');
      let p=next;
      for(const k of ks.slice(0,-1))p=p[k];
      p[ks.at(-1)]=value;
      if(path==='distributions.arrival'&&value)next.rush_enabled=false;
      if(['tables','tables.indoor','tables.outdoor'].includes(ks.slice(0,2).join('.'))){
        const seats=area=>Object.entries(next.tables[area]).reduce((sum,[size,count])=>sum+Number(size)*Number(count),0);
        const inside=seats('indoor'),total=inside+seats('outdoor');
        if(total)next.indoor_share=inside/total;
      }
      return next;
    });
  }
  async function applyInput(key,distribution){
    const checked=await api('model/distribution',{process:key,distribution});
    patch('distributions.'+key,checked.distribution);
    setInputs(saved=>({...saved,_applied:{...saved._applied,[key]:checked}}));
    return checked;
  }
  async function runScenario(config,name,stream_salt){
    const r=await api('run',{config,name,stream_salt,animated:false,include_details:true});
    accept(r);return r;
  }
  async function handleRun(animated,configuration=settings,name='Current setup'){
    if(busy)return;
    setNotice(null);setPlaying(false);setBusy(true);
    try{
      const r=await api('run',{config:configuration,animated,name,include_details:true});
      accept(r);
      if(animated){initializeReplay(r);open('Simulation');setPlaying(true);}else{open('Reports');notify('Batch complete · '+r.config.replications+' replications.');}
    }catch(e){notify(e.message,true);}finally{setBusy(false);}
  }
  if(!settings)return <main className="boot"><div className="brand-mark"><Icon name="cube" size={25}/></div><h1>T-Marbouta Simulation Lab</h1><p>{bootError||'Loading model…'}</p></main>;
  return <>
    <header className="app-head"><div className="app-inner">
      <button className="brand" onClick={()=>open('Simulation')}><span className="brand-mark"><Icon name="table" size={26}/></span><span><strong>T-Marbouta</strong><small>RESTAURANT SIMULATION</small></span></button>
      <nav aria-label="Workspace">{tabs.map(([name,i])=><button key={i} className={tab===name?'current':''} aria-current={tab===name?'page':undefined} onClick={()=>open(name)}><Icon name={i} size={17}/><span>{name}</span></button>)}</nav>
      <div className="project-actions workspace-save">
        <button className="btn" onClick={()=>workspace.save()}><Icon name="folder" size={16}/> Save workspace</button>
        <small role="status">{workspace.state}</small>
      </div>
    </div></header>
    {tab==='Simulation'&&<Simulation c={settings} patch={patch} result={result} replay={replay} replayResult={replayResult} snapshot={snapshot}
      setSnapshot={setSnapshot} onRun={handleRun} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed} busy={busy} open={open}/>}
    {tab==='Model setup'&&<Settings c={settings} assumptions={assumptions} patch={patch} applied={inputs._applied} applyInput={applyInput} notify={notify} onRun={handleRun} busy={busy}/>}
    {tab==='Input Analyzer'&&<Analyzer inputs={inputs} setInputs={setInputs} patch={patch} applyInput={applyInput} config={settings} notify={notify}/>}
    {tab==='Scenarios'&&<Scenarios settings={settings} scenarios={scenarios} setScenarios={setScenarios} apply={c=>{setSettings(structuredClone(c));open('Model setup');}}
      runScenario={runScenario} replayScenario={s=>{setSettings(structuredClone(s.config));handleRun(true,s.config,s.name);}} notify={notify} busy={busy}/>}
    {tab==='Reports'&&<>{reportHistory.length>1&&<div className="history"><label>Report run <select value={result?.id||''} onChange={e=>setResult(reportHistory.find(r=>r.id===e.target.value))}>
      {reportHistory.map(x=><option key={x.id} value={x.id}>{x.name} · {x.config.replications} rep · {new Date(x.run_date).toLocaleString()}</option>)}</select></label></div>}
      <Reports result={result} notify={notify}/></>}
    {tab==='Validation'&&<Validation result={result} notify={notify} patch={patch} inputs={inputs} setInputs={setInputs}/>}
    <footer className="footer"><span>T-Marbouta Simulation Lab</span><span>INDE 504 · Discrete-event model</span></footer>
    {notice&&<div className={'toast '+(notice.error?'error':'')} role={notice.error?'alert':'status'}><span className="notice-message">{notice.message}</span><button aria-label="Dismiss notification" onClick={()=>setNotice(null)}>×</button></div>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);

