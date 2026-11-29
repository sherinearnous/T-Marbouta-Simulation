import React,{useState} from 'react';
import {Button,Field,JsonField,NumberInput,Panel,Table,Toggle,fmt,title} from './shared.jsx';
import RoutingAssumptions from './routing-assumptions.jsx';

const families={fixed:[1],normal:[1,.2],lognormal:[0,.35],exponential:[1],gamma:[2,1],weibull:[2,1],erlang:[2,1],
  beta:[2,3],triangular:[0,1,2],uniform:[0,2],poisson:[2],geometric:[.4],negative_binomial:[3,.5],
  empirical_discrete:[],empirical_continuous:[]};
const params={fixed:['Value'],normal:['Mean','Std dev'],lognormal:['Log mean','Log std dev'],exponential:['Mean'],
  gamma:['Shape','Scale'],weibull:['Shape','Scale'],erlang:['Integer shape','Exponential mean'],beta:['First shape','Second shape'],
  triangular:['Min','Mode','Max'],uniform:['Min','Max'],poisson:['Mean'],geometric:['Probability'],negative_binomial:['Shape','Probability']};
export const distLabel={arrival:'Interarrivals',cashier:'Payment at cashier',grill:'Grill prep',fryer:'Fry prep',
  assembly:'Assembly / toasting prep',cold:'Cold Station prep',drink:'Drink prep',dining:'Dining'};
export const staffLabel={cashier:'Cashier',grill:'Grill',fryer:'Fryer',assembly:'Assembly / Toasting',cold:'Cold Station',drink:'Drink Station'};
export const emptyDistribution=()=>({family:'fixed',args:['']});

