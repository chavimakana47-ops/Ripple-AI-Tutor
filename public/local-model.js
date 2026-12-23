// Load weights only after the user chooses to download the model.
export async function loadLocalModel(progress, load=()=>import('https://esm.run/@mlc-ai/web-llm@0.2.79')){
 const {CreateMLCEngine,prebuiltAppConfig}=await load()
 const ids=prebuiltAppConfig.model_list.map(m=>m.model_id)
 const available=['Llama-3.2-3B-Instruct-q4f32_1-MLC','Qwen2.5-3B-Instruct-q4f32_1-MLC']
 const id=available.find(name=>ids.includes(name))
 if(!id)throw Error('No compatible model in this build.')
 const engine=await CreateMLCEngine(id,{initProgressCallback:report=>progress(report.text)})
 return {
  name:id.split('-Instruct')[0],
  async create({initialPrompts}){
   return {
    async prompt(input){
     const result=await engine.chat.completions.create({
      messages:[...initialPrompts,{role:'user',content:input}],
      max_tokens:600,temperature:0.25,stream:false
     })
     const choice=result.choices?.[0]
     if(!choice?.message?.content||choice.finish_reason==='length')throw Error('Could not finish this explanation. Ask a narrower question.')
     return choice.message.content
    }
   }
  }
 }
}
