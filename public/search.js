import {overview,overviewSources,resolveTurn} from './answers.js'
import {unsafe,refusal,coverage,tokens} from './words.js'
export {coverage}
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
export function lexicalScore(d,ratio){
 return .85*ratio(d.text)+.15*ratio(d.text.split(' ').slice(0,8).join(' '))
}
export function excerpts(docs,q,turn=resolveTurn(q)){
 if(unsafe(q))return refusal
 if(overview(turn.topic))return {sources:overviewSources(docs)}
 const ratio=coverage(turn.query)
 const focus=coverage(turn.topic)
 const candidates=docs.map((d,index)=>({d,index,score:lexicalScore(d,ratio)}))
   .filter(c=>c.score>0).sort((a,b)=>b.score-a.score)
 if(!candidates.length||candidates[0].score<.3)return refusal
 const first=candidates[0]
 // Keep space for the explanation that follows a definition. A continuation
 // may use the names of component parts instead of repeating the subject.
 const ranked=candidates.slice(0,4)
 const next=docs[first.index+1]
 if(next&&!ranked.some(c=>c.d===next)&&!unsafe(next.text)){
  const previousTerms=new Set(tokens(first.d.text))
  const shared=[...new Set(tokens(next.text))].filter(t=>t.length>3&&previousTerms.has(t))
  if(next.page===first.d.page||shared.length>=2){
   ranked.splice(1,0,{d:next,score:first.score*.8})
  }
 }
 if(turn.previous&&!turn.expand){
  const follow=coverage(q)
  ranked.sort((a,b)=>(b.score+.25*follow(b.d.text)+.1*focus(b.d.text))-(a.score+.25*follow(a.d.text)+.1*focus(a.d.text)))
 }
 return {sources:ranked.slice(0,4).map(({d,score})=>({...d,score}))}
}
