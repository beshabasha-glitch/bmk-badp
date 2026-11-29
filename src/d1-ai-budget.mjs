export const budgetSchema='CREATE TABLE IF NOT EXISTS ai_daily_budget (provider TEXT NOT NULL, day INTEGER NOT NULL, requests INTEGER NOT NULL, units INTEGER NOT NULL, PRIMARY KEY(provider,day))';
const dailyRequests = 8;
// Dashboard generation includes a bounded source context of up to 32 KB plus
// prompt framing and a 2,048-token completion cap. Keep enough headroom for
// one full candidate while retaining the strict eight-request daily ceiling.
const dailyUnits = 50000;
export function d1AiBudget(db){
 if(!db?.prepare)throw Error('budget_storage_required');
 return Object.freeze({async reserve({providerId,inputBytes,maxCompletionTokens}={}){
 const units=inputBytes+maxCompletionTokens;
 if(!['groq','openrouter-free'].includes(providerId)||!Number.isSafeInteger(inputBytes)||inputBytes<1||!Number.isSafeInteger(maxCompletionTokens)||maxCompletionTokens<1||maxCompletionTokens>2048||!Number.isSafeInteger(units)||units>dailyUnits)return {allowed:false};
 try{
 const result=await db.prepare("INSERT INTO ai_daily_budget(provider,day,requests,units) VALUES (?,CAST(unixepoch()/86400 AS INTEGER),1,?) ON CONFLICT(provider,day) DO UPDATE SET requests=requests+1,units=units+excluded.units WHERE requests<? AND units+excluded.units<=?").bind(providerId,units,dailyRequests,dailyUnits).run();
 return {allowed:result?.meta?.changes===1};
 }catch{return {allowed:false};}
 }});
}
