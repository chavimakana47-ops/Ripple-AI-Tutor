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
async function request(url,options){
 const response=await fetch(url,options)
 const data=await response.json()
 if(!response.ok)throw Error(data.detail)
 return data
}
let model=null
async function detectAI(){
 let mode
 try{mode=(await request('/status')).mode}catch{}
 if(mode==='Ollama'){
  $('mode').textContent=mode
  return mode
 }
 try{
  const available=await globalThis.LanguageModel?.availability()
  if(available==='available')model=globalThis.LanguageModel
  else if(['downloadable','downloading'].includes(available))$('enable').hidden=false
 }catch{}
 try{
  if((await request('/api/answer')).ready)$('cloud').hidden=false
 }catch{}
 $('mode').textContent=model?'On-device AI':!$('cloud').hidden?'OpenAI available':'AI setup needed'
 return null
}
const status=detectAI()
$('enable').onclick=()=>run('Preparing on-device AI…',async()=>{
 const session=await globalThis.LanguageModel.create({
  monitor(m){m.addEventListener('downloadprogress',e=>{
   $('state').textContent='Downloading AI model · '+Math.round(100*e.loaded)+'%'
  })}
 })
 session.destroy()
 model=globalThis.LanguageModel
 $('enable').hidden=true
 $('mode').textContent='On-device AI'
 if(current)$('hint').textContent='Ask a question for a complete explanation based on your PDF.'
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
 $('code').value=''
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
  const pages=[]
  for(let i=1;i<=pdf.numPages;i++){
   const page=await pdf.getPage(i)
   const {items}=await page.getTextContent()
   pages.push(items.map(item=>item.str).join(' '))
   page.cleanup()
  }
  const docs=chunks(pages)
  if(!docs.length)throw Error('No readable text. Run OCR on scanned pages first.')
  if(docs.length>600)throw Error('Please upload a shorter document.')
  return {pdf,docs,pages:pdf.numPages,chunks:docs.length}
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
  $('info').textContent=file.name+'\n'+data.pages+' pages · '+data.chunks+' passages'
  heading.textContent='Your PDF is ready'
  $('hint').textContent=(data.mode==='Ollama'||model)?'Ask a question for an explanation based on this PDF.':
   !$('cloud').hidden?'Enter your Ripple access code to use OpenAI.':
   !$('enable').hidden?'Download on-device AI to start asking questions.':
   'No AI model is connected. Configure OpenAI on Vercel or run Ripple with Ollama.'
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
   const code=$('code').value.trim()
   const cloud=!$('cloud').hidden&&code
   if(!cloud&&!model)throw Error(!$('cloud').hidden?'Enter your Ripple access code first.':
    !$('enable').hidden?'Click Download on-device AI first.':'No AI connected. Configure OpenAI on Vercel or start Ollama locally.')
   d=excerpts(current.docs,question,turn)
   if(d.sources.length&&cloud){
    if(code.startsWith('sk-'))throw Error('Use a Ripple access code here, never your OpenAI key.')
    const response=await request('/api/answer',{
     method:'POST',headers:{'Content-Type':'application/json','x-ripple-code':code},
     body:JSON.stringify({question,previous:current.previous,passages:d.sources.map(s=>s.text.slice(0,1800))})
    })
    d.answer=response.answer
    $('mode').textContent='OpenAI'
   }else if(d.sources.length){
    d=await browserAnswer(question,d,model,()=>{},turn)
    $('mode').textContent='On-device AI'
   }
  }
  intro.remove()
  add(log,'p',question).className='mine'
  $('q').value=''
  const reply=add(log,'div','')
  add(reply,'p',d.answer)
  if(d.sources.length&&d.answer!==refusal.answer&&!d.answer.startsWith('I couldn’t find'))current.previous={topic:turn.topic,answer:turn.expand?(turn.previous+' '+d.answer).slice(-2600):d.answer.slice(-2600)}
  reply.scrollIntoView({block:'nearest'})
 })
}
