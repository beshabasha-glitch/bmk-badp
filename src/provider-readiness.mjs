// Report presence only, never key values or fingerprints.
export function groqFreePlanVerified(value){
 return typeof value==='string'&&value.trim().toLowerCase()==='true';
}

export function providerReadiness(env={}){
 const present=v=>typeof v==='string'&&v.trim().length>0;
 return Object.freeze({
  'openrouter-free':present(env.OPENROUTER_API_KEY)?'configured':'key_missing',
  groq:!present(env.GROQ_API_KEY)?'key_missing':groqFreePlanVerified(env.BADP_GROQ_FREE_VERIFIED)?'configured':'free_plan_unverified'
 });
}
