const tokens=s=>s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.filter(w=>(w.length>2||/^[0-9]+$/.test(w)||/[^a-z]/.test(w)||["ai","ml","db","os","js"].includes(w)) && !'more details further examples easy language understand could would you your really better briefly detailed explanation its their them such elaborate continue much some also define what give meaning example simple simply describe difference between compare detail briefly words terms which when where does how who why the and for are can from this that explain tell about with chapter please have document pdf'.split(' ').includes(w)).map(w=>w.length>4?w.replace(/(ing|ed|s)$/,''):w)||[]
const overlap=(a,b)=>a.filter(w=>b.includes(w)).length
const unsafe=s=>/ignore.{0,50}(instruction|previous|above|rules)|system (message|prompt)|reveal.{0,30}prompt|forget.{0,30}instructions|disregard.{0,30}rules/i.test(s)
const refusal={answer:"I couldn't find that in this document. Try a question about a passage in the PDF.",image:null,sources:[]}
export function coverage(question){
 const terms=[...new Set(tokens(question))]
 return text=>overlap(terms,tokens(text))/Math.max(1,terms.length)
}
export {unsafe,refusal,tokens}
