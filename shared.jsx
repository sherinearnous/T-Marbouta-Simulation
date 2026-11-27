import React,{useEffect,useId,useRef,useState} from 'react';

export const fmt=(x,d=2)=>x===null || x===undefined || !Number.isFinite(Number(x))?'—':Number(x).toLocaleString('en-US',{maximumFractionDigits:d});
export const title=(x)=>String(x).replaceAll('_',' ').replaceAll('negative binomial','negative binomial').replace(/^./,s=>s.toUpperCase());
export function atClock(start,t,seconds=false){
  const [h,m]=start.split(':').map(Number);
  const total=Math.max(0,Math.floor((h*60+m+t)*60+1e-7));
  const pad=v=>String(v).padStart(2,'0');
  const day=Math.floor(total/86400)-Math.floor((h*60+m)/1440);
  const hour=Math.floor(total/3600)%24;
  return (hour%12||12)+':'+pad(Math.floor(total/60)%60)+(seconds?':'+pad(total%60):'')+(hour<12?' AM':' PM')+(day?' +' +day+'d':'');
}
export async function api(path,body){
  const r=await fetch('/api/'+path, body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok){
    let err={detail:r.statusText};
    try{err=await r.json();}catch{}
    throw new Error(typeof err.detail==='string'?err.detail:JSON.stringify(err.detail));
  }
  return r.json();
}
const iconPaths={
  cube:'M12 2l9 5v10l-9 5-9-5V7l9-5z M3 7l9 5 9-5 M12 12v10',
  chart:'M3 3v18h18 M6 16l4-5 4 2 6-7',
  tune:'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
  layers:'M12 3l9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  report:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',
  check:'M12 22s7-3 7-9V5l-7-3-7 3v8c0 6 7 9 7 9z M9 12l2 2 4-4',
  play:'M8 5l11 7-11 7z', pause:'M9 5v14 M15 5v14', step:'M7 5l9 7-9 7z M19 5v14',
  restart:'M4 11a8 8 0 1 1 3 7 M4 5v6h6', download:'M12 4v11 M8 11l4 4 4-4 M4 17v4h16v-4',
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-4 M17 3a4 4 0 0 1 0 8',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3 2',
  table:'M4 6h16v4H4z M6 10v9 M18 10v9', spark:'M13 2L4 14h7l-1 8 10-12h-7z',
  arrow:'M5 12h14 M13 6l6 6-6 6', folder:'M3 6h7l2 2h9v12H3z',
};
export function Icon({name,size=18}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={iconPaths[name]||iconPaths.cube}/></svg>;}
export function Field({label,children,hint,error}){
  const id=useId();
  const input=React.isValidElement(children)?React.cloneElement(children,{
    'aria-label':children.props['aria-label']||label,
    'aria-describedby':hint||error?id:children.props['aria-describedby'],
    'aria-invalid':error?true:children.props['aria-invalid'],
  }):children;
  return <label className="field"><span>{label}</span>{input}{error?<small id={id} className="field-error" role="alert">{error}</small>:hint&&<small id={id}>{hint}</small>}</label>;
}
export function Panel({title:heading,sub,children,action,className=''}){return <section className={'panel '+className}><div className="panel-head"><div><h2>{heading}</h2>{sub&&<p>{sub}</p>}</div>{action}</div>{children}</section>;}
export function Button({children,icon,primary=false,...props}){return <button className={'btn '+(primary?'primary':'')} {...props}>{icon&&<Icon name={icon} size={16}/>} {children}</button>;}
export function Table({headers,rows,empty="No results yet."}){
  if(!rows?.length)return <p className="empty">{empty}</p>;
  return <div className="table-scroll"><table><thead><tr>{headers.map((x,i)=><th key={i}>{x}</th>)}</tr></thead>
    <tbody>{rows.map((r,i)=><tr key={i} className={r.highlight?'highlight':''}>{[...r].map((x,j)=><td key={j}>{x??'—'}</td>)}</tr>)}</tbody></table></div>;
}
export function ChartExpansion({label,children,expandedContent=children}){
  const dialog=useRef(null),trigger=useRef(null);
  const heading=useId();
  const [open,setOpen]=useState(false);
  function expand(){
    if(dialog.current.open)return;
    dialog.current.showModal();
    setOpen(true);
  }
  useEffect(()=>{
    if(!open)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{document.body.style.overflow=previous;};
  },[open]);
  return <div className="chart-expandable">
    <div className="chart-preview" onClick={expand}>{children}</div>
    <button ref={trigger} className="chart-expand-button" type="button" aria-label={'Expand '+label} title="Expand chart"
      onClick={expand}>⤢</button>
    <dialog ref={dialog} className="chart-dialog" aria-labelledby={heading} onClose={()=>{
      setOpen(false);trigger.current?.focus({preventScroll:true});
    }} onClick={e=>{if(e.target===e.currentTarget)dialog.current.close();}}>
      {open&&<div className="chart-dialog-content">
        <header><h2 id={heading}>{label}</h2><button autoFocus type="button" className="btn" onClick={()=>dialog.current.close()}>Close chart</button></header>
        {expandedContent}
      </div>}
    </dialog>
  </div>;
}

