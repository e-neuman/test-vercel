import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTargets,presets} from '../lib/targets.js';
const now=new Date('2026-12-22T12:00:00Z'), day=86400000;
const row=(days,nutrients,grams=100)=>({eaten_at:new Date(now.getTime()-days*day).toISOString(),grams,nutrients});
const sat=p=>p.metrics.find(m=>m.nutrient_id==='1258');
test('rolling averages use occupied days, not zeros for unlogged days',()=>{
 const [last,week,month]=summarizeTargets([row(.5,{'1008':200,'1258':2,'1079':10}),row(2.5,{'1008':400,'1258':4,'1079':20})],presets.ldl.targets,now,2500);
 assert.equal(last.logged_days,1);assert.equal(week.logged_days,2);assert.equal(month.logged_days,2);
 const fiber=week.metrics.find(m=>m.nutrient_id==='1079');assert.equal(fiber.amount,15);assert.equal(fiber.comparison,'incomplete');
 assert.equal(sat(week).amount,1.08);assert.equal(sat(week).known_daily_amount,3);assert.equal(sat(week).actual_energy_percent,9);
});
test('fixed fat budget does not change with logged energy intake',()=>{
 const [a]=summarizeTargets([row(.1,{'1008':1500,'1258':15})],presets.ldl.targets,now,2500);
 const [b]=summarizeTargets([row(.1,{'1008':2500,'1258':15})],presets.ldl.targets,now,2500);
 assert.equal(sat(a).amount,5.4);assert.equal(sat(b).amount,5.4);
 assert.equal(sat(a).comparison,'within');assert.equal(sat(b).comparison,'within');
 assert.equal(sat(a).actual_energy_percent,9);assert.equal(sat(b).actual_energy_percent,5.4);
});
test('missing logged energy does not block fixed-reference target comparisons',()=>{
 const [last]=summarizeTargets([row(.1,{'1258':2}),row(.2,{'1008':100,'1258':3})],presets.ldl.targets,now,2500);
 assert.ok(Math.abs(sat(last).amount-1.8)<1e-9);assert.equal(sat(last).missing_items,0);assert.equal(sat(last).actual_energy_percent,null);assert.equal(sat(last).comparison,'within');
});
test('missing nutrient and reference remain unknown or incomplete',()=>{
 const [last]=summarizeTargets([row(.1,{'1008':200,'1258':2}),row(.2,{'1008':100})],presets.ldl.targets,now,2500);
 assert.equal(sat(last).amount,.72);assert.equal(sat(last).known_daily_amount,2);assert.equal(sat(last).missing_items,1);assert.equal(sat(last).comparison,'incomplete');
 const [noRef]=summarizeTargets([row(.1,{'1008':200,'1258':2})],presets.ldl.targets,now);
 assert.equal(sat(noRef).amount,null);assert.equal(sat(noRef).actual_energy_percent,9);assert.equal(sat(noRef).comparison,'unknown');
});
test('no logs produce unknown, not zero',()=>{
 const [last]=summarizeTargets([],presets.ldl.targets,now,2500);assert.equal(last.logged_days,0);assert.ok(last.metrics.every(m=>m.amount===null&&m.comparison==='unknown'));
});
