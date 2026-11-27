import test from 'node:test';
import assert from 'node:assert/strict';
import {rankFits} from '../src/fit-ranking.js';

const fits=[
  {family:'normal',square_error:.02,bic:30,ks:{p:.15}},
  {family:'exponential',square_error:.03,bic:25,ks:{p:.42}},
  {family:'uniform',square_error:.04,bic:null,ks:{p:null}},
  {family:'empirical_continuous',square_error:0,bic:1,ks:{p:1}},
];

test('selects the best named distribution for the active fit criterion',()=>{
  assert.equal(rankFits(fits,'square_error').best.family,'normal');
  assert.equal(rankFits(fits,'ks_p').best.family,'exponential');
  assert.deepEqual(rankFits(fits,'bic').ordered.map(f=>f.family),['exponential','normal','uniform']);
  assert.equal(rankFits(fits,'aic').best,undefined);
});
