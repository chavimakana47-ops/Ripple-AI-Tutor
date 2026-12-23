import {generate,instructions,resolveTurn} from '../public/answers.js'
import {unsafe,refusal} from '../public/words.js'
import {timingSafeEqual} from 'node:crypto'

const valid=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store')
 const error=(code,detail)=>res.status(code).json({detail})
 const key=process.env.OPENAI_API_KEY
 const code=process.env.RIPPLE_ACCESS_CODE
 const ready=Boolean(key&&code?.length>=12&&code!==key)
 if(req.method==='GET')return res.status(200).json({ready})
 if(req.method!=='POST')return error(405,'Use POST.')
 if(!ready)return error(503,'Cloud AI needs an API key and a separate access code in Vercel.')
 const supplied=Buffer.from(String(req.headers['x-ripple-code']||''))
 const expected=Buffer.from(code)
 if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return error(403,'Check your Ripple access code.')
 if(!req.headers['content-type']?.startsWith('application/json'))return error(415,'Expected JSON.')
 const {question,passages,previous}=req.body||{}
 if(!valid(question,500)||!Array.isArray(passages)||!passages.length||passages.length>5||
    !passages.every(p=>valid(p,1800))||
    (previous&&(!valid(previous.topic,500)||!valid(previous.answer,2600))))return error(400,'Invalid question or context.')
 if(unsafe(question)||unsafe(previous?.topic||''))return res.status(200).json({answer:refusal.answer})
 const sources=passages.map(text=>({text}))
 const turn=resolveTurn(question,previous)
 try{
  const answer=await generate(question,sources,turn,async input=>{
   const response=await fetch('https://api.openai.com/v1/chat/completions',{
    method:'POST',signal:AbortSignal.timeout(25000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model:'gpt-4.1-mini',store:false,max_completion_tokens:650,
     messages:[{role:'system',content:instructions},{role:'user',content:input}]})
   })
   if(!response.ok)throw Object.assign(new Error(),{status:response.status})
   const choice=(await response.json()).choices?.[0]
   if(choice?.finish_reason!=='stop'||!choice.message?.content)throw Error()
   return choice.message.content
  })
  return res.status(200).json({answer})
 }catch(e){
  if(e.status===429)return error(429,'OpenAI limit reached. Check API credits or retry later.')
  if(e.status===401)return error(502,'Check the OpenAI key in Vercel.')
  return error(502,'I couldn’t generate a complete explanation. Try a more specific question or retry later.')
 }
}
