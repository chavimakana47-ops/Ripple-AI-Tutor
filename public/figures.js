import {refusal} from './words.js'
export const imageText=m=>[m.title,m.description,...m.keywords].join(' ')
const normalize=s=>' '+s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()+' '
function hits(m,text){
 const haystack=normalize(text)
 return m.keywords.filter(k=>haystack.includes(normalize(k))).length
}
export function eligible(catalog,pages){
 const text=pages.join(' ')
 return catalog.filter(m=>hits(m,text)).map(m=>({...m,url:'/diagrams/'+m.filename}))
}
export function bestImage(images,query,answer,sources,similarities=[]){
 if(!answer||answer===refusal.answer||answer.startsWith('I couldn’t find'))return null
 const evidence=sources.map(d=>(d.section||'')+' '+d.text).join(' ')
 let winner=null,highest=0
 images.forEach((m,i)=>{
  if(!hits(m,evidence))return
  const q=hits(m,query),a=hits(m,answer)
  if(!a&&!q)return
  const score=2*q+Math.min(a,2)+.8*(similarities[i]||0)
  if(score>highest){highest=score;winner=m}
 })
 return winner
}

export function captioned(text,page,url){
 const matches=[...text.matchAll(/(?:^|\n)\s*(?:fig(?:ure)?\.?|diagram)\s*\d+(?:\.\d+)*[.: –-]+([^\n]{4,160})(?=\n|$)/gi)]
 if(matches.length!==1)return null
 const title=matches[0][1].trim()
 const keywords=[...new Set(title.toLowerCase().match(/[a-z]{4,}/g)||[])].filter(k=>!['with','from','this','that','showing','diagram','figure','view','structure','illustration','into','through','when','different','between'].includes(k))
 if(!keywords.length)return null
 return {id:'pdf_'+page,page,filename:'figure-'+page+'.jpg',title,description:title,keywords,url}
}

export async function readFigure(page,text,ops){
 const meta=captioned(text,page.pageNumber)
 if(!meta)return
 const {fnArray,argsArray}=await page.getOperatorList()
 const images=argsArray.filter((_,i)=>fnArray[i]===ops.paintImageXObject||fnArray[i]===ops.paintInlineImageXObject)
 if(images.length!==1)return
 const [name]=images[0]
 const store=typeof name==='string'&&name.startsWith('g_')?page.commonObjs:page.objs
 const obj=typeof name==='string'?await new Promise(resolve=>{
  const timer=setTimeout(()=>resolve(null),2000)
  store.get(name,v=>{clearTimeout(timer);resolve(v)})
 }):name
 if(!obj)return
 const {width:w,height:h,bitmap,data}=obj
 if(Math.min(w,h)<100||w*h>4000000)return
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d')
 if(bitmap)ctx.drawImage(bitmap,0,0)
 else{
  const n=data.length/(w*h)
  if(n!==3&&n!==4)return
  const pixels=ctx.createImageData(w,h)
  for(let i=0;i<w*h;i++){
   pixels.data.set(data.subarray(i*n,i*n+3),i*4)
   pixels.data[i*4+3]=255
  }
  ctx.putImageData(pixels,0,0)
 }
 meta.url=canvas.toDataURL('image/jpeg',.85)
 return meta.url.length<500000?meta:null
}
