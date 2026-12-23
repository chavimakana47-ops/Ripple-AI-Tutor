import {eligible,bestImage,imageText,readFigure} from './figures.js'
import {vectorize,scores} from './vectors.js'
import {contextText} from './document.js'
import {pageText} from './document.js'
import {loadLocalModel} from './local-model.js'
import {refusal} from './words.js'
import {browserAnswer,resolveTurn} from './answers.js'
import {chunks,excerpts} from './search.js'
const $=id=>document.getElementById(id)
const log=$('log'), intro=$('intro'), heading=intro.querySelector('h1')
const initialHint=$('hint').textContent
let current,busy=false
function add(parent,tag,text){
 const el=document.createElement(tag)
 el.textContent=text
 parent.append(el)
 return el
}
function renderAnswer(parent,text){
 parent.className='explanation'
 let list
 for(const line of text.split(/\n+/).map(s=>s.trim()).filter(Boolean)){
  const item=line.match(/^(?:(\d+)[.)]|[-•*])\s+(.+)$/)
  if(!item){
   list=null
   add(parent,'p',line)
  }else{
   const tag=item[1]?'ol':'ul'
   if(list?.localName!==tag)list=add(parent,tag,'')
   add(list,'li',item[2])
  }
 }
}
async function request(url,options){
 const response=await fetch(url,options)
 const data=await response.json()
 if(!response.ok)throw Error(data.detail)
 return data
}
let model=null,nativeDownload=false
const unsupported='Use desktop Chrome with hardware acceleration, or run Ripple locally with Ollama.'
function ready(){
 $('enable').hidden=$('setup').hidden=true
 $('mode').textContent=model.name==='LanguageModel'?'On-device AI':model.name+' · On device'
 if(current)$('hint').textContent='Ask for an explanation or follow up with “Tell me more”.'
}
async function detectAI(){
 if(['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
  try{
   const {mode}=await request('/status')
   if(['Ollama','llama.cpp'].includes(mode)){
    $('mode').textContent='Local '+mode
    return true
   }
  }catch{}
 }
 try{
  const available=await globalThis.LanguageModel?.availability()
  if(available==='available'){
   model=globalThis.LanguageModel
   ready()
   return false
  }
  nativeDownload=['downloadable','downloading'].includes(available)
 }catch{}
 $('enable').hidden=!(nativeDownload||navigator.gpu)
 $('setup').hidden=false
 if($('enable').hidden)$('setup').textContent=unsupported
 $('mode').textContent='On-device AI setup'
 return false
}
const status=detectAI()
$('enable').onclick=()=>run('Preparing on-device AI…',async()=>{
 try{
  if(nativeDownload){
   const session=await globalThis.LanguageModel.create({
    monitor(m){m.addEventListener('downloadprogress',e=>{
     $('state').textContent='Downloading AI model · '+Math.round(100*e.loaded)+'%'
    })}
   })
   session.destroy()
   model=globalThis.LanguageModel
  }else{
   model=await loadLocalModel(text=>$('state').textContent=text)
  }
  ready()
 }catch{
  if(nativeDownload&&navigator.gpu){
   nativeDownload=false
   $('enable').textContent='Try local WebGPU model'
   throw Error('The built-in model could not load. Try the alternative download.')
  }
  throw Error('Could not load the model. Check your connection and free space. '+unsupported)
 }
})
function clear(){
 if(current){
  current.pdf?.destroy()
 }
 current=null
 log.replaceChildren(intro)
 heading.textContent='Ask your PDF'
 $('hint').textContent=initialHint
 $('info').textContent='Text PDFs up to 20 MB'
 $('q').value=''
 $('q').disabled=$('send').disabled=true
 $('clear').hidden=true
 $('state').textContent=''
}
$('clear').onclick=clear
async function run(message,action){
 if(busy)return
 busy=true
 for(const el of document.querySelectorAll('button,input'))el.disabled=true
 $('state').textContent=message
 try{await action();$('state').textContent=''}
 catch(e){$('state').textContent=e.message}
 finally{
  busy=false
  for(const el of document.querySelectorAll('button,input'))el.disabled=false
  $('q').disabled=$('send').disabled=!current
  $('q').focus()
 }
}
async function openPDF(file){
 const lib=await import('./vendor/build/pdf.min.mjs')
 lib.GlobalWorkerOptions.workerSrc='/vendor/build/pdf.worker.min.mjs'
 return lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise
}
async function indexFile(file){
 if(await status){
  const body=new FormData()
  body.append('file',file)
  return request('/upload',{method:'POST',body})
 }
 const pdf=await openPDF(file)
 try{
  if(pdf.numPages>150)throw Error('Maximum 150 pages')
  const pages=[],figures=[]
  const {OPS}=await import('./vendor/build/pdf.min.mjs')
  for(let i=1;i<=pdf.numPages;i++){
   const page=await pdf.getPage(i)
   const {items}=await page.getTextContent()
   pages.push(pageText(items))
   if(figures.length<8){
    const figure=await readFigure(page,pages.at(-1),OPS).catch(()=>null)
    if(figure)figures.push(figure)
   }
   page.cleanup()
  }
  const docs=chunks(pages)
  if(!docs.length)throw Error('No readable text. Run OCR on scanned pages first.')
  if(docs.length>600)throw Error('Please upload a shorter document.')
  const catalog=await request('/images.json')
  const images=[...figures,...eligible(catalog,pages)]
  $('state').textContent='Preparing local search… First use downloads MiniLM.'
  let vectors
  try{
   vectors=await vectorize([...docs.map(contextText),...images.map(imageText)])
  }catch{vectors=null}
  return {pdf,docs,images,vectors,pages:pdf.numPages,chunks:docs.length}
 }catch(e){await pdf.destroy();throw e}
}
$('file').onchange=e=>{
 const file=e.target.files[0]
 e.target.value=''
 if(!file||busy)return
 clear()
 run('Reading your PDF…',async()=>{
  if(file.size>20*1024*1024)throw Error('Maximum file size is 20 MB.')
  const data=await indexFile(file)
  current=data
  $('info').textContent=file.name+'\n'+data.pages+' pages · '+data.chunks+' passages'+(data.docs&&!data.vectors?' · keyword search':'')
  heading.textContent='Your PDF is ready'
  $('hint').textContent=(!!data.topicId||model)?'Ask a question for an explanation based on this PDF.':
   !$('enable').hidden?'Click Download on-device AI to start asking questions.':unsupported
  $('clear').hidden=false
 })
}
document.querySelector('form').onsubmit=e=>{
 e.preventDefault()
 const question=$('q').value.trim()
 if(!current||!question||busy)return
 run('Checking your PDF…',async()=>{
  const turn=resolveTurn(question,current.previous)
  let d
  $('state').textContent='Writing your explanation…'
  if(!current.docs){
   d=await request('/chat',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({topicId:current.topicId,question,previous:current.previous})
   })
  }else{
   if(!model)throw Error($('enable').hidden?unsupported:'Click Download on-device AI first.')
   let sim=[]
   if(current.vectors){
    try{sim=scores(current.vectors,(await vectorize([turn.query]))[0])}
    catch{current.vectors=null;$('info').textContent+=' · keyword search'}
   }
   d=excerpts(current.docs,question,turn,sim.slice(0,current.docs.length))
   if(d.sources.length){
    d=await browserAnswer(question,d,model,()=>{},turn)
    d.image=bestImage(current.images,turn.query,d.answer,d.sources,sim.slice(current.docs.length))
   }
  }
  intro.remove()
  add(log,'p',question).className='mine'
  $('q').value=''
  const reply=add(log,'div','')
  renderAnswer(reply,d.answer)
  if(d.image){
   const img=add(reply,'img','')
   img.alt=d.image.description
   img.style.cssText='display:block;width:100%;max-width:720px;height:auto;margin-top:1rem;border-radius:12px'
   img.onerror=()=>img.remove()
   img.src=d.image.url
  }
  if(d.sources.length&&d.answer!==refusal.answer&&!d.answer.startsWith('I couldn’t find'))current.previous={topic:turn.topic,answer:turn.expand?(turn.previous+' '+d.answer).slice(-2600):d.answer.slice(-2600)}
  reply.scrollIntoView({block:'nearest'})
 })
}
