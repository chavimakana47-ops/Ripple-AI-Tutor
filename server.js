import {resolveTurn,instructions,cleanAnswer,modelInput,shortAnswer,overview,overviewSources} from './public/answers.js'
import http from 'node:http'
import {readFileSync, mkdirSync, writeFileSync, renameSync, existsSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {pathToFileURL} from 'node:url'

import {unsafe,refusal,chunks,coverage,lexicalScore} from './public/search.js'
export {chunks}
const limit=20*1024*1024
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})}
const normalize=v=>{
 const n=Math.sqrt(v.reduce((s,x)=>s+x*x,0))
 if(!n||!Number.isFinite(n)) fail(503,'Invalid embedding')
 return v.map(x=>x/n)
}
const cosine=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
async function ollama(route,body){
 try{
  const r=await fetch('http://127.0.0.1:11434/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)})
  if(r.ok)return await r.json()
 }catch{}
 fail(503,'Start Ollama and pull both models listed in README, or restart in offline mode.')
}
async function embed(texts,call,query=false){
 const vectors=[]
 for(let i=0;i<texts.length;i+=16){
  const input=texts.slice(i,i+16).map(t=>(query?'search_query: ':'search_document: ')+t)
  const {embeddings}=await call('embed',{model:'nomic-embed-text',input})
  if(embeddings?.length!==input.length)fail(503,'Incomplete embedding batch')
  vectors.push(...embeddings.map(normalize))
 }
 return vectors
}
export function tutor({offline=process.env.OFFLINE==='1',dir='data',call=ollama}={}){
 mkdirSync(dir,{recursive:true})
 const mode=offline?'PDF search':'Ollama'
 async function upload(file){
  if(!file?.arrayBuffer||!file.name?.toLowerCase().endsWith('.pdf'))fail(400,'Choose a PDF file')
  if(file.size>limit)fail(413,'Maximum PDF size is 20 MB')
  const bytes=Buffer.from(await file.arrayBuffer())
  if(bytes.toString('ascii',0,5)!=='%PDF-')fail(400,'Invalid PDF header')
  const topicId=createHash('sha256').update(mode+'pdf-v2').update(bytes).digest('hex')
  const path=dir+'/'+topicId+'.json'
  if(!existsSync(path)){
   const pages=await new Promise((resolve,reject)=>{
    const child=execFile('python3',['extract.py'],{timeout:30000,maxBuffer:4000000},(err,out)=>{
     if(err)return reject(Object.assign(new Error(({2:'Unlock the PDF first',3:'Maximum 150 pages'})[err.code]||'Unreadable or overly complex PDF'),{status:422}))
     try{resolve(JSON.parse(out))}catch{reject(new Error('Extraction failed'))}
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(bytes)
   })
   const docs=chunks(pages.map(p=>p.text))
   const images=pages.flatMap((p,i)=>p.illustrated?[{page:i+1,title:'Illustrated page '+(i+1),description:p.text.slice(0,220)}]:[])
   if(!docs.length)fail(422,'No text found. Run OCR on scanned pages first.')
   if(docs.length>600)fail(413,'Please upload a shorter document')
   const vectors=offline?[]:await embed(docs.map(d=>d.text),call)
   const temp=path+randomUUID()
   writeFileSync(temp,JSON.stringify({version:2,mode,pages:pages.length,docs,vectors,images}))
   renameSync(temp,path)
  }
  const db=load(topicId)
  return {topicId,pages:db.pages,chunks:db.docs.length,mode}
 }
 function load(id){
  if(typeof id!=='string'||!(/^[a-f0-9]{64}$/).test(id))fail(400,'Invalid topicId')
  const path=dir+'/'+id+'.json'
  if(!existsSync(path))fail(404,'Upload the PDF first')
  const db=JSON.parse(readFileSync(path))
  if(db.version!==2||db.mode!==mode)fail(404,'Upload again in this mode')
  return db
 }
 async function chat({topicId,question,previous}){
  if(typeof question!=='string'||!question.trim()||question.length>500)fail(422,'Enter 1 to 500 characters')
  const db=load(topicId),q=question.trim()
  if(unsafe(q))return refusal
  if(previous&&(typeof previous.topic!=='string'||typeof previous.answer!=='string'||previous.topic.length>500||unsafe(previous.topic)))return refusal
  const turn=resolveTurn(q,previous)
  const ratio=coverage(turn.query)
  const summarize=overview(turn.topic)
  if(!summarize&&!db.docs.some(d=>ratio(d.text)>0))return refusal
  const v=offline?null:(await embed([turn.query],call,true))[0]
  const ranked=db.docs.map((d,i)=>{
   const lexical=lexicalScore(d,ratio),semantic=v?cosine(v,db.vectors[i]):0
   return {...d,score:v ? .7*semantic+.3*lexical:lexical}
  }).sort((a,b)=>b.score-a.score).slice(0,4)
  if(!summarize&&ranked[0].score<(offline ? .3:.33))return refusal
  const sources=summarize?overviewSources(db.docs):ranked.filter(d=>d.score>0)
  if(offline){
   const result=shortAnswer(sources,q,turn)
   return {...result,image:db.images.find(m=>m.page===result.sources[0]?.page)||null}
  }
  const result=await call('chat',{model:'llama3.2:3b',stream:false,options:{temperature:0.1,num_predict:350},messages:[
   {role:'system',content:instructions},{role:'user',content:modelInput(q,sources,turn)}
  ]})
  const answer=cleanAnswer(result.message?.content)
  if(answer===refusal.answer)return refusal
  return {answer,image:db.images.find(m=>m.page===sources[0].page)||null,sources,debug:{top_score:ranked[0].score},mode}
 }
 return {upload,chat,images:id=>load(id).images,mode}
}
const assets={'/words.js':'words.js','/answers.js':'answers.js','/':'index.html','/app.js':'app.js','/search.js':'search.js',
 '/vendor/build/pdf.min.mjs':'vendor/build/pdf.min.mjs',
 '/vendor/build/pdf.worker.min.mjs':'vendor/build/pdf.worker.min.mjs'}
export function handler(api){
 return async(req,res)=>{
  const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
  try{
   const path=req.url.split('?')[0]
   if(req.method==='GET'){
    if(path==='/status')return send({mode:api.mode})
    if(Object.hasOwn(assets,path)){
     const file=assets[path],data=readFileSync('public/'+file)
     res.writeHead(200,{'Content-Type':({js:'text/javascript',html:'text/html; charset=utf-8',mjs:'text/javascript'})[file.split('.').pop()]})
     return res.end(data)
    }
    if(path.startsWith('/images/'))return send(api.images(path.slice(8)))
   }
   if(req.method!=='POST'||!['/chat','/upload'].includes(path))fail(404,'Unknown route')
   const parts=[]
   let n=0
   for await(const part of req){
    n+=part.length
    if(n>(path==='/upload'?limit+65536:8192))fail(413,'Request too large')
    parts.push(part)
   }
   const body=Buffer.concat(parts)
   let input
   try{
    input=path==='/upload'?(await new Response(body,{headers:{'Content-Type':req.headers['content-type']}}).formData()).get('file'):JSON.parse(body)
   }catch{fail(400,'Malformed request')}
   send(path==='/upload'?await api.upload(input):await api.chat(input||{}))
  }catch(e){send({detail:e.status?e.message:'Could not process request'},e.status||500)}
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT || 8080)
 const host=process.env.HOST || '127.0.0.1'
 http.createServer(handler(tutor())).listen(port,host,()=>console.log('Listening on '+host+':'+port))
}
