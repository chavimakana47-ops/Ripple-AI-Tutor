let extractor
async function load(){
 const {env,pipeline}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js')
 env.allowLocalModels=false
 env.backends.onnx.wasm.numThreads=1
 return pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{dtype:'q8',device:'wasm'})
}
export async function vectorize(texts,encoder){
 const encode=encoder||await (extractor??=load().catch(e=>{extractor=null;throw e}))
 const result=[]
 for(let i=0;i<texts.length;i+=8){
  const batch=texts.slice(i,i+8)
  const out=await encode(batch,{pooling:'mean',normalize:true})
  try{result.push(...out.tolist())}finally{out.dispose?.()}
 }
 return result
}
export const scores=(vectors,q)=>vectors.map(v=>v.reduce((s,x,i)=>s+x*q[i],0))
