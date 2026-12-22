'use client';
import {useEffect,useState} from 'react';
import {byId} from '../lib/nutrients';
import {planPreview} from '../lib/plan';
const fmt=n=>n==null?'—':new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(Number(n));
const valid=r=>r.food&&r.grams!==''&&Number.isFinite(Number(r.grams))&&Number(r.grams)>=.01&&Number(r.grams)<=100000;
const unit=t=>byId[t.nutrient_id]?.unit||'';
function value(m){return m?.known_daily_amount==null?'—':fmt(m.known_daily_amount)+' '+unit(m)}
function threshold(t,reference){
 if(t.direction==='track')return t.nutrient_id==='1008'&&reference!=null?fmt(reference)+' kcal/day reference':'Track only';
 const sign=t.direction==='max'?'≤ ':'≥ ';
 return t.basis==='energy_percent'?sign+fmt(t.amount)+'% reference energy':sign+fmt(t.amount)+' '+unit(t)+'/day';
}
function status(m){
 if(m.amount==null)return m.basis==='energy_percent'&&m.reference_energy_kcal==null?'No energy reference':'Unknown';
 if(m.partial)return 'Partial data';
 if(m.comparison==='above')return 'Above limit';
 if(m.comparison==='below')return 'Below minimum';
 if(m.comparison==='within')return 'Within target';
 return '';
}
function MetricStatus({metric}){const label=status(metric);return <>{metric.basis==='energy_percent'&&metric.amount!=null&&<small>{fmt(metric.amount)}% of energy reference</small>}{label&&<small className={'planstatus '+(['above','below'].includes(metric.comparison)?'warn':metric.comparison==='within'?'good':'')}>{label}</small>}{metric.missing_items>0&&<small>{metric.missing_items} item{metric.missing_items===1?'':'s'} missing nutrient data</small>}</>}
function Projection({context,planned,incomplete,onTargets}){
 const preview=planPreview(context,planned),{day,week,targets,reference_energy_kcal:ref}=preview;
 return <section className="panel planprojection"><div className="panelhead"><h2>Projected intake</h2><button className="secondary" onClick={onTargets}>Edit targets</button></div>
 {!context.settings.targets.length&&<p className="muted planhint">No nutrient targets set. Set them in Targets to compare more nutrients.</p>}
 <div className="plancoverage"><div><span>Selected day</span><b>{day.recorded.item_count} logged + {planned.length} planned</b></div><div><span>7-day coverage</span><b>{week.recorded.logged_days}/7 → {week.projected.logged_days}/7 days</b></div><div><span>Daily energy reference</span><b>{ref==null?'Not set':fmt(ref)+' kcal'}</b></div></div>
 {incomplete>0&&<p className="muted planhint">{incomplete} unfinished ingredient {incomplete===1?'row is':'rows are'} excluded from this preview.</p>}
 <div className="planmetrics">{targets.map((t,i)=>{
  const d=day.projected.metrics[i],db=day.recorded.metrics[i],w=week.projected.metrics[i],wb=week.recorded.metrics[i];
  const delta=w.known_daily_amount!=null&&wb.known_daily_amount!=null?w.known_daily_amount-wb.known_daily_amount:null;
  return <div className="planmetric" key={t.nutrient_id}>
   <div className="plantarget"><b>{byId[t.nutrient_id]?.name||t.nutrient_id}</b><small>{threshold(t,ref)}</small>{d.reference_grams_per_day!=null&&<small>≈ {fmt(d.reference_grams_per_day)} g/day</small>}</div>
   <div><span className="plancoltitle">Day projected</span><strong>{value(d)}</strong><small>Logged: {value(db)}</small><MetricStatus metric={d}/></div>
   <div><span className="plancoltitle">7-day avg. per included day</span><div className="planchange"><span>{value(wb)}</span><span aria-hidden="true">→</span><strong>{value(w)}</strong></div>{delta!=null&&Math.abs(delta)>1e-8&&<small>{delta>0?'+':''}{fmt(delta)} {unit(t)}/day change</small>}<MetricStatus metric={w}/></div>
  </div>
 })}</div>
 <p className="muted planhint">Weekly preview covers the selected date and six preceding local calendar days. Empty days are excluded, not treated as zero; coverage doesn't guarantee a complete food log. Fat targets use the fixed daily energy reference. Nothing here changes recorded intake.</p>
 </section>
}
export default function PlanPanel({api,date,setDate,timezone,rows,setRows,FoodPicker,onTargets}){
 const [context,setContext]=useState(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let live=true;setContext(null);setError('');if(!date)return;api(null,{view:'plan',date,timezone}).then(d=>{if(live)setContext(d)}).catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[api,date,timezone,refresh]);
 const complete=rows.filter(valid),planned=complete.map(r=>({grams:Number(r.grams),nutrients:r.food.nutrients??{}}));
 function add(){const id=crypto.randomUUID();setRows(old=>[...old,{id,food:null,grams:'',weight_state:'as_listed'}])}
 function change(id,patch){setRows(old=>old.map(r=>r.id===id?{...r,...patch}:r))}
 return <><section className="intro"><div><h1>Plan day</h1><p className="muted">Try additional foods before logging them.</p></div><label className="plandate">Plan date<input type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/></label></section>
 <div className="planlayout">
 <section className="panel planfoods"><div className="panelhead"><h2>Planned ingredients</h2>{rows.length>0&&<button className="secondary" onClick={()=>setRows(()=>[])}>Clear plan</button>}</div><p className="muted planhint">Planned foods are added to any meals already logged for this date. Drafts stay until the page is reloaded.</p>
 <div className="meal-lines">{rows.map(r=><div className="meal-line" key={r.id}><FoodPicker food={r.food} weightState={r.weight_state} onSelect={(food,weight_state)=>change(r.id,{food,weight_state})} onState={(weight_state,food)=>change(r.id,{food,weight_state})}/><label>Amount (g)<input type="number" min=".01" max="100000" step="any" value={r.grams} onChange={e=>change(r.id,{grams:e.target.value})}/></label><button type="button" className="remove" aria-label="Remove planned ingredient" onClick={()=>setRows(old=>old.filter(x=>x.id!==r.id))}>×</button></div>)}</div>
 <button className="secondary planadd" disabled={rows.length>=100} onClick={add}>+ Ingredient</button>
 </section>
 {error?<section className="panel"><p className="error" role="alert">{error}</p><button className="secondary" onClick={()=>setRefresh(x=>x+1)}>Retry</button></section>:context?.date===date&&context.timezone===timezone?<Projection context={context} planned={planned} incomplete={rows.length-complete.length} onTargets={onTargets}/>:<section className="panel"><h2>Projected intake</h2><p className="muted planhint">Loading your targets and recorded meals…</p></section>}
 </div></>
}
