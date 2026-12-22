import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recipeNutrients} from '../lib/nutrients.js';
test('recipe uses final weight and retains explicit zero but omits unknown',()=>{
 const result=recipeNutrients([{grams:100,nutrients:{'1008':200,'1258':2,'1079':0,'1257':0}},{grams:100,nutrients:{'1008':100,'1258':0,'1257':0}}],150);
 assert.equal(result['1008'],200);
 assert.equal(result['1258'],4/3);
 assert.equal(result['1257'],0);
 assert.equal(result['1079'],undefined);
});
test('nonpositive final batch weight and invalid ingredient weights return no estimate',()=>{
 assert.deepEqual(recipeNutrients([{grams:10,nutrients:{'1008':200}}],0),{});
 assert.deepEqual(recipeNutrients([{grams:-10,nutrients:{'1008':200}}],100),{});
});
