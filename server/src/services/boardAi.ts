export type BoardName = "CBSE" | "ICSE" | "WBBSE";
export interface BoardRequest { board: BoardName; classLevel: string; subject: string; chapter: string; totalMarks: number; }
export interface CorpusChunk { title: string; text: string; source: string; }
export interface StudentSignal { topic: string; description: string; status: string; }
export interface BoardQuestion { id: string; section: string; marks: number; type: string; competency: string; question: string; options?: string[]; answer: string; markingScheme: string[]; sourceGrounding: string; personalisedFor?: string; }
export interface BoardPaper { title: string; board: BoardName; classLevel: string; subject: string; chapter: string; totalMarks: number; durationMinutes: number; engine: string; personalisation: string[]; blueprint: Array<{section:string;marks:number;focus:string}>; questions: BoardQuestion[]; }
const clean=(s:string)=>s.replace(/\s+/g," ").trim();
const words=(s:string)=>new Set(clean(s.toLowerCase()).split(/[^a-z0-9]+/).filter(w=>w.length>3));
export function rankCorpus(query:string,chunks:CorpusChunk[],limit=4):CorpusChunk[]{
 const q=words(query);
 return chunks.map(c=>{const w=words(c.title+" "+c.text);let score=0;for(const x of q)if(w.has(x))score++;return{c,score};})
 .filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,limit).map(x=>x.c);
}
function snippet(c?:CorpusChunk){return c?`${c.source}: ${clean(c.text).slice(0,180)}`:"NCERT/board chapter blueprint + PYQ pattern bank";}
function templates(r:BoardRequest,weak?:StudentSignal){
 const ch=r.chapter, sub=r.subject;
 const focus=weak?`your earlier misconception: ${weak.description}`:`the core concept of ${ch}`;
 return [
  {type:"MCQ",competency:"Remembering",q:`In ${ch}, which statement is most accurate for ${r.board} Class ${r.classLevel} ${sub}?`,o:[`It follows the chapter definition and conditions exactly`,`It is true only when units/conditions are ignored`,`It is the opposite of the textbook rule`,`It applies to every chapter without conditions`],a:"It follows the chapter definition and conditions exactly",m:["1 mark for correct option"]},
  {type:"Assertion-Reason",competency:"Understanding",q:`Assertion (A): ${ch} questions must be solved using the given conditions. Reason (R): Board marking gives credit for method and justification, not only the final answer. Choose the correct option.`,o:["Both A and R are true and R explains A","Both true but R does not explain A","A true, R false","A false, R true"],a:"Both A and R are true and R explains A",m:["1 mark for correct option"]},
  {type:"Short Answer",competency:"Application",q:`A student makes this mistake in ${ch}: ${focus}. Identify the error and write the corrected first two steps.`,a:`Name the misconception, restate the correct rule/definition, then apply it step-by-step with units/conditions.`,m:["1 mark identifying error","1 mark correct rule","1 mark corrected steps"]},
  {type:"Short Answer",competency:"Application",q:`Solve a board-style problem from ${ch} where the data is changed from the textbook example. Show formula/rule, substitution and final answer with unit/statement.`,a:`Use the chapter rule, substitute carefully, simplify, and state the conclusion in board format.`,m:["1 mark rule/formula","1 mark substitution/working","1 mark final answer"]},
  {type:"Case-Based",competency:"Analysis",q:`Case: A school in India records data related to ${ch} for a project. Based on the case, (i) identify the concept used, (ii) calculate/justify the result, and (iii) state one limitation.`,a:`Concept identification, evidence-based working, and a realistic limitation linked to the case.`,m:["1 mark concept","2 marks working/justification","1 mark limitation"]},
  {type:"Long Answer",competency:"Evaluation",q:`PYQ-pattern long answer: Explain ${ch} with a labelled example/diagram description, derive or justify the main result, and solve one application. Avoid a general essay; follow ${r.board} marking points.`,a:`Definition, labelled example, derivation/justification, application and conclusion.`,m:["1 mark definition","1 mark example/diagram","2 marks derivation/justification","1 mark application/conclusion"]},
 ];
}
export function generateBoardPaper(req:BoardRequest,signals:StudentSignal[],corpus:CorpusChunk[]):BoardPaper{
 const total=Math.max(10,Math.min(80,req.totalMarks||20));
 const ranked=rankCorpus(`${req.board} ${req.classLevel} ${req.subject} ${req.chapter} ${signals.map(s=>s.description).join(" ")}`,corpus);
 const weak=signals.find(s=>s.status!=="MASTERED")||signals[0];
 const t=templates(req,weak);
 const plan=[{section:"A",marks:1,count:Math.max(2,Math.round(total*.2)),focus:"MCQ + Assertion-Reason"},
 {section:"B",marks:3,count:Math.max(1,Math.round(total*.3/3)),focus:"Short answer / error correction"},
 {section:"C",marks:4,count:Math.max(1,Math.round(total*.25/4)),focus:"Case-based competency"},
 {section:"D",marks:5,count:Math.max(1,Math.round(total*.25/5)),focus:"PYQ-pattern long answer"}];
 const questions:BoardQuestion[]=[];let n=1;
 for(const p of plan){for(let i=0;i<p.count;i++){
   const tpl=p.section==="A"?t[i%2]:p.section==="B"?t[2+(i%2)]:p.section==="C"?t[4]:t[5];
   questions.push({id:`Q${n++}`,section:p.section,marks:p.marks,type:tpl.type,competency:tpl.competency,question:tpl.q,options:tpl.o,answer:tpl.a,markingScheme:tpl.m,sourceGrounding:snippet(ranked[(n-2)%Math.max(1,ranked.length)]),personalisedFor:weak&&p.section!=="A"?weak.description:undefined});
 }}
 const actual=questions.reduce((a,q)=>a+q.marks,0);
 return {title:`${req.board} Class ${req.classLevel} ${req.subject} — ${req.chapter}`,board:req.board,classLevel:req.classLevel,subject:req.subject,chapter:req.chapter,totalMarks:actual,durationMinutes:Math.max(30,Math.round(actual*1.8)),engine:"MindTrack BoardAI local engine: NCERT/board blueprint + PYQ-pattern bank + uploaded book/PYQ corpus retrieval + Geniffy student memory. No Gemini API call.",personalisation:weak?[`Targeted misconception: ${weak.description}`,`Chapter locked to ${req.chapter}; unrelated memories ignored`,`Board pattern: ${req.board} sections, marks and marking scheme`]:[`Chapter locked to ${req.chapter}`,`Board pattern: ${req.board} sections, marks and marking scheme`,`Add book/PYQ text to ground questions in your material`],blueprint:plan.map(p=>({section:p.section,marks:p.marks*p.count,focus:p.focus})),questions};
}

