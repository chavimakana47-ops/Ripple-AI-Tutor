const $=id=>document.getElementById(id)
let topic,busy=false
const log=$('log')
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
request('/status').then(d=>$('mode').textContent=d.mode+' · Local')
async function run(message,action){
 if(busy)return
 busy=true
 $('state').textContent=message
 for(const el of document.querySelectorAll('button,input'))el.disabled=true
 try{await action();$('state').textContent=''}
 catch(e){$('state').textContent=e.message}
 finally{
  busy=false
  for(const el of document.querySelectorAll('button,input'))el.disabled=false
  $('send').disabled=!topic
  $('q').focus()
 }
}
function upload(file){
 run('Reading and indexing your PDF…',async()=>{
  const body=new FormData()
  if(!file)file=new File([await (await fetch('/Sound.pdf')).blob()],'Sound.pdf',{type:'application/pdf'})
  body.append('file',file)
  const data=await request('/upload',{method:'POST',body})
  topic=data.topicId
  $('info').textContent=file.name+'\n'+data.pages+' pages · '+data.chunks+' passages'
  log.replaceChildren(introPanel)
  introPanel.querySelector('h1').textContent='Ready to explore.'
  $('hint').textContent=data.mode==='Ollama'?'Ask a question to see an explanation and its sources.':'Offline mode shows matching passages directly, without AI generation.'
  $('ideas').replaceChildren()
  if(/sound/i.test(file.name))for(const question of ['What is an echo?','How do vocal cords work?','What is rarefaction?']){
   add($('ideas'),'button',question).onclick=()=>{$('q').value=question;document.querySelector('form').requestSubmit()}
  }
 })
}
const introPanel=$('intro')
$('sample').onclick=()=>upload()
$('file').onchange=e=>{if(e.target.files.length)upload(e.target.files[0]);e.target.value=''}
document.querySelector('form').onsubmit=e=>{
 e.preventDefault()
 const question=$('q').value.trim()
 if(!topic||!question)return
 run('Checking the chapter…',async()=>{
  introPanel.remove()
  add(log,'p',question).className='mine'
  log.scrollTop=log.scrollHeight
  const d=await request('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topicId:topic,question})})
  $('q').value=''
  const reply=add(log,'div','')
  add(reply,'small',d.mode==='Chapter excerpts'?'CHAPTER EXCERPT':'RIPPLE')
  add(reply,'p',d.answer)
  if(d.image){
   const img=add(reply,'img','')
   img.alt=d.image.description
   img.src=d.image.url
   add(reply,'small',d.image.title)
  }
  if(d.sources.length){
   const details=add(reply,'details','')
   add(details,'summary','View passages · p. '+d.sources.map(s=>s.page).join(', '))
   for(const s of d.sources)add(details,'p','Page '+s.page+' · '+s.text)
  }
  reply.scrollIntoView({block:'nearest'})
 })
}
