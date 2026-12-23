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
const status=request('/status').then(({mode})=>{
 if(!mode)throw Error()
 $('mode').textContent=mode
 return mode
}).catch(()=>{
 $('mode').textContent='In-browser PDF search'
 return null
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
  $('hint').textContent=data.mode==='Ollama'?'Ask a question for an explanation based on this PDF.':'Search this PDF with a question. Results show original passages and page links.'
  $('clear').hidden=false
 })
}
async function showPage(reply,num){
 const link=add(reply,'a','Open source · page '+num)
 link.href=current.url+'#page='+num
 link.target='_blank'
 link.rel='noopener'
 try{
  current.pdf??=await openPDF(current.file)
  const page=await current.pdf.getPage(num)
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
  const d=current.docs?excerpts(current.docs,question):await request('/chat',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({topicId:current.topicId,question})
  })
  $('q').value=''
  const reply=add(log,'div','')
  add(reply,'small',d.mode==='Document excerpts'?'PDF EXCERPT':'RIPPLE')
  add(reply,'p',d.answer)
  if(d.sources.length){
   const details=add(reply,'details','')
   add(details,'summary','View passages · p. '+[...new Set(d.sources.map(s=>s.page))].join(', '))
   for(const s of d.sources)add(details,'p','Page '+s.page+' · '+s.text)
   await showPage(reply,d.sources[0].page)
  }
  reply.scrollIntoView({block:'nearest'})
 })
}