export function Distribution({value:d,onChange,unit='minutes',count=false}){
  const factor=count?1:unit==='seconds'?60:unit==='hours'?1/60:1;
  const scaleFields={fixed:[0],normal:[0,1],exponential:[0],gamma:[1],weibull:[1],erlang:[1],triangular:[0,1,2],uniform:[0,1]};
  const isEmp=d.family.startsWith('empirical');
  return <div className="dist-controls">
    <Field label="Family"><select value={d.family} onChange={e=>{const f=e.target.value;onChange(f.startsWith('empirical')?{family:f,values:[],weights:[]}:{family:f,args:families[f].map(()=>'')});}}>
      {Object.keys(families).map(f=><option key={f} value={f}>{title(f)}</option>)}</select></Field>
    {isEmp?<><JsonField label={'Values · '+(count?'count':unit)} value={d.values.map(v=>v*factor)} onChange={v=>onChange({...d,values:v.map(x=>x/factor)})} rows={2}/>
      <JsonField label="Weights" value={d.weights||d.values.map(()=>1)} onChange={v=>onChange({...d,weights:v})} rows={2}/></>:
      <>{(d.args||[]).map((x,i)=>{const f=scaleFields[d.family]?.includes(i)?factor:1;const logShift=d.family==='lognormal'&&i===0?Math.log(factor):0;
        const changed=(v)=>onChange({...d,args:d.args.map((a,j)=>j===i?(v===''?'':(v-logShift)/f):a)});
        return <Field label={params[d.family][i]} key={i}><NumberInput value={Number.isFinite(x)?+(x*f+logShift).toPrecision(9):x} step="any" onChange={changed}/></Field>;})}
        <Field label="Location shift"><NumberInput value={+(factor*(d.loc||0)).toPrecision(9)} step="any" onChange={v=>onChange({...d,loc:v/factor})}/></Field>
        <Field label="Scale multiplier"><NumberInput value={d.scale??1} min="0.000001" step="any" onChange={v=>onChange({...d,scale:v})}/></Field></>}
  </div>;
}
export function RunFields({c,patch,mini=false}){
  const factor=c.display_unit==='seconds'?60:c.display_unit==='hours'?1/60:1;
  return <div className={'form-grid '+(mini?'mini':'')}>
    <Field label="Opening time"><input type="time" value={c.start} onChange={e=>patch('start',e.target.value)}/></Field>
    <Field label="Closing time"><input type="time" value={c.end} onChange={e=>patch('end',e.target.value)}/></Field>
    <Field label="Replications"><NumberInput min="1" max="2000" value={c.replications} onChange={v=>patch('replications',v)}/></Field>
    <Field label={'Warm-up · '+c.display_unit}><NumberInput min="0" step="any" value={c.warmup*factor} onChange={v=>patch('warmup',v/factor)}/></Field>
    {!mini&&<>
      <Field label="Simulation mode"><select value={c.mode} onChange={e=>patch('mode',e.target.value)}><option value="terminating">Terminating · drain at close</option><option value="steady">Steady state · fixed cutoff</option></select></Field>
      <Field label="Random seed"><NumberInput min="0" max="4294967295" value={c.seed} onChange={v=>patch('seed',v)}/></Field>
      <Field label="Control display unit"><select value={c.display_unit} onChange={e=>patch('display_unit',e.target.value)}>{['seconds','minutes','hours'].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Report base unit" hint="Category tables use this unit. Raw events and analysis use minutes."><select value={c.base_unit||'minutes'} onChange={e=>patch('base_unit',e.target.value)}>{['seconds','minutes','hours'].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Batch means count"><NumberInput min="0" step="1" value={c.batch_means} onChange={v=>patch('batch_means',v)}/></Field>
      <Field label={'Time-series interval · '+c.display_unit}><NumberInput value={c.sample_interval*factor} min={.1*factor} step="any" onChange={v=>patch('sample_interval',v/factor)}/></Field>
      <Toggle checked={c.crn} onChange={v=>patch('crn',v)}>Common random numbers</Toggle>
      <Toggle checked={c.antithetic} onChange={v=>patch('antithetic',v)}>Antithetic variates</Toggle>
    </>}
  </div>;
}
function GroupMix({c,patch,maxSize=12}){
  const weights=c.group_sizes||{'1':1};
  const total=Object.values(weights).reduce((sum,n)=>sum+Math.max(0,Number(n)||0),0);
  const maxSeats=Math.max(0,...Object.values(c.tables).flatMap(area=>Object.entries(area)
    .filter(([,count])=>count>0).map(([seats])=>Math.max(1,Number(seats)-c.seat_spacing))));
  const tooLarge=Object.entries(weights).some(([size,value])=>value>0&&Number(size)>maxSeats);
  const dineIn=!c.takeaway_enabled||c.takeaway_share<1;
  return <div className="separated">
    <h3>Arrival group mix</h3>
    <p className="muted">Set relative weights for the group sizes you want. For example, weights of 70 for one person and 30 for two people make 30% of arrivals pairs. Each arrival is one party with one order. Dine-in groups stay together and use one seat per person.</p>
    {!total&&<p className="field-error" role="alert">Give at least one group size a positive weight.</p>}
    {tooLarge&&dineIn&&<p className="callout">The largest table has {maxSeats} usable seats before borrowing.
      {' '}{c.chair_borrowing?'Larger groups need a table that can fit them with borrowed chairs.':'Larger groups leave after pickup.'}</p>}
    <div className="form-grid">
      {Array.from({length:maxSize},(_,i)=>{
        const size=i+1,weight=weights[size]??0;
        const invalid=weight===''||!Number.isFinite(Number(weight))||Number(weight)<0;
        return <Field key={size} label={size===1?'1 person weight':size+' people weight'}
          error={invalid?'Enter a nonnegative weight.':null} hint={total?fmt(100*(invalid?0:Number(weight))/total,2)+'% of arrivals':'—'}>
          <NumberInput min={0} step="any" value={weight} onChange={v=>patch('group_sizes',{...weights,[size]:v})}/>
        </Field>;
      })}
    </div>
  </div>;
}

export default function Settings({c,assumptions,patch,applied,applyInput,notify,onRun,busy}){
  const [process,setProcess]=useState('arrival');
  const [draft,setDraft]=useState(null),[saving,setSaving]=useState(false);
  const group=(label,path,props={})=>{
    const value=path.split('.').reduce((a,k)=>a?.[k],c);
    const invalid=value===''||value<props.min||value>props.max||(props.step===1&&!Number.isInteger(Number(value)));
    const range=props.max!==undefined?'between '+props.min+' and '+props.max:props.min!==undefined?'at least '+props.min:null;
    const error=invalid?label+' must be '+(props.step===1?'a whole number':'a number')+(range?' '+range:'')+'.':null;
    return <Field key={path} label={label} error={error}><NumberInput {...props} value={value} onChange={v=>patch(path,v)}/></Field>;
  };
  const toggle=(label,key)=><Toggle key={key} checked={c[key]} onChange={v=>patch(key,v)}>{label}</Toggle>;
  return <div className="workspace settings">
    <div className="view-title"><div><h1>Model setup</h1><p>Set run conditions, routing rules and resource capacity.</p></div><div className="inline"><Button primary icon="play" onClick={()=>onRun(false)} disabled={busy}>Run batch</Button></div></div>
    <div className="two-col">
      <Panel title="Run configuration"><RunFields c={c} patch={patch}/><div className="form-grid separated">
        {['project','analyst'].map(k=><Field key={k} label={title(k)}><input value={c[k]} onChange={e=>patch(k,e.target.value)}/></Field>)}</div>
      </Panel>
      <Panel title="Arrival & routing">
        <div className="form-grid">{group('Arrival multiplier','arrival_multiplier',{step:.1,min:.01})}
          <Field label="Queue discipline"><select value={c.discipline} onChange={e=>patch('discipline',e.target.value)}><option value="fifo">First in, first out</option><option value="smallest">Smaller parties first</option><option value="takeaway">Takeaway first</option></select></Field>
          {toggle('Time-varying Poisson arrivals','rush_enabled')}{toggle('Special-event surge','surge_enabled')}
          {toggle('Takeaway split','takeaway_enabled')}
          {group('Takeaway share (0–1)','takeaway_share',{step:.01,min:0,max:1})}
          {group('Indoor preference (0–1)','indoor_share',{step:.01,min:0,max:1})}
        </div>
        <div className="form-grid separated">
          <JsonField label="Arrival rates" hint="[minutes after opening, parties per hour]" value={c.arrival_rates} onChange={v=>patch('arrival_rates',v)} rows={5}/>
          <JsonField label="Surge window" hint="[start minute, end minute, multiplier]" value={c.surge} onChange={v=>patch('surge',v)} rows={5}/>
        </div>
        <GroupMix c={c} patch={patch} maxSize={assumptions?.max_group_size}/>
      </Panel>
      <Panel title="Resources & seating" sub={'Seating preference · '+(100*c.indoor_share).toFixed(2)+'% indoors · '+(100*(1-c.indoor_share)).toFixed(2)+'% outdoors'}>
        <div className="form-grid">{Object.keys(staffLabel).map(k=>group(staffLabel[k]+' workers','capacity.'+k,{min:1,max:100,step:1}))}
          {group('Occupancy limit · people (0 = off)','occupancy_limit',{min:0,step:1})}
          {group('Seats blocked per table','seat_spacing',{min:0,step:1})}
        </div>
        <div className="separated">
          {toggle('Borrow chairs from nearby tables','chair_borrowing')}
          <p className="muted">Groups can add up to {assumptions?.chair_borrowing?.max_extra??2} spare chairs per table. Chairs come from the same dining area and return when the group leaves.</p>
        </div>
        <div className="separated">
          <h3>Simultaneous orders per worker</h3>
          <div className="form-grid">{Object.keys(staffLabel).map(k=>group(staffLabel[k]+' orders per worker','orders_per_worker.'+k,{min:1,max:100,step:1}))}</div>
        </div>
        <div className="form-grid separated">{Object.entries(c.tables).map(([zone,x])=><div key={zone}><h3>{title(zone)} · {Object.entries(x).reduce((n,[s,v])=>n+s*v,0)} seats</h3><div className="form-grid mini">
          {Object.keys(x).map(k=>group(k+' seats','tables.'+zone+'.'+k,{min:0,step:1}))}</div></div>)}</div>
        <div className="form-grid separated">
          <JsonField label="Workers scheduled by station" value={c.schedule} onChange={v=>patch('schedule',v)} hint={'Example {"cashier":[[0,1],[240,2]]}. Offsets in minutes.'}/>
          <JsonField label="Mean time to failure & repair" value={c.failures} onChange={v=>patch('failures',v)} hint={'Example {"fryer":[120,10]}. Both in minutes.'}/>
          {toggle('Resource failures','failures_enabled')}
        </div>
      </Panel>
      <Panel title="Customer behavior & costs">
        <div className="form-grid">
          {toggle('Balking','balking_enabled')}{toggle('Reneging','reneging_enabled')}
          {group('Balk queue threshold','balk_threshold',{min:0,step:1})}{group('Queue patience · min','patience',{min:0,step:.5})}
          {toggle('Order remakes','remake_enabled')}{group('Remake probability','remake_probability',{min:0,max:1,step:.01})}
          {toggle('Out of stock','stockout_enabled')}{group('Stockout probability','stockout_probability',{min:0,max:1,step:.01})}
          {toggle('Leave without eating','leave_enabled')}{group('Leave probability','leave_probability',{min:0,max:1,step:.01})}
          {group('Wait service target · min','service_target',{min:.1,step:.5})}
        </div>
        <div className="form-grid separated">
          <Field label="Revenue pricing"><select value={c.revenue_mode} onChange={e=>patch('revenue_mode',e.target.value)}>
            <option value="receipt">Receipt-based route prices</option><option value="flat">Fixed USD revenue per order</option>
          </select></Field>
          {Object.keys(c.cost).filter(k=>k!=='revenue'||c.revenue_mode==='flat').map(k=>group(title(k)+' · USD'+(k==='wage'||k==='table_hour'?'/hr':' per order'),'cost.'+k,{min:0,step:.1}))}
        </div>
      </Panel>
    </div>
    <Panel title="Model inputs" sub="Applied inputs are used by the next run. Cashier time includes ordering and payment."
      action={<select aria-label="Model input to edit" value={process} onChange={e=>{setProcess(e.target.value);setDraft(null);}}>
        {Object.entries(distLabel).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>}>
      <Table headers={['Input','Active model value']} rows={[
        ...Object.entries(distLabel).map(([k,label])=>{
          const d=c.distributions[k],known=applied?.[k];
          const value=JSON.stringify(known?.distribution)===JSON.stringify(d)?known?.expression:JSON.stringify(d);
          return [label,k==='arrival'&&c.rush_enabled?'Hourly arrival profile':d?<code>{value}</code>:k==='cold'?'0 min until a distribution is applied':'Awaiting input'];
        }), ['Dispose customers','On exit'] ]}/>
      <Distribution key={process} value={draft||c.distributions[process]||emptyDistribution()} unit={c.display_unit} onChange={setDraft}/>
      <Button onClick={async ()=>{
        if(!draft)return;
        setSaving(true);
        try{await applyInput(process,draft);setDraft(null);notify('Saved '+distLabel[process]+'.');}
        catch(e){notify(e.message,true);}finally{setSaving(false);}
      }} disabled={!draft||saving}>Save model input</Button>
      {assumptions&&<RoutingAssumptions c={c} details={assumptions} patch={patch}/>}
    </Panel>
  </div>;
}

