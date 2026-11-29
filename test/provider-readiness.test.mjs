import test from 'node:test';
import assert from 'node:assert/strict';
import {providerReadiness} from '../src/provider-readiness.mjs';
test('readiness distinguishes missing keys from free plan approval',()=>{
 assert.deepEqual(providerReadiness({}),{'openrouter-free':'key_missing',groq:'key_missing'});
 assert.deepEqual(providerReadiness({OPENROUTER_API_KEY:'fixture-a',GROQ_API_KEY:'fixture-b'}),{'openrouter-free':'configured',groq:'free_plan_unverified'});
 const result=providerReadiness({GROQ_API_KEY:'fixture-b',BADP_GROQ_FREE_VERIFIED:'true'});
 assert.equal(result.groq,'configured');assert.ok(!JSON.stringify(result).includes('fixture'));
});
