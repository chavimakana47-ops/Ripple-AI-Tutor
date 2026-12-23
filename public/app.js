import {browserAnswer} from './answers.js'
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
const status=request('/status').then(({mode})=>{
 if(!mode)throw Error()
 $('mode').textContent=mode
 return mode
}).catch(async()=>{
 $('mode').textContent='Short extracts'
 try{
  const available=await globalThis.LanguageModel?.availability()
  if(available==='available'){
   model=globalThis.LanguageModel
   $('mode').textContent='On-device AI'
  }else if(['downloadable','downloading'].includes(available)){
   $('enable').hidden=false
  }
 }catch{}

 return null
})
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
 if(current)$('hint').textContent='Ask a question for a short explanation based on your PDF.'
})
function clear(){
 if(current){
  URL.revokeObjectURL(current.url)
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
  current={...data,file,url:URL.createObjectURL(file)}
  $('info').textContent=file.name+'\n'+data.pages+' pages · '+data.chunks+' passages'
  heading.textContent='Your PDF is ready'
  $('hint').textContent=(data.mode==='Ollama'||model)?'Ask a question for an explanation based on this PDF.':'Ask a specific question. Ripple will find a short answer in the text.'
  $('clear').hidden=false
 })
}
async function showPage(reply,num){
 const doc=current
 const link=add(reply,'a','Open source · page '+num)
 link.href=doc.url+'#page='+num
 link.target='_blank'
 link.rel='noopener'
 try{
  doc.pdf??=await openPDF(doc.file)
  const page=await doc.pdf.getPage(num)
  const {OPS}=await import('./vendor/build/pdf.min.mjs')
  const ops=await page.getOperatorList()
  if(!ops.fnArray.some(op=>[OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.constructPath].includes(op)))return
  const view=page.getViewport({scale:1})
  const viewport=page.getViewport({scale:Math.min(1000/view.width,1300/view.height)})
  const canvas=document.createElement('canvas')
  canvas.width=viewport.width
  canvas.height=viewport.height
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
  const img=add(reply,'img','')
  img.src=canvas.toDataURL('image/jpeg',.85)
  img.alt='Source page '+num
  page.cleanup()
 }catch{ /* The original page link remains available if rendering fails. */ }
}
document.querySelector('form').onsubmit=e=>{
 e.preventDefault()
 const question=$('q').value.trim()
 if(!current||!question||busy)return
 run('Checking your PDF…',async()=>{
  intro.remove()
  add(log,'p',question).className='mine'
  log.scrollTop=log.scrollHeight
  let d=current.docs?excerpts(current.docs,question):await request('/chat',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({topicId:current.topicId,question})
  })
  if(current.docs&&model&&d.sources.length){
   $('state').textContent='Writing your answer…'
   try{
    d=await browserAnswer(question,d,model,()=>{})
    $('mode').textContent='On-device AI'
   }catch{
    $('mode').textContent='AI unavailable · Short extracts'
   }
  }
  $('q').value=''
  const reply=add(log,'div','')
  add(reply,'p',d.answer)
  if(d.sources.length){
   const details=add(reply,'details','')
   add(details,'summary','View source')
   const file=current
   details.ontoggle=()=>{
    if(!details.open||current!==file)return
    details.ontoggle=null
    for(const s of d.sources)add(details,'p','Page '+s.page+' · '+s.text)
    showPage(details,d.sources[0].page)
   }
  }
  reply.scrollIntoView({block:'nearest'})
 })
}
