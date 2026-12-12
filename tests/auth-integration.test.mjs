import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {api} from '../cloudflare/imed-api.js'
const enc=new TextEncoder(),hex=a=>Buffer.from(a).toString('hex')
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
function fixture(){
 const sql=new DatabaseSync(':memory:')
 sql.exec("CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,role TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP); CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id INTEGER,expires_at INTEGER); CREATE TABLE user_invitations(token_hash TEXT PRIMARY KEY,email TEXT,role TEXT,expires_at INTEGER,created_by INTEGER)")
 const db={prepare(q){return {q,args:[],bind(...args){this.args=args;return this},async first(){return sql.prepare(q).get(...this.args)||null},async run(){return {meta:{changes:Number(sql.prepare(q).run(...this.args).changes)}}},async all(){return {results:sql.prepare(q).all(...this.args)}}}},async batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>({meta:{changes:Number(sql.prepare(s.q).run(...s.args).changes)}}));sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
 const call=(path,body,cookie='',method='POST')=>api(new Request('https://qa.invalid'+path,{method,headers:{'content-type':'application/json',cookie},...(method==='POST'?{body:JSON.stringify(body)}:{})}),{DB:db})
 return {sql,call}
}
test('real SQLite invitation rollback, one-time registration, login proof, session, logout',async()=>{
 const {sql,call}=fixture(),token='a'.repeat(64),salt='b'.repeat(32),email='qa@example.invalid',password='qa-only-not-a-real-password'
 const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits'])
 const hash=hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:310000,hash:'SHA-256'},base,256))
 sql.prepare('INSERT INTO user_invitations VALUES(?,?,?,?,?)').run(await sha(token),email,'admin',Date.now()+60000,1)
 sql.prepare('INSERT INTO users(email,password_hash,password_salt,role) VALUES(?,?,?,?)').run(email,hash,salt,'viewer')
 const payload={token,password_hash:hash,password_salt:salt}
 assert.equal((await call('/api/invitations/accept',payload)).status,409)
 assert.equal(sql.prepare('SELECT count(*) n FROM user_invitations').get().n,1)
 sql.prepare('DELETE FROM users').run()
 assert.equal((await call('/api/invitations/accept',payload)).status,200)
 assert.equal((await call('/api/invitations/accept',payload)).status,404)
 const challenge=async()=>await (await call('/api/login/challenge',{email})).json()
 const wrong=await challenge();assert.equal((await call('/api/login',{email,nonce:wrong.nonce,proof:'0'.repeat(64)})).status,401)
 const ch=await challenge(),key=await crypto.subtle.importKey('raw',Buffer.from(hash,'hex'),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const proof=hex(await crypto.subtle.sign('HMAC',key,enc.encode(ch.nonce)))
 const login=await call('/api/login',{email,nonce:ch.nonce,proof})
 assert.equal(login.status,200);assert.equal((await login.json()).role,'admin')
 assert.equal((await call('/api/login',{email,nonce:ch.nonce,proof})).status,401)
 const cookie=login.headers.get('set-cookie').split(';')[0]
 assert.match(login.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/)
 assert.equal((await (await call('/api/session',{},cookie,'GET')).json()).role,'admin')
 assert.equal((await call('/api/logout',{},cookie)).status,200)
 assert.equal((await call('/api/session',{},cookie,'GET')).status,401)
 sql.close()
})
