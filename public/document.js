// Recover lines and vertical paragraph gaps from PDF.js text runs.
export function pageText(items){
 const lines=[]
 let row
 for(const item of items){
  if(typeof item.str!=='string')continue
  const y=item.transform?.[5],height=Math.abs(item.height)||row?.height||10
  if(!row||row.end||Math.abs(row.y-y)>height*.55){
   row={y,height,text:'',end:false}
   lines.push(row)
  }
  if(item.str.trim())row.text+=(row.text&&!/\s$/.test(row.text)?' ':'')+item.str.trim()
  row.end=item.hasEOL
 }
 const body=lines.filter(l=>l.text)
 const sizes=body.map(l=>l.height).sort((a,b)=>a-b)
 const median=sizes[Math.floor(sizes.length/2)]
 return body.map((l,i)=>{
  const gap=i&&Math.abs(body[i-1].y-l.y)>1.65*median
  const title=l.height>1.18*median&&l.text.length<100&&!/[.!?]$/.test(l.text)
  return (gap?'\n':'')+(title?'# ':'')+l.text
 }).join('\n')
}

const heading=s=>s.length<=100&&!/[.!?;,]$/.test(s)&&
 (/^#{1,4}\s+|^\d+(?:\.\d+)+\s+\p{L}|^(?:chapter|section|unit)\s+\d+\b/iu.test(s)||
 (/^[A-Z\d\s:()&–-]+$/.test(s)&&/[A-Z]{3}/.test(s)&&s.includes(" ")&&s.split(/\s+/).length<=12))
const ended=s=>/[.!?。！？]["'”’)]?$/.test(s)
const join=(a,b)=>/\p{L}-$/u.test(a)&&/^\p{Ll}/u.test(b)?a.slice(0,-1)+b:a+' '+b
const segmenter=new Intl.Segmenter('en',{granularity:'sentence'})

export function chunks(pages,size=180){
 const blocks=[]
 let section='',sectionId=0
 const lines=pages.map(p=>p.replace(/\r\n?/g,'\n').split('\n').map(s=>s.trim()))
 const edges=new Map()
 for(const page of lines){
  const rows=page.filter(Boolean)
  for(const s of new Set([rows[0],rows.at(-1)])){
   if(s&&s.length<90&&!ended(s))edges.set(s,(edges.get(s)||0)+1)
  }
 }
 for(const [idx,page] of lines.entries()){
  let paragraph=''
  function flush(){
   if(!paragraph)return
   const last=blocks.at(-1)
   // Only join across a page when the sentence itself continues.
   if(last&&last.endPage===idx&&last.sectionId===sectionId&&!ended(last.text)&&
     (/^\p{Ll}/u.test(paragraph)||/[,–-]$/.test(last.text))&&(last.text.endsWith('-')||last.text.split(/\s+/).length>=3)){
    last.text=join(last.text,paragraph)
    last.endPage=idx+1
   }else blocks.push({text:paragraph,page:idx+1,endPage:idx+1,section,sectionId})
   paragraph=''
  }
  const rows=page.filter(Boolean)
  for(const line of page){
   if(!line){flush();continue}
   const edge=line===rows[0]||line===rows.at(-1)
   if(edge&&(/^(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d+)?$/i.test(line)||(edges.get(line)||0)>=Math.max(3,pages.length*.55)))continue
   if(heading(line)){
    flush()
    section=line.replace(/^#+\s*/,'')
    sectionId++
    continue
   }
   if(/^(?:[•▪]|\d+[.)])\s/.test(line))flush()
   paragraph=paragraph?join(paragraph,line):line
  }
  flush()
 }
 // Preserve short lists and paragraphs as a single coherent section when they fit.
 const groups=[]
 for(const block of blocks){
  const prior=groups.at(-1)
  if(prior&&prior.sectionId===block.sectionId&&prior.page===block.page&&
     prior.text.length+block.text.length<1600&&
     prior.text.split(/\s+/).length+block.text.split(/\s+/).length<=size){
   prior.text+='\n\n'+block.text
   prior.endPage=block.endPage
  }else groups.push({...block})
 }
 const docs=[]
 for(const block of groups){
  const units=[]
  for(const part of segmenter.segment(block.text)){
   const sentence=part.segment.trim()
   const words=sentence.split(/\s+/)
   // Emergency split for OCR streams or tables without sentence delimiters.
   if(words.length>size*2||sentence.length>3200){
    let line=''
    for(const word of words){
     if(line&&(line.length+word.length>size*6||line.split(' ').length>=size)){units.push(line);line=''}
     line+=(line?' ':'')+word
    }
    if(line)units.push(line)
   }else units.push(sentence)
  }
  let text='',count=0
  function emit(){
   if(text)docs.push({...block,text})
   text='';count=0
  }
  for(const unit of units){
   const n=unit.split(/\s+/).length
   if(count+n>size||text.length+unit.length>1800)emit()
   text+=(text?' ':'')+unit
   count+=n
  }
  emit()
 }
 return docs
}

export const contextText=d=>d.section?d.section+'\n'+d.text:d.text