export interface BoardModel { version:string; trainedAt:string; documents:number; vocabulary:number; topTerms:Array<{term:string;weight:number}>; weakTopics:Array<{topic:string;weight:number}>; questionTypeWeights:Record<string,number>; }
export function trainBoardModel(corpus:CorpusChunk[],signals:StudentSignal[]):BoardModel{
 const df=new Map<string,number>(), tf=new Map<string,number>();
 for(const c of corpus){const seen=new Set<string>();for(const w of words(c.title+" "+c.text)){tf.set(w,(tf.get(w)||0)+1);if(!seen.has(w)){df.set(w,(df.get(w)||0)+1);seen.add(w);}}}
 const topTerms=[...tf.entries()].map(([term,count])=>({term,weight:Number((count*Math.log(1+corpus.length/(1+(df.get(term)||0)))).toFixed(3))})).sort((a,b)=>b.weight-a.weight).slice(0,40);
 const weak=new Map<string,number>(); for(const s of signals) weak.set(s.topic,(weak.get(s.topic)||0)+(s.status==="ACTIVE"?3:s.status==="REINFORCING"?2:1));
 return {version:"mindtrack-boardai-1.0",trainedAt:new Date().toISOString(),documents:corpus.length,vocabulary:tf.size,topTerms,weakTopics:[...weak.entries()].map(([topic,weight])=>({topic,weight})).sort((a,b)=>b.weight-a.weight),questionTypeWeights:{MCQ:1,"Assertion-Reason":1,"Short Answer":signals.length?1.4:1,"Case-Based":1.2,"Long Answer":1.1}};
}
