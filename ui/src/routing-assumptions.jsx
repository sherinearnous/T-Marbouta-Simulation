import React from 'react';
import {Button,Field,NumberInput,Table,fmt} from './shared.jsx';

const routeLabels={sandwich:'Hot only · sandwich',platter:'Hot only · platter',manakish:'Hot only · manakish',
  fries:'Hot only · fries',hot_cold:'Hot + cold',hot_drink:'Hot + drink',cold_drink:'Cold + drink',
  mixed:'Hot + cold + drink',cold:'Cold only',drinks:'Drink only'};

export default function RoutingAssumptions({c,details,patch}){
  const groups={'Hot only':0,'Cold only':0,'Drink only':0,'Hot + cold':0,'Hot + drink':0,'Cold + drink':0,'Hot + cold + drink':0};
  const involved={Hot:0,Cold:0,Drink:0};
  const total=Object.values(c.menu).reduce((sum,w)=>sum+Math.max(0,Number(w)||0),0);
  const percent=value=>total?(100*value/total).toFixed(2)+'%':'—';
  const rows=Object.entries(routeLabels).map(([key,label])=>{
    const tasks=details.routes[key],weight=Math.max(0,Number(c.menu[key])||0);
    const tags=[['Hot',tasks.some(k=>['grill','fryer','assembly'].includes(k))],
      ['Cold',tasks.includes('cold')],['Drink',tasks.includes('drink')]].filter(([,yes])=>yes).map(([name])=>name);
    tags.forEach(name=>{involved[name]+=weight;});
    const group=tags.length===1?tags[0]+' only':tags[0]+tags.slice(1).map(t=>' + '+t.toLowerCase()).join('');
    groups[group]+=weight;
    const invalid=c.menu[key]===''||Number(c.menu[key])<0;
    return [label,<Field label={label+' weight'} error={invalid?'Weight must be a nonnegative number.':null}>
      <NumberInput min={0} step="any" value={c.menu[key]??0} onChange={value=>patch('menu.'+key,value)}/></Field>,
      percent(weight),fmt(details.prices_lbp[key],0),fmt(details.prices_lbp[key]/details.lbp_per_usd,2),details.price_basis[key]];
  });
  const takeaway=c.takeaway_enabled?Number(c.takeaway_share):0;
  const behavior=[
    ['Dine-in',1-takeaway],['Takeaway',takeaway],['Prefer indoor',c.indoor_share],['Prefer outdoor',1-c.indoor_share],
    ['Remake chance',c.remake_enabled?c.remake_probability:0],['Stockout chance',c.stockout_enabled?c.stockout_probability:0],
    ['Leave without eating after pickup',c.leave_enabled?c.leave_probability:0],
  ];
  return <div className="model-assumptions separated">
    <h3>Order mix and operating assumptions</h3>
    <p>Each order is assigned to one combination. The proportions containing hot food, cold food or drinks overlap.</p>
    <div className="form-grid">
      <Table headers={['Order combination','Share of orders']} rows={Object.entries(groups).map(([name,w])=>[name,percent(w)])}/>
      <Table headers={['Includes','Share of orders']} rows={Object.entries(involved).map(([name,w])=>[name,percent(w)])}/>
      <Table headers={['Customer behavior','Active assumption']} rows={behavior.map(([label,v])=>[label,fmt(v*100,2)+'%'])}/>
    </div>
    <p>Customers look for seating together in their preferred area before trying the other area. {c.chair_borrowing?
      'Groups can borrow empty movable chairs from nearby tables in the same area. Each borrowed chair is unavailable at its original table until returned.':
      'Chair borrowing is off.'} Parties wait when a possible arrangement is temporarily unavailable.</p>
    <p>Window {c.start}–{c.end} · {c.mode} · {c.replications} replications · {c.warmup} min warm-up · seed {c.seed}.
      {' '}Arrivals {c.rush_enabled?'use the hourly rate profile':'use the applied interarrival distribution'} with a {c.arrival_multiplier}× multiplier.
      {' '}Queues use {c.discipline==='fifo'?'first in, first out':c.discipline==='smallest'?'smaller parties first':'takeaway first'}.
      {' '}Balking {c.balking_enabled?'at '+c.balk_threshold+' waiting':'off'}. Reneging {c.reneging_enabled?'after '+c.patience+' min':'off'}.</p>
    <p>Hot tasks and cold preparation can overlap. Drink preparation starts after the required food tasks. The Cold Station uses its applied prep distribution, or zero minutes if none is set. In the animation, 50% of hot orders are assigned to collection along the hot counter and 50% to the end pickup point. Cold dishes are handed over at the cold counter.</p>
    <h3>Order weights and receipt prices</h3>
    <p>Weights are normalized to percentages. Receipt estimates use selected checks dated 11 November 2026 and {fmt(details.lbp_per_usd,0)} LBP per USD. Gross sales count fulfilled orders, including those completed after closing during a terminating run. Operating costs use USD.</p>
    <p>{c.revenue_mode==='flat'?'Active pricing uses a fixed USD amount per fulfilled order.':'Active pricing uses the receipt estimates below.'}</p>
    <div><Button onClick={()=>patch('menu',details.receipt_menu)}>Use receipt sample mix</Button></div>
    {!total&&<p className="field-error" role="alert">Enter at least one positive order weight before running the model.</p>}
    <Table headers={['Route','Weight','Share','LBP per order','USD per order','Price basis']} rows={rows}/>
  </div>;
}