export function Chart({dialogLabel,...props}){
  if(!props.series?.some(s=>s.points.length)&&!props.bars?.length&&!props.whiskers?.length&&!props.band?.lower?.length){
    return <div className="chart empty">{props.label} · No observations</div>;
  }
  return <ChartExpansion label={dialogLabel||props.label||'Simulation chart'}
    expandedContent={<ChartDrawing {...props} label="" compact={false} expanded/>}>
    <ChartDrawing {...props}/>
  </ChartExpansion>;
}

function ChartDrawing({label,series=[],bars=[],barLabel='',whiskers=[],band,diagonal=false,threshold=null,compact=false,xLabel='',yLabel='',expanded=false}){
  const palette=['#387765','#cf8e57','#6769a1','#c86e55','#809293'];
  const normalized=series.map(s=>({...s,points:s.points.filter(p=>p.every(x=>typeof x==='number'&&Number.isFinite(x)))}));
  const coords=[...normalized.flatMap(s=>s.points),...bars.flatMap(p=>[[p[0],0],[p[1],p[2]]]),...whiskers.flatMap(([x,a,b])=>[[x,a],[x,b]]),...(band?.lower||[]),...(band?.upper||[]),...(threshold==null?[]:[[0,threshold],[0,-threshold]])];
  const [hover,setHover]=useState(null);
  const [zoom,setZoom]=useState(null),[draft,setDraft]=useState(null),[axisError,setAxisError]=useState('');
  const [xCount,setXCount]=useState(5),[yCount,setYCount]=useState(5);
  const [selection,setSelection]=useState(null);
  const svg=useRef(null),pinch=useRef(null),drag=useRef(null),clipId=useId();
  const hasData=coords.length>0;
  useEffect(()=>{
    const plot=svg.current;
    if(!expanded||!plot)return;
    const handleWheel=event=>pinch.current?.(event);
    plot.addEventListener('wheel',handleWheel,{passive:false});
    return ()=>plot.removeEventListener('wheel',handleWheel);
  },[expanded,hasData]);
  if(!hasData)return <div className="chart empty">{label} · No observations</div>;
  const W=expanded?760:compact?410:520,H=expanded?390:compact?128:220;
  const L=yLabel?60:45,R=expanded?26:17,T=14,B=39;
  const xmin=Math.min(...coords.map(p=>p[0])),xmax=Math.max(...coords.map(p=>p[0]));
  const ymin=Math.min(0,...coords.map(p=>p[1])),ymax=Math.max(...coords.map(p=>p[1]));
  const full=[xmin,xmax===xmin?xmin+1:xmax,ymin,ymax===ymin?ymin+1:ymax];
  const [x0,x1,y0,y1]=zoom||full;
  const limits=draft||[x0,x1,y0,y1];
  const xx=x=>L+(x-x0)/(x1-x0||1)*(W-L-R);
  const yy=y=>T+(y1-y)/(y1-y0||1)*(H-T-B);
  const px=pair=>xx(pair[0])+','+yy(pair[1]);
  const ticks=count=>Array.from({length:count},(_,i)=>i/(count-1));
  const tickLabel=(value,step,minDigits)=>{
    const digits=Math.max(minDigits,Math.ceil(-Math.log10(step)));
    const precision=Math.max(2,Math.min(14,Math.ceil(Math.log10(Math.abs(value)/step))+1));
    return digits>6&&value!==0?value.toExponential(precision):fmt(value,Math.min(digits,6));
  };
  const detailValue=value=>value!==0&&Math.abs(value)<.00001?value.toExponential(5):fmt(value,6);
  const fromX=x=>x0+(x-L)/(W-L-R)*(x1-x0);
  const fromY=y=>y1-(y-T)/(H-T-B)*(y1-y0);
  const inPlot=p=>p.x>=L&&p.x<=W-R&&p.y>=T&&p.y<=H-B;
  const clamp=p=>({x:Math.max(L,Math.min(W-R,p.x)),y:Math.max(T,Math.min(H-B,p.y))});
  function svgPoint(e){
    const matrix=e.currentTarget.getScreenCTM();
    return matrix?new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()):null;
  }
  function inspect(e){
    const pointer=svgPoint(e);
    if(!pointer)return;
    if(drag.current){setSelection([drag.current,clamp(pointer)]);return;}
    if(!inPlot(pointer)){setHover(null);return;}
    const x=fromX(pointer.x);
    const nearest=normalized.flatMap((s,i)=>{
      const points=zoom?s.points.filter(([x,y])=>x>=x0&&x<=x1&&y>=y0&&y<=y1):s.points;
      return points.length?[{point:points.reduce((a,b)=>Math.abs(b[0]-x)<Math.abs(a[0]-x)?b:a),
        name:s.name||yLabel||'Value',color:s.color||palette[i%palette.length]}]:[];
    });
    const bin=bars.find(([a,b])=>x>=a&&x<=b);
    setHover({x,nearest,bin});
  }
  function updateZoom(next){
    setZoom(next);setDraft(null);setHover(null);setAxisError('');
  }
  pinch.current=event=>{
    // Chromium and Firefox deliver a trackpad pinch as a Ctrl-modified wheel event.
    if(!event.ctrlKey||!event.deltaY||drag.current)return;
    const point=svgPoint(event);
    if(!point||!inPlot(point))return;
    event.preventDefault();
    const scale=event.deltaMode===1?16:event.deltaMode===2?H:1;
    const factor=Math.exp(Math.max(-1,Math.min(1,event.deltaY*scale*.012)));
    const fractions=[(point.x-L)/(W-L-R),(H-B-point.y)/(H-T-B)];
    setZoom(previous=>{
      const current=previous||full;
      const next=fractions.flatMap((fraction,i)=>{
        const a=current[2*i],b=current[2*i+1],span=b-a;
        const center=a+fraction*span;
        const width=span*factor;
        const lower=center-fraction*width,upper=center+(1-fraction)*width;
        return Number.isFinite(lower)&&Number.isFinite(upper)&&Number.isFinite(upper-lower)&&upper>lower
          ? [lower,upper]:[a,b];
      });
      return next;
    });
    setDraft(null);setHover(null);setAxisError('');
  };
  function startZoom(e){
    const p=svgPoint(e);
    if(e.button!==0||!p||!inPlot(p))return;
    drag.current=p;
    setHover(null);setSelection([p,p]);e.currentTarget.setPointerCapture(e.pointerId);
  }
  function cancelZoom(){
    drag.current=null;setSelection(null);
  }
  function finishZoom(e){
    const start=drag.current,p=svgPoint(e);
    cancelZoom();
    if(!start||!p)return;
    const end=clamp(p),xZoom=Math.abs(start.x-end.x)>6,yZoom=Math.abs(start.y-end.y)>6;
    if(!xZoom&&!yZoom)return;
    updateZoom([
      xZoom?fromX(Math.min(start.x,end.x)):x0,xZoom?fromX(Math.max(start.x,end.x)):x1,
      yZoom?fromY(Math.max(start.y,end.y)):y0,yZoom?fromY(Math.min(start.y,end.y)):y1,
    ]);
  }
  function applyBounds(e){
    e.preventDefault();
    const next=limits.map(Number);
    if(limits.includes('')||!next.every(Number.isFinite)||next[0]>=next[1]||next[2]>=next[3]
      ||!Number.isFinite(next[1]-next[0])||!Number.isFinite(next[3]-next[2])){
      setAxisError('Enter finite axis bounds with a maximum greater than the minimum on each axis.');
      return;
    }
    updateZoom(next);
  }
  const diagonalMin=Math.max(x0,y0),diagonalMax=Math.min(x1,y1);
  return <figure className={'chart '+(compact?'compact ':'')+(expanded?'chart-detail':'')}>
    {label&&<figcaption>{label}</figcaption>}
    {expanded&&<form className="chart-controls" onSubmit={applyBounds} noValidate>
      <div className="chart-control-row">
        {[[xCount,setXCount,'X-axis labels'],[yCount,setYCount,'Y-axis labels']].map(([count,setCount,name])=><Field key={name} label={name}>
          <select value={count} onChange={e=>setCount(Number(e.target.value))}>
            {Array.from({length:11},(_,i)=>i+2).map(n=><option key={n}>{n}</option>)}
          </select>
        </Field>)}
        <span className="chart-zoom-hint">Pinch over the plot to zoom around the pointer. You can also drag or enter exact bounds.</span>
      </div>
      <div className="chart-control-row">
        {['X minimum','X maximum','Y minimum','Y maximum'].map((name,i)=><Field label={name} key={name}>
          <input type="number" step="any" value={limits[i]} onChange={e=>{
            setDraft(limits.map((value,j)=>j===i?e.target.value:value));
            setAxisError('');
          }}/>
        </Field>)}
        <Button type="submit">Apply bounds</Button>
        <Button type="button" onClick={()=>updateZoom(null)}>Reset zoom</Button>
      </div>
      {axisError&&<small className="field-error" role="alert">{axisError}</small>}
    </form>}
    <svg ref={svg} viewBox={'0 0 '+W+' '+H} role="img" aria-label={label||[xLabel,yLabel].filter(Boolean).join(' versus ')||'Simulation chart'}
      onPointerMove={inspect} onPointerLeave={()=>setHover(null)} onPointerDown={expanded?startZoom:undefined}
      onPointerUp={expanded?finishZoom:undefined} onPointerCancel={cancelZoom} onLostPointerCapture={cancelZoom}>
      <defs><clipPath id={clipId}><rect x={L} y={T} width={W-L-R} height={H-T-B}/></clipPath></defs>
      <g className="chart-y-ticks">{ticks(yCount).map((p,i)=>{const y=y0+p*(y1-y0);return <g key={i}><line x1={L} x2={W-R} y1={yy(y)} y2={yy(y)} stroke="#e3e9df"/><text x={L-7} y={yy(y)+4} textAnchor="end">{tickLabel(y,(y1-y0)/(yCount-1),2)}</text></g>;})}</g>
      <g className="chart-x-ticks">{ticks(xCount).map((p,i)=>{const x=x0+p*(x1-x0);return <text key={i} x={xx(x)} y={H-B+17} textAnchor="middle">{tickLabel(x,(x1-x0)/(xCount-1),1)}</text>;})}</g>
      {xLabel&&<text x={(W+L)/2} y={H-3} textAnchor="middle">{xLabel}</text>}
      {yLabel&&<text transform={'translate(13 '+(T+(H-T-B)/2)+') rotate(-90)'} textAnchor="middle">{yLabel}</text>}
      <g clipPath={'url(#'+clipId+')'}>
      {band?.lower&&<polygon fill="#94c4ab" opacity=".4" points={[...band.lower,...band.upper.slice().reverse()].map(px).join(' ')}/>}
      {bars.map(([a,b,v],i)=><rect key={i} x={xx(a)+.5} width={Math.max(1,xx(b)-xx(a)-1)} y={Math.min(yy(v),yy(0))} height={Math.abs(yy(0)-yy(v))} fill="#a7bd9e" opacity=".68"/>)}
      {whiskers.map(([x,a,b],i)=><path key={i} d={'M '+(xx(x)-5)+' '+yy(a)+' h 10 M '+xx(x)+' '+yy(a)+' V '+yy(b)+' M '+(xx(x)-5)+' '+yy(b)+' h 10'} stroke="#315b4d" strokeWidth="1.4"/>)}
      {threshold!==null&&[threshold,-threshold].map(t=><line key={t} x1={L} x2={W-R} y1={yy(t)} y2={yy(t)} stroke="#c98159" strokeDasharray="4 4"/>)}
      {diagonal&&diagonalMax>diagonalMin&&<line x1={xx(diagonalMin)} x2={xx(diagonalMax)} y1={yy(diagonalMin)} y2={yy(diagonalMax)} stroke="#b6b9b0" strokeDasharray="5 4"/>}
      {normalized.map((s,i)=>s.dots?<g key={i} fill={s.color||palette[i%palette.length]}>{s.points.map((p,j)=><circle key={j} cx={xx(p[0])} cy={yy(p[1])} r="2.3"/>)}</g>:
        <polyline key={i} points={s.points.map(px).join(' ')} fill="none" stroke={s.color||palette[i%palette.length]} strokeWidth="2" strokeLinejoin="round"/>)}
      {hover&&<><line x1={xx(hover.x)} x2={xx(hover.x)} y1={T} y2={H-B} stroke="#b4baad"/>
        {hover.nearest.map(({point,color},i)=><circle key={i} cx={xx(point[0])} cy={yy(point[1])} r="4" fill={color}/>)}</>}
      {selection&&<rect x={Math.min(selection[0].x,selection[1].x)} y={Math.min(selection[0].y,selection[1].y)}
        width={Math.abs(selection[0].x-selection[1].x)} height={Math.abs(selection[0].y-selection[1].y)} fill="#467b7244" stroke="#3e7965"/>}
      </g>
    </svg>
    {expanded&&<div className="chart-readout">
      {hover?<>{hover.bin&&<span>{barLabel||yLabel||'Bar'} · {detailValue(hover.bin[0])} to {detailValue(hover.bin[1])} · {detailValue(hover.bin[2])}</span>}
        {hover.nearest.map(({point,name},i)=><span key={i}>{name} · {xLabel||'x'} {detailValue(point[0])} · {yLabel||'y'} {detailValue(point[1])}</span>)}
      </>:<span>Move over the plot to inspect values.</span>}
    </div>}
    {(barLabel||normalized.length>1||band?.lower||threshold!==null||diagonal)&&<div className="legend">
      {barLabel&&<span><i style={{background:'#a7bd9e'}}/>{barLabel}</span>}
      {normalized.filter(s=>s.name).map((s,i)=><span key={i}><i style={{background:s.color||palette[i%palette.length]}}/>{s.name}</span>)}
      {band?.lower&&<span><i style={{background:'#94c4ab'}}/>95% pointwise interval</span>}
      {threshold!==null&&<span><i style={{background:'#c98159'}}/>Approximate 95% reference bounds</span>}
      {diagonal&&<span><i style={{background:'#b6b9b0'}}/>Equal values</span>}
    </div>}
  </figure>;
}
export function JsonField({label,value,onChange,hint,rows=4}){
  const raw=JSON.stringify(value,null,2);
  const [draft,setDraft]=useState(null);
  function parse(text){
    const next=JSON.parse(text);
    if(Array.isArray(value)&&!Array.isArray(next))throw new Error('Enter a list using square brackets.');
    if(value&&typeof value==='object'&&!Array.isArray(value)&&(!next||typeof next!=='object'||Array.isArray(next))){
      throw new Error('Enter an object using curly braces.');
    }
    return next;
  }
  let error=null;
  if(draft!==null){
    try{parse(draft);}
    catch(e){error=label+(e instanceof SyntaxError?' contains invalid JSON. ':': ')+e.message+' The model is using the last valid value.';}
  }
  return <Field label={label} hint={hint} error={error}><textarea rows={rows} value={draft??raw}
    onChange={e=>{setDraft(e.target.value);try{onChange(parse(e.target.value));}catch{}}} onBlur={()=>{if(!error)setDraft(null);}}/></Field>;
}
export function NumberInput({value,onChange,...props}){
  return <input {...props} type="number" value={value??''} onChange={e=>onChange(e.target.value===''?'':Number(e.target.value))}/>;
}
export function Toggle({checked,onChange,children}){return <label className="toggle"><input type="checkbox" checked={Boolean(checked)} onChange={e=>onChange(e.target.checked)}/><span>{children}</span></label>;}

