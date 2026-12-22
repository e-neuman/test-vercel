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
export function summarizeTargets(rows,targets,asOf=new Date()){
 const end=asOf.getTime();
 const all=rows.map(r=>({...r,age:end-new Date(r.eaten_at).getTime(),grams:Number(r.grams)})).filter(r=>Number.isFinite(r.age)&&r.age>=0&&r.age<30*DAY);
 return windows.map(w=>{
  const items=all.filter(r=>r.age<w.days*DAY),loggedDays=new Set(items.map(r=>Math.floor(r.age/DAY))).size;
  const metrics=targets.map(t=>{
   let missing=0,total=0,energy=0,known=0,absolute=0,absoluteKnown=0;
   for(const item of items){
    const n=item.nutrients??{},v=n[t.nutrient_id],e=n['1008'];
    if(v!=null&&Number.isFinite(Number(v))){absolute+=Number(v)*item.grams/100;absoluteKnown++}
    if(v==null||!Number.isFinite(Number(v))||(t.basis==='energy_percent'&&(e==null||!Number.isFinite(Number(e))))){missing++;continue}
    total+=Number(v)*item.grams/100;
    if(t.basis==='energy_percent')energy+=Number(e)*item.grams/100;
    known++;
   }
   // Percentages need complete paired data; absolute values are known-only averages.
   const amount=known===0?null:t.basis==='energy_percent'?(missing===0&&energy>0?total*9/energy*100:null):total/loggedDays;
   const partial=missing>0||loggedDays<w.days;
   const comparison=amount===null?'unknown':partial?'incomplete':t.direction==='track'?'tracking':t.direction==='max'?(amount>t.amount?'above':'within'):(amount<t.amount?'below':'within');
   return {...t,amount,target:t.amount,known_daily_amount:absoluteKnown?absolute/loggedDays:null,missing_items:missing,known_items:known,comparison,partial};
  });
  return {...w,logged_days:loggedDays,item_count:items.length,metrics};
 });
}
