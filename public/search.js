const tokens=s=>s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.filter(w=>(w.length>2||/^[0-9]+$/.test(w)||/[^a-z]/.test(w)||["ai","ml","db","os","js"].includes(w)) && !'what which when where does how who why the and for are can from this that explain tell about with chapter please have document pdf'.split(' ').includes(w)).map(w=>w.replace(/(ing|ed|s)$/,''))||[]
const overlap=(a,b)=>a.filter(w=>b.includes(w)).length
const unsafe=s=>/ignore.{0,50}(instruction|previous|above|rules)|system (message|prompt)|reveal.{0,30}prompt|forget.{0,30}instructions|disregard.{0,30}rules/i.test(s)
const refusal={answer:"I couldn't find that in this document. Try a question about a passage in the PDF.",image:null,sources:[]}
export function chunks(pages,size=220){
 return pages.flatMap((p,i)=>{
  const words=p.trim().split(/\s+/), result=[]
  if(!p.trim())return []
  for(let j=0;j<words.length;j+=size-Math.floor(size*.2)){
   result.push({page:i+1,text:words.slice(j,j+size).join(' ')})
   if(j+size>=words.length)break
  }
  return result
 })
}

export {unsafe,refusal}
export function coverage(question){
 const terms=[...new Set(tokens(question))]
 return text=>overlap(terms,tokens(text))/Math.max(1,terms.length)
}
export function lexicalScore(d,ratio){
 return .85*ratio(d.text)+.15*ratio(d.text.split(' ').slice(0,8).join(' '))
}
export function excerpts(docs,q){
 const ratio=coverage(q)
 const sources=docs.map(d=>({...d,score:lexicalScore(d,ratio)}))
   .filter(d=>d.score>0).sort((a,b)=>b.score-a.score).slice(0,4)
 if(unsafe(q)||!sources.length||sources[0].score<.3)return refusal
 return {answer:sources[0].text,sources,mode:'Document excerpts'}
}
