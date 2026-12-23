import {overview,overviewSources,resolveTurn} from './answers.js'
import {unsafe,refusal,coverage,tokens} from './words.js'
import {contextText} from './document.js'
export {chunks} from './document.js'
export {unsafe,refusal,coverage}

export function lexicalScore(d,ratio){
 const text=.85*ratio(d.text)+.15*ratio(d.text.split(' ').slice(0,12).join(' '))
 return Math.max(text,.65*ratio(d.section||'')+.35*text)
}
function connected(a,b){
 if(!a||!b||a.sectionId!==b.sectionId||b.page-a.endPage>1)return false
 if(a.section||a.page===b.page||/^(?:it|its|this|these|they|therefore|thus|consequently|for example|as a result)\b/i.test(b.text))return true
 const terms=new Set(tokens(a.text))
 return new Set(tokens(b.text).filter(t=>t.length>3&&terms.has(t))).size>=2
}
export function excerpts(docs,q,turn=resolveTurn(q),similarities=null){
 if(unsafe(q))return refusal
 if(overview(turn.topic))return {sources:overviewSources(docs)}
 const ratio=coverage(turn.query),follow=coverage(q)
 const ranked=docs.map((d,i)=>{
  let lexical=lexicalScore(d,ratio)
  if(turn.previous&&!turn.expand)lexical=.75*lexical+.25*follow(contextText(d))
  const score=similarities?.length ? 0.7*similarities[i]+.3*lexical:lexical
  return {i,score}
 }).sort((a,b)=>b.score-a.score)
 const best=ranked[0]
 if(!best||best.score<(similarities?.length ? 0.33:.3))return refusal
 if(similarities?.length&&!docs.some(d=>ratio(contextText(d))>0)&&similarities[best.i]<.65)return refusal
 const selected=new Map()
 function add(i,score){
  if(selected.size<4&&!selected.has(i)&&docs[i]&&!unsafe(docs[i].text))selected.set(i,{...docs[i],score})
 }
 add(best.i,best.score)
 // Include both sides, so a pronoun or a diagram explanation retains its antecedent.
 const i=best.i
 if(connected(docs[i],docs[i+1]))add(i+1,best.score*.8)
 if(connected(docs[i-1],docs[i]))add(i-1,best.score*.8)
 for(const r of ranked){
  const changedSection=docs[r.i].sectionId!==docs[i].sectionId
  if(r.score>=best.score*(changedSection ? .65:.35))add(r.i,r.score)
 }
 if(!selected.size)return refusal
 const sources=[...selected.entries()].sort(([a],[b])=>a-b).map(([,d])=>d)
 return {sources,top:docs[best.i],score:best.score}
}
