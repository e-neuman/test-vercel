import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTargets,presets} from '../lib/targets.js';
const now=new Date('2026-12-22T12:00:00Z'), day=86400000;
const row=(days,nutrients,grams=100)=>({eaten_at:new Date(now.getTime()-days*day).toISOString(),grams,nutrients});
test('rolling averages use occupied days, not zeros for unlogged days',()=>{
 const [last,week,month]=summarizeTargets([row(.5,{'1008':200,'1258':2,'1079':10}),row(2.5,{'1008':400,'1258':4,'1079':20})],presets.ldl.targets,now);
 assert.equal(last.logged_days,1);assert.equal(week.logged_days,2);assert.equal(month.logged_days,2);
 const fiber=week.metrics.find(m=>m.nutrient_id==='1079');assert.equal(fiber.amount,15);assert.equal(fiber.comparison,'incomplete');
 const sat=week.metrics.find(m=>m.nutrient_id==='1258');assert.equal(sat.amount,9);assert.equal(sat.known_daily_amount,3);
});
test('missing nutrients prevent a falsely reassuring energy percentage',()=>{
 const [last]=summarizeTargets([row(.1,{'1008':200,'1258':2}),row(.2,{'1008':100})],presets.ldl.targets,now);
 const sat=last.metrics.find(m=>m.nutrient_id==='1258');assert.equal(sat.amount,null);assert.equal(sat.known_daily_amount,2);assert.equal(sat.missing_items,1);
});
test('no logs produce unknown, not zero',()=>{
 const [last]=summarizeTargets([],presets.ldl.targets,now);assert.equal(last.logged_days,0);assert.ok(last.metrics.every(m=>m.amount===null&&m.comparison==='unknown'));
});
