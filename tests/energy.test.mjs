import test from 'node:test';
import assert from 'node:assert/strict';
import {energyReference,fatGramEquivalent} from '../lib/energy.js';
const base={sex:'male',age_years:40,height_cm:180,weight_kg:80,activity_level:'inactive'};
test('2023 adult maintenance equations use sex, age, height, weight and activity',()=>{
 const a=energyReference(base);assert.equal(a.estimated_kcal,2600);assert.equal(a.reference_source,'estimated');
 assert.equal(energyReference({...base,activity_level:'active'}).estimated_kcal,3000);
 assert.equal(energyReference({...base,sex:'female'}).estimated_kcal,2250);
});
test('override is separate and drives gram equivalents',()=>{
 const a=energyReference({...base,energy_target_kcal:2400});assert.equal(a.estimated_kcal,2600);assert.equal(a.reference_kcal,2400);assert.equal(a.reference_source,'user');
 assert.equal(fatGramEquivalent({basis:'energy_percent',direction:'max',amount:6},a.reference_kcal),16);
 assert.equal(fatGramEquivalent({basis:'energy_percent',direction:'max',amount:1},a.reference_kcal),8/3);
});
test('missing or nonadult profiles do not generate estimated energy',()=>{
 assert.equal(energyReference({...base,age_years:17}).estimated_kcal,null);
 assert.equal(energyReference({...base,sex:''}).reference_kcal,null);
 assert.equal(energyReference({...base,activity_level:null}).estimated_kcal,null);
 assert.equal(energyReference({energy_target_kcal:2500}).reference_kcal,2500);
});
