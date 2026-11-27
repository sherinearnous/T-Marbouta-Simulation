import React,{useState} from 'react';
import {api,Button,Chart,Field,fmt,NumberInput,Panel,Table,title} from './shared.jsx';
import {Distribution,distLabel,emptyDistribution} from './settings.jsx';
import {fitCriteria,rankFits} from './fit-ranking.js';

export function parseCsv(text) {
  const rows=[];let row=[],value='',quoted=false;
  text=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'){
      if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&(ch===','||ch==='\n')){
      row.push(value.trim());value='';
      if(ch==='\n'){rows.push(row);row=[];}
    }else value+=ch;
  }
  if(value||row.length)rows.push([...row,value.trim()]);
  return rows.filter(r=>r.some(Boolean));
}
const numbers=text=>text===''?[]:text.replace(/\r/g,'').split(/[,;\n]/).flatMap(part=>{
  const fields=part.trim().split(/\s+/);
  return fields.map(x=>x!==''&&Number.isFinite(Number(x))?Number(x):null);
});
export default function Analyzer({inputs,setInputs,patch,applyInput,config,notify}){
  const [key,setKey]=useState('arrival');
  const {unit='minutes',outliers='keep',bootstrap=0,bins=''}=inputs._options?.[key]||{};
  const [galleryPlot,setGalleryPlot]=useState('density');
  const [fitKey,setFitKey]=useState('');
  const sort=inputs._ranking?.[key]||'square_error';
  const [mode,setMode]=useState('Best fit');
  const [fixed,setFixed]=useState('');
  const [manual,setManual]=useState(emptyDistribution);
  const [csv,setCsv]=useState([]);
  const [column,setColumn]=useState('');
  const [busy,setBusy]=useState(false);
  const [duration,setDuration]=useState(inputs._arrival_options?.duration??660);
  const [width,setWidth]=useState(inputs._arrival_options?.width??30);
  const [days,setDays]=useState(inputs._arrival_options?.days??1);
  const rate=inputs._arrival_model||null;
  const r=inputs._fits?.[key];
  const fits=r?.fits||[];
  const {criterion,ordered,best}=rankFits(fits,sort);
  const empirical=fits.find(x=>x.family.startsWith('empirical'));
  const f=(mode!=='Best fit'&&fits.find(x=>x.family===fitKey))||best||ordered[0]||empirical;
  const chosen=mode==='Selected fit'?f:mode==='Best fit'?best:mode==='Empirical'?empirical:null;
  function setSort(value){
    setInputs(prev=>({...prev,_ranking:{...prev._ranking,[key]:value}}));
    if(mode==='Selected fit')setMode('Best fit');
  }
  function setOption(k,v){
    setInputs(prev=>({...prev,_options:{...prev._options,[key]:{...prev._options?.[key],[k]:v}},
                      _fits:{...prev._fits,[key]:null}}));
  }
  function setData(k,v){
    setInputs(prev=>({...prev,[k]:v,...(k==='offsets'?{_arrival_model:null}:{_fits:{...prev._fits,[k]:null}})}));
  }
  function selectFit(fit){
    setFitKey(fit.family);setManual(fit.distribution);setMode('Selected fit');
  }
  function setArrivalOption(key,value){
    const setters={duration:setDuration,width:setWidth,days:setDays};
    setters[key](value);
    setInputs(prev=>({...prev,_arrival_model:null,_arrival_options:{duration,width,days,[key]:value}}));
  }
  function selectVariable(k){
    setKey(k);setFitKey('');setColumn('');setManual(emptyDistribution());setFixed('');setMode('Best fit');
  }
  async function fit(){
    const text=inputs[key]||'', preset=JSON.stringify(inputs._options?.[key]||{});
    setBusy(true);
    try{
      const fitted=await api('analyze',{values:numbers(text),unit,outliers,bootstrap,histogram_bins:bins===''?null:bins});
      setInputs(prev=>(prev[key]||'')===text&&JSON.stringify(prev._options?.[key]||{})===preset?
        {...prev,_fits:{...prev._fits,[key]:fitted}}:prev);
      setFitKey('');
      const winner=rankFits(fitted.fits,sort).best;
      if(winner&&mode!=='Manual')setManual(winner.distribution);
    }catch(e){notify(e.message,true);}finally{setBusy(false);}
  }
  async function apply(){
    const distribution=mode==='Manual'?manual:mode==='Fixed value'?{family:'fixed',args:[fixed]}:chosen?.distribution;
    if(!distribution){
      notify(r&&mode==='Best fit'?'No fitted candidate has a '+criterion.label+' score. Choose another fit criterion or select a distribution manually.':'Fit a variable first or enter parameters.',true);
      return;
    }
    setBusy(true);
    try{const result=await applyInput(key,distribution);notify(distLabel[key]+' applied · '+result.expression);}
    catch(e){notify(e.message,true);}finally{setBusy(false);}
  }
  async function timeRates(){
    setBusy(true);
    try{
      const offsets=inputs.offsets||'';
      const profile=await api('arrivals',{offsets:numbers(offsets).filter(x=>x!==null),duration,width,days});
      setInputs(prev=>prev.offsets===offsets?{...prev,_arrival_model:profile,_arrival_options:{duration,width,days}}:prev);
    }catch(e){notify(e.message,true);}finally{setBusy(false);}
  }
  const keys=Object.keys(distLabel);
  const histN=r?.summary.count||1;
  const hist=r?.histogram.map(([a,b,n])=>[a,b,n/histN/(r.discrete?1:b-a)])||[];
  const units=r?.quality.output_unit==='count'?'people per party':'min';
  const metricAxis=r?.quality.output_unit==='count'?'Party size (people)':'Duration (min)';
  const galleryChart=(x,kind,compact=false)=>{
    const prefix=distLabel[key]+' · '+title(x.family)+' · ';
    if(kind==='density')return <Chart dialogLabel={prefix+'Histogram and fitted curve'} label={r.discrete?'Observed mass & fitted PMF':'Observed density & fitted PDF'} compact={compact} bars={hist}
      series={[{name:'Fitted distribution',points:x.plots.density,dots:r.discrete}]} barLabel="Observed histogram" xLabel={metricAxis}
      yLabel={r.discrete?'Probability mass':'Density (per min)'}/>;
    if(kind==='cdf')return <Chart dialogLabel={prefix+'Cumulative distribution'} label="Fitted & empirical CDF" compact={compact}
      series={[{name:'Fitted',points:x.plots.cdf},{name:'Observed',points:r.empirical_cdf}]} xLabel={metricAxis} yLabel="Cumulative probability"/>;
    if(kind==='qq')return <Chart dialogLabel={prefix+'Quantile–quantile plot'} label="Quantile–quantile plot" compact={compact} diagonal series={[{points:x.plots.qq,dots:true}]}
      xLabel={'Fitted quantile ('+units+')'} yLabel={'Observed quantile ('+units+')'}/>;
    return <Chart dialogLabel={prefix+'Probability–probability plot'} label="Probability–probability plot" compact={compact} diagonal series={[{points:x.plots.pp,dots:true}]}
      xLabel="Fitted cumulative probability" yLabel="Observed cumulative probability"/>;
  };
  return <div className="workspace">
    <div className="view-title"><div><h1>Input Analyzer</h1><p>Paste or import your observations. Fits update the model when you press Apply to model.</p></div></div>
    <div className="two-col">
      <Panel title="Process observations" sub="Your observations are saved in this workspace.">
        <div className="form-grid">
          <Field label="Variable"><select value={key} onChange={e=>selectVariable(e.target.value)} disabled={busy}>{keys.map(k=><option key={k} value={k}>{distLabel[k]}</option>)}</select></Field>
          <Field label="Incoming units"><select value={unit} onChange={e=>setOption('unit',e.target.value)}>{['seconds','minutes','hours'].map(k=><option key={k}>{k}</option>)}</select></Field>
          <Field label="Outlier handling"><select value={outliers} onChange={e=>setOption('outliers',e.target.value)}><option value="keep">Flag IQR outliers</option><option value="drop">Drop IQR outliers</option></select></Field>
          <Field label="KS bootstrap draws (0–199)"><NumberInput value={bootstrap} onChange={v=>setOption('bootstrap',v)} min="0" max="199"/></Field>
          <Field label="Histogram bins (optional)" hint="Changing bins can change the square-error order."><NumberInput value={bins} onChange={v=>setOption('bins',v)} min="4" max="80"/></Field>
        </div>
        <Field label="Import a CSV column"><input type="file" accept=".csv,text/csv" onChange={async e=>{
          const file=e.target.files[0];
          if(!file)return;
          try{
            const rows=parseCsv(await file.text());
            if(rows.length<2){notify('Provide a CSV header and at least one data row.',true);return;}
            setCsv(rows);
            setColumn(rows[0].length===1?'0':'');
            if(rows[0].length===1)setData(key,rows.slice(1).map(row=>row[0]||'').join('\n'));
          }catch(err){notify(err.message,true);}
        }}/></Field>
        {!!csv.length&&<Field label="CSV column"><select value={column} onChange={e=>{setColumn(e.target.value);if(e.target.value!=='')setData(key,csv.slice(1).map(row=>row[+e.target.value]||'').join('\n'));}}>
          <option value="">Select column</option>{csv[0].map((v,i)=><option value={i} key={i}>{v}</option>)}</select></Field>}
        <Field label="Observations"><textarea rows="6" placeholder="Paste one value per line" value={inputs[key]||''} onChange={e=>setData(key,e.target.value)}/></Field>
        <Button primary onClick={fit} disabled={busy||!(inputs[key]||'').trim()}>{busy?'Working…':'Fit variable'}</Button>
      </Panel>
      <Panel title="Model distribution" sub="Fitted duration parameters are expressed in minutes.">
        <Field label="Fit criterion" hint={'Best fit uses the '+criterion.direction+' available '+criterion.label+' score. Press Apply to model to use the chosen distribution.'}>
          <select value={sort} onChange={e=>setSort(e.target.value)}>
            {Object.entries(fitCriteria).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        {chosen&&<div className="callout"><strong>{title(chosen.family)}</strong>
          <span>{mode==='Best fit'?'Best by '+criterion.label+' · '+fmt(criterion.score(chosen),7):mode==='Empirical'?'Empirical distribution':'Selected candidate'}</span><code>{chosen.arena}</code></div>}
        {r&&mode==='Best fit'&&!best&&<p className="muted">No candidate has a score for this criterion. Choose another criterion or select a candidate from the ranking.</p>}
        <Field label="Selection mode"><select value={mode} onChange={e=>setMode(e.target.value)}>{['Selected fit','Best fit','Empirical','Fixed value','Manual'].map(x=><option key={x}>{x}</option>)}</select></Field>
        {mode==='Fixed value'&&<Field label="Fixed value (minutes)"><NumberInput value={fixed} onChange={setFixed} step="any" min="0"/></Field>}
        {mode==='Manual'&&<Distribution value={manual} onChange={setManual}/>}
        <Button primary onClick={apply} disabled={busy}>Apply to model</Button>
        <small>Active in Model setup · {key==='arrival'&&config.rush_enabled?'Hourly arrival profile':
          config.distributions[key]?(JSON.stringify(inputs._applied?.[key]?.distribution)===JSON.stringify(config.distributions[key])?
          inputs._applied[key].expression:title(config.distributions[key].family)):'Awaiting input'}</small>
        {r&&<><h3>Cleaned sample</h3><div className="stat-grid">{Object.entries(r.summary).map(([k,v])=><div key={k}><span>{title(k)}</span><strong>{fmt(v,4)}</strong></div>)}</div>
          <p className="muted">{r.quality.invalid} invalid or missing · {r.quality.outliers_flagged} flagged · {r.quality.outliers_removed} removed</p></>}
      </Panel>
    </div>
    {r&&<><Panel title="Candidate rankings" sub={'Ranked by '+criterion.label+'. Square error compares '+r.histogram.length+' histogram bins. Small chi-square groups are pooled. Candidates without a score appear after scored fits.'}>
      {(sort==='chi_statistic'||sort==='chi_p'||sort==='ks_p')&&<p className="muted">
        {sort.startsWith('chi')?'Chi-square comparisons depend on the bins and degrees of freedom shown in the table.':'KS p-values use the test method shown in each candidate’s diagnostics.'}
      </p>}
      <Table headers={['Distribution','Square error','χ²','df','χ² p','KS D','KS p','AIC','BIC']} rows={[...ordered,...(empirical?[empirical]:[])].map(x=>
        Object.assign([<button className="text-button" onClick={()=>{selectFit(x);}}>{x===empirical?'Empirical reference':title(x.family)}</button>,fmt(x.square_error,7),fmt(x.chi.statistic,4),fmt(x.chi.df),fmt(x.chi.p,4),fmt(x.ks.statistic,4),fmt(x.ks.p,4),fmt(x.aic),fmt(x.bic)],{highlight:x===best}))}/>
    </Panel>
    <Panel title="Compare fitted curves" sub="The gallery follows the selected ranking above. Select a model to see all four diagnostics."
      action={<select aria-label="Gallery chart type" value={galleryPlot} onChange={e=>setGalleryPlot(e.target.value)}>
        <option value="density">Density / mass</option><option value="cdf">Cumulative distribution</option><option value="qq">Q–Q</option><option value="pp">P–P</option>
      </select>}>
      <div className="fit-gallery">{[...ordered,...(empirical?[empirical]:[])].map((x,i)=><article key={x.family} className={'fit-card '+(x===best?'best-fit':'')}>
        <span className="fit-rank">{x===empirical?'Empirical reference':Number.isFinite(criterion.score(x))?'Rank '+(i+1):'Score unavailable'}</span>
        <strong>{title(x.family)}</strong>
        <span>{criterion.label} {fmt(criterion.score(x),7)} · χ² p {fmt(x.chi.p,4)} · KS p {fmt(x.ks.p,4)}</span>
        {galleryChart(x,galleryPlot,true)}
        <button className="text-button" onClick={()=>{selectFit(x);document.getElementById('fit-diagnostics')?.scrollIntoView({block:'start'});}}>
          View {title(x.family)} diagnostics
        </button>
      </article>)}</div>
    </Panel>
    <div id="fit-diagnostics">
    <Panel title={title(f.family)+' diagnostics'} sub={f.ks.method} action={<select value={f.family} onChange={e=>{selectFit(fits.find(x=>x.family===e.target.value));}}>{fits.map(x=><option key={x.family} value={x.family}>{title(x.family)}</option>)}</select>}>
      <code className="expression">{f.arena}</code>
      <div className="two-col plot-columns">
        {['density','cdf','qq','pp'].map(k=><React.Fragment key={k}>{galleryChart(f,k)}</React.Fragment>)}
      </div>
    </Panel></div>
    <Panel title="Independence diagnostics" sub={'Median runs test p = '+fmt(r.independence.runs_p,4)+' · '+r.independence.ties_removed+' median ties removed'}>
      <Chart label="Autocorrelation by lag" bars={r.independence.acf.map(([k,v])=>[k-.22,k+.22,v])} threshold={r.independence.bound} xLabel="Lag (observations)" yLabel="Autocorrelation"/>
    </Panel></>}
    <Panel title="Time-varying arrival rates" sub="Enter minutes since opening from equally observed days. Estimate a piecewise Poisson rate and test a constant rate.">
      <div className="form-grid"><Field label="Observation window · min"><NumberInput value={duration} onChange={v=>setArrivalOption('duration',v)} min="1" max="1440"/></Field>
        <Field label="Interval width · min"><NumberInput value={width} onChange={v=>setArrivalOption('width',v)} min=".5" step="any"/></Field>
        <Field label="Fully observed days"><NumberInput value={days} onChange={v=>setArrivalOption('days',v)} min="1" step="1"/></Field></div>
      <Field label="Arrival offsets"><textarea rows="3" value={inputs.offsets||''} onChange={e=>setData('offsets',e.target.value)}/></Field>
      <div className="inline wrap">
        <Button primary onClick={timeRates} disabled={busy||!(inputs.offsets||'').trim()}>Estimate arrival rates</Button>
        {rate&&<Button onClick={()=>{patch('arrival_rates',rate.arrival_rates);patch('rush_enabled',true);notify('Hourly arrival profile applied.');}}>Apply arrival profile to model</Button>}</div>
      {rate&&<><p className="muted">Constant-rate test p = {fmt(rate.stationarity.p,5)} · {rate.stationarity.method} · pooled rate {fmt(rate.stationary_per_hour)} parties/hr</p>
        <Chart label="Estimated arrival profile" bars={rate.intervals.map(x=>[x.start,x.end,x.per_hour])} xLabel="Minute since opening" yLabel="Parties/hr"/>
        <Table headers={['Start','End','Count','Exposure (min)','Rate (/hr)']} rows={rate.intervals.map(x=>[x.start,x.end,x.count,x.exposure,fmt(x.per_hour,4)])}/></>}
    </Panel>
  </div>;
}

