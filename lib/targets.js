// Adult population reference presets, not individualized medical targets.
export const targetSources=[
 {name:'American Heart Association: saturated fats',url:'https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/saturated-fats'},
 {name:'WHO: fats and carbohydrates guidance (2023)',url:'https://www.who.int/news/item/17-07-2023-who-updates-guidelines-on-fats-and-carbohydrates'}
];
const track=id=>({nutrient_id:id,direction:'track',basis:'daily',amount:null});
const maxPercent=(id,amount)=>({nutrient_id:id,direction:'max',basis:'energy_percent',amount});
const minDaily=(id,amount)=>({nutrient_id:id,direction:'min',basis:'daily',amount});
export const presets={
 ldl:{name:'LDL / heart health',description:'General adult reference: saturated fat, trans fat and total fiber; monitor dietary cholesterol and unsaturated fats.',targets:[maxPercent('1258',6),maxPercent('1257',1),minDaily('1079',25),track('1253'),track('1292'),track('1293'),track('1008')]},
 general:{name:'General heart-healthy nutrition',description:'WHO adult reference for saturated fat, trans fat and fiber, with optional macronutrient tracking.',targets:[maxPercent('1258',10),maxPercent('1257',1),minDaily('1079',25),track('1008'),track('1003'),track('1004'),track('1005')]},
 custom:{name:'Custom targets',description:'Set your own goals or track amounts without thresholds.',targets:[]}
};
export const percentFatIds=['1004','1258','1257','1292','1293'];
export const windows=[{key:'24h',name:'Last 24h',days:1},{key:'7d',name:'Last 7 days',days:7},{key:'30d',name:'Last 30 days',days:30}];
const DAY=24*60*60*1000;
// Windows are exact rolling 24-hour buckets. Empty buckets are unknown, never zero.
export function summarizeTargets(rows,targets,asOf=new Date(),referenceEnergyKcal=null){
 const end=asOf.getTime();
 const reference=Number(referenceEnergyKcal)>0&&Number.isFinite(Number(referenceEnergyKcal))?Number(referenceEnergyKcal):null;
 const all=rows.map(r=>({...r,age:end-new Date(r.eaten_at).getTime(),grams:Number(r.grams)})).filter(r=>Number.isFinite(r.age)&&r.age>=0&&r.age<30*DAY);
 return windows.map(w=>{
  const items=all.filter(r=>r.age<w.days*DAY),loggedDays=new Set(items.map(r=>Math.floor(r.age/DAY))).size;
  const metrics=targets.map(t=>{
   let missing=0,total=0,energy=0,known=0,pairedMissing=0;
   const percent=t.basis==='energy_percent';
   for(const item of items){
    const n=item.nutrients??{},v=n[t.nutrient_id],e=n['1008'];
    const hasNutrient=v!=null&&Number.isFinite(Number(v));
    const hasEnergy=e!=null&&Number.isFinite(Number(e));
    if(!hasNutrient)missing++;else{total+=Number(v)*item.grams/100;known++}
    if(percent){if(!hasNutrient||!hasEnergy)pairedMissing++;else energy+=Number(e)*item.grams/100}
   }
   // The fixed daily reference determines the gram budget and comparison.
   // Actual dietary energy share is contextual only, never the target denominator.
   const daily=known===0?null:total/loggedDays;
   const amount=percent?(daily!==null&&reference!==null?daily*900/reference:null):daily;
   const actual=percent&&known>0&&pairedMissing===0&&energy>0?total*900/energy:null;
   const partial=missing>0||loggedDays<w.days;
   const comparison=amount===null?'unknown':partial?'incomplete':t.direction==='track'?'tracking':t.direction==='max'?(amount-t.amount>1e-8?'above':'within'):(t.amount-amount>1e-8?'below':'within');
   return {...t,amount,target:t.amount,known_daily_amount:daily,missing_items:missing,known_items:known,comparison,partial,
    ...(percent?{reference_energy_kcal:reference,actual_energy_percent:actual,actual_energy_missing_items:pairedMissing}:{})};
  });
  return {...w,logged_days:loggedDays,item_count:items.length,metrics};
 });
}
