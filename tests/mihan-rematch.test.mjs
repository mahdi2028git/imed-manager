import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
const a=new Function('return '+source.replace(end,'return {improveGraphClaims,matchingClaimKey};})();'))()
test('repeated matching improves distinct invoices without losing quantity or exceeding capacities',()=>{
 const caps=new Map([['r',10],['i',10],['p',10],['big',10],['small1',5],['small2',5]])
 const cl=(sale,qty)=>({root:'r',imed:'i',receipt:'p',sale,qty})
 const claims=[cl('big',10),cl('small1',5),cl('small2',5)]
 const base=a.improveGraphClaims(claims,caps,x=>x,0)
 const better=a.improveGraphClaims(claims,caps,x=>x,1,base.paths.map(a.matchingClaimKey))
 assert.equal(base.score.invoices,1);assert.equal(better.score.invoices,2);assert.equal(better.score.qty,10)
 for(let i=2;i<40;i++){const again=a.improveGraphClaims(claims,caps,x=>x,i,better.paths.map(a.matchingClaimKey));assert.equal(again.score.invoices,2);assert.equal(again.score.qty,10)}
 const bad=a.improveGraphClaims([cl('big',11),cl('small1',5),cl('small1',5),cl('small2',5)],caps,x=>x,3)
 assert.equal(bad.score.qty,10);assert.equal(bad.score.invoices,2)
})

test('a valid incumbent survives reordered input with incomparable greedy alternative',()=>{
 const caps=new Map([['r',10],['i',10],['p',10],['big',10],['a',4],['b',4]])
 const cl=(sale,qty)=>({root:'r',imed:'i',receipt:'p',sale,qty})
 const claims=[cl('big',10),cl('a',4),cl('b',4)]
 const previous=claims.slice(1).map(a.matchingClaimKey)
 const result=a.improveGraphClaims(claims,caps,x=>x,0,previous)
 assert.equal(result.score.invoices,2);assert.equal(result.score.qty,8)
 const invalidated=a.improveGraphClaims(claims,new Map([...caps,['a',0],['b',0]]),x=>x,0,previous)
 assert.equal(invalidated.score.invoices,1);assert.equal(invalidated.score.qty,10)
})
