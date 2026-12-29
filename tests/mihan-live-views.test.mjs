import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const panel=readFileSync(new URL('../cloudflare/mihan-graph-panel.html',import.meta.url),'utf8')
test('the graph auto reads the active report, explicit matching action remains separate',()=>{
 assert.match(panel,/جست‌وجوی مسیرهای تطبیق دیگر/)
 assert.doesNotMatch(panel,/به‌روزرسانی نمودار/)
 assert.match(source,/graphLiveRefresh'\)\.onclick=searchMoreMatching/)
 const read=source.slice(source.indexOf('async function loadLive(){'),source.indexOf('function searchMoreMatching(){'))
 assert.match(read,/fetch\('\/api\/mihan-graph/)
 assert.doesNotMatch(read,/method:\s*['"]POST/)
 assert.match(read,/signature!==liveSignature/)
 assert.match(read,/graphVisible\(\)/)
 assert.doesNotMatch(source,/reload\.onclick=show/)
 assert.match(source,/ذخیره فایل‌های جدید برای تطبیق/)
})
test('visibility loop serializes automatic reads and pauses disconnected and hidden tabs',async()=>{
 const code=source.slice(source.indexOf('function visibleReadLoop('),source.indexOf('function graphVisible('))
 let time=0,seq=0,reads=0,eligible=true
 const tasks=new Map(),win=new EventTarget(),doc=new EventTarget(),nav={onLine:true}
 doc.visibilityState='visible'
 const create=runInNewContext(code+'\nvisibleReadLoop',{document:doc,window:win,navigator:nav,Date:{now:()=>time},setTimeout:(fn,delay)=>{tasks.set(++seq,{fn,time:time+delay});return seq},clearTimeout:id=>tasks.delete(id)})
 const tick=async ms=>{time+=ms;for(const [id,t] of tasks){if(t.time<=time){tasks.delete(id);t.fn()}}for(let i=0;i<5;i++)await Promise.resolve()}
 const wake=create(async()=>{reads++;return true},()=>eligible,300000)
 wake();await tick(0);assert.equal(reads,1)
 win.dispatchEvent(new Event('focus'));await tick(0);assert.equal(reads,1)
 doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));await tick(300000);assert.equal(reads,1)
 doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));await tick(0);assert.equal(reads,2)
 nav.onLine=false;win.dispatchEvent(new Event('offline'));await tick(300000);assert.equal(reads,2)
 eligible=false;nav.onLine=true;win.dispatchEvent(new Event('online'));await tick(0);assert.equal(reads,2)
 eligible=true;await tick(300000);assert.equal(reads,3)
 win.dispatchEvent(new Event('pagehide'));await tick(300000);assert.equal(reads,3)
})
