// National Academies 2023 Dietary Reference Intakes for Energy, Table 5-16.
// Estimated energy requirement for weight-stable, nonpregnant/nonlactating adults 19+.
export const energySource={name:'National Academies (2023) Estimated Energy Requirements, adults, Table 5-16',url:'https://www.ncbi.nlm.nih.gov/books/NBK591021/'};
export const activityLevels={
 inactive:{label:'Inactive',detail:'Mostly routine daily activities, little additional activity'},
 low_active:{label:'Low active',detail:'Some additional walking, occupational or recreational activity'},
 active:{label:'Active',detail:'Regular substantial daily physical activity'},
 very_active:{label:'Very active',detail:'High total occupational and/or recreational activity'}
};
// [intercept, age, height in cm, weight in kg]
const equations={
 male:{inactive:[753.07,-10.83,6.50,14.10],low_active:[581.47,-10.83,8.30,14.94],active:[1004.82,-10.83,6.52,15.91],very_active:[-517.88,-10.83,15.61,19.11]},
 female:{inactive:[584.90,-7.01,5.72,11.71],low_active:[575.77,-7.01,6.60,12.14],active:[710.25,-7.01,6.54,12.34],very_active:[511.83,-7.01,9.07,12.56]}
};
export function energyReference(profile){
 const age=Number(profile.age_years),height=Number(profile.height_cm),weight=Number(profile.weight_kg);
 const coeff=Object.hasOwn(equations,profile.sex)?(Object.hasOwn(equations[profile.sex],profile.activity_level)?equations[profile.sex][profile.activity_level]:null):null;
 const eligible=coeff&&Number.isInteger(age)&&age>=19&&age<=120&&height>=120&&height<=230&&weight>=35&&weight<=250;
 const exact=eligible?coeff[0]+coeff[1]*age+coeff[2]*height+coeff[3]*weight:null;
 // Population estimate, rounded to 50 kcal to avoid a false impression of precision.
 const estimated=exact!==null&&Number.isFinite(exact)&&exact>=1000?Math.round(exact/50)*50:null;
 const raw=profile.energy_target_kcal;
 const override=raw!==null&&raw!==undefined&&raw!==''&&Number.isFinite(Number(raw))&&Number(raw)>0&&Number(raw)<=20000?Number(raw):null;
 return {estimated_kcal:estimated,override_kcal:override,reference_kcal:override??estimated,reference_source:override!==null?'user':estimated!==null?'estimated':null};
}
export function fatGramEquivalent(target,reference){
 if(!target||target.basis!=='energy_percent'||target.direction==='track'||target.amount==null||target.amount===''||reference==null||!Number.isFinite(Number(reference))||reference<=0)return null;
 const amount=Number(target.amount);return Number.isFinite(amount)&&amount>=0&&amount<=100?reference*amount/100/9:null
}
