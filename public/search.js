import {overview,overviewSources,shortAnswer,resolveTurn} from './answers.js'
import {unsafe,refusal,coverage} from './words.js'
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
 if(overview(turn.topic))return shortAnswer(overviewSources(docs),q,turn)
 const ratio=coverage(turn.query)
 const sources=docs.map(d=>({...d,score:lexicalScore(d,ratio)}))
   .filter(d=>d.score>0).sort((a,b)=>b.score-a.score).slice(0,4)
 if(!sources.length||sources[0].score<.3)return refusal
 return shortAnswer(sources,q,turn)
}
