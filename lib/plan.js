import {summarizeTargets} from './targets.js';
// Represent local calendar dates as synthetic UTC dates only for grouping. This
// preserves calendar-day boundaries across daylight-saving transitions.
export function planPreview(context,planned){
 const {date,rows,settings}=context,reference=settings.energy.reference_kcal;
 const targets=settings.targets.some(t=>t.nutrient_id==='1008')?settings.targets:[...settings.targets,{nutrient_id:'1008',direction:'track',basis:'daily',amount:null}];
 const asOf=new Date(date+'T23:59:59.999Z');
 const recorded=rows.map(r=>({...r,eaten_at:r.local_date+'T12:00:00.000Z'}));
 const extra=planned.map(r=>({grams:r.grams,nutrients:r.nutrients,eaten_at:date+'T12:00:00.000Z'}));
 const summarize=items=>summarizeTargets(items,targets,asOf,reference).filter(p=>p.key==='24h'||p.key==='7d').map(p=>({...p,metrics:p.metrics.map(m=>({...m,reference_grams_per_day:settings.gram_equivalents[m.nutrient_id]??null}))}));
 const before=summarize(recorded),after=summarize([...recorded,...extra]);
 return {date,timezone:context.timezone,reference_energy_kcal:reference,targets,planned_item_count:extra.length,
  day:{recorded:before[0],projected:after[0]},week:{recorded:before[1],projected:after[1]},
  averaging:'Seven local calendar days ending on selected date; average per logged or planned day only. Days with no entries and nutrients with missing values are not assumed zero.'};
}
