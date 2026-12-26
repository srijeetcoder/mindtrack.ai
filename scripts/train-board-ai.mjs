import fs from 'node:fs';
const corpus=JSON.parse(fs.readFileSync('server/src/data/boardCorpus.json','utf8'));
const words=s=>new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>3));
const df=new Map(),tf=new Map();
for(const c of corpus){const seen=new Set();for(const w of words(c.title+' '+c.text)){tf.set(w,(tf.get(w)||0)+1);if(!seen.has(w)){df.set(w,(df.get(w)||0)+1);seen.add(w)}}}
const topTerms=[...tf.entries()].map(([term,count])=>({term,weight:Number((count*Math.log(1+corpus.length/(1+(df.get(term)||0)))).toFixed(3))})).sort((a,b)=>b.weight-a.weight).slice(0,80);
const model={version:'mindtrack-boardai-pretrained-1.0',trainedAt:new Date().toISOString(),documents:corpus.length,vocabulary:tf.size,topTerms,weakTopics:[],questionTypeWeights:{MCQ:1,'Assertion-Reason':1,'Short Answer':1.3,'Case-Based':1.2,'Long Answer':1.1},corpus};
fs.writeFileSync('server/src/data/boardModel.json',JSON.stringify(model,null,2));
console.log(`Trained BoardAI: ${model.documents} docs, ${model.vocabulary} terms`);
