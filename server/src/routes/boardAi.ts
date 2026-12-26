import { Router } from "express";
import { z } from "zod";
import crypto from "node:crypto";
// @ts-ignore pdf-parse root entry loads test file in production
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { generateBoardPaper, trainBoardModel, type CorpusChunk } from "../services/boardAi.js";
import { recallBriefingAsContext } from "../services/memory.js";
import pretrainedModel from "../data/boardModel.json" with { type: "json" };
const router=Router(); router.use(requireAuth);
const genSchema=z.object({board:z.enum(["CBSE","ICSE","WBBSE"]),classLevel:z.string().min(1).max(20),subject:z.string().min(2).max(80),chapter:z.string().min(2).max(120),totalMarks:z.number().int().min(10).max(80).default(20)});
router.post("/generate",async(req,res)=>{
 const body=genSchema.parse(req.body); const userId=req.user!.id;
 const [misconceptions,notes,enrollments,briefing]=await Promise.all([
  prisma.misconceptionRecord.findMany({where:{studentId:userId},orderBy:{lastSeenAt:"desc"},take:12}),
  prisma.note.findMany({where:{ownerId:userId},orderBy:{createdAt:"desc"},take:30}),
  prisma.enrollment.findMany({where:{studentId:userId},select:{batchId:true}}),
  recallBriefingAsContext(userId,`${body.subject} ${body.chapter}`).catch(()=>""),
 ]);
 const materials=enrollments.length?await prisma.batchMaterial.findMany({where:{batchId:{in:enrollments.map(e=>e.batchId)},content:{not:null}},take:30}):[];
 const corpus:CorpusChunk[]=[...(pretrainedModel.corpus as CorpusChunk[]),
  ...notes.map(n=>({title:n.title,text:n.contentText,source:n.sourceType==="BOARD_CORPUS"?"Uploaded book/PYQ corpus":"Student note"})),
  ...materials.map(m=>({title:m.filename,text:m.content||"",source:"Teacher syllabus/material"})),
  ...(briefing?[{title:"Geniffy briefing",text:briefing,source:"Geniffy student memory"}]:[]),
 ];
 const signals=misconceptions.filter(m=>`${m.topic} ${m.description}`.toLowerCase().includes(body.chapter.toLowerCase().split(" ")[0])||m.status!=="MASTERED")
  .map(m=>({topic:m.topic,description:m.description,status:m.status}));
 res.json({paper:generateBoardPaper(body,signals,corpus),corpusUsed:corpus.length,model:{version:pretrainedModel.version,documents:pretrainedModel.documents,vocabulary:pretrainedModel.vocabulary}});
});
async function autoTrain(userId:string){const [notes,mis]=await Promise.all([prisma.note.findMany({where:{ownerId:userId},take:100}),prisma.misconceptionRecord.findMany({where:{studentId:userId},take:100})]);const corpus=[...(pretrainedModel.corpus as CorpusChunk[]),...notes.filter(n=>n.sourceType!=="BOARD_MODEL").map(n=>({title:n.title,text:n.contentText,source:n.sourceType}))];const model=trainBoardModel(corpus,mis.map(m=>({topic:m.topic,description:m.description,status:m.status})));const contentText=JSON.stringify(model);const hash=crypto.createHash("sha256").update("BOARD_MODEL"+userId).digest("hex");await prisma.note.upsert({where:{ownerId_contentHash:{ownerId:userId,contentHash:hash}},update:{contentText,summary:`Auto-trained MindTrack core LLM/RAG: ${model.documents} docs, ${model.vocabulary} terms`},create:{ownerId:userId,title:"MindTrack core AI auto-trained model",sourceType:"BOARD_MODEL",contentText,contentHash:hash,summary:`Auto-trained MindTrack core LLM/RAG: ${model.documents} docs, ${model.vocabulary} terms`,geniffyStatus:"trained-local"}});return model;}
const corpusSchema=z.object({title:z.string().min(2).max(160),text:z.string().max(120000).optional(),url:z.string().url().max(2000).optional(),pdfBase64:z.string().max(14000000).optional(),board:z.string().max(30).optional(),subject:z.string().max(80).optional(),chapter:z.string().max(120).optional()});
router.post("/corpus",async(req,res)=>{
 const body=corpusSchema.parse(req.body); const userId=req.user!.id;
 let extracted=body.text||"";
 if(body.pdfBase64){const parsed=await pdfParse(Buffer.from(body.pdfBase64,"base64"));extracted=parsed.text;}
 if(body.url){
   const u=new URL(body.url);
   if(!["http:","https:"].includes(u.protocol)||/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) return res.status(400).json({error:"Only public http/https links are allowed"});
   const r=await fetch(u,{signal:AbortSignal.timeout(15000)}); if(!r.ok) return res.status(400).json({error:"Could not fetch link"});
   const buf=Buffer.from(await r.arrayBuffer()); if(buf.length>10000000) return res.status(413).json({error:"File too large"});
   extracted=(r.headers.get("content-type")||"").includes("pdf")||u.pathname.toLowerCase().endsWith(".pdf")?(await pdfParse(buf)).text:buf.toString("utf8").replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ");
 }
 if(extracted.trim().length<80) return res.status(400).json({error:"No extractable text found. For scanned PDF, upload a text PDF or paste text."});
 const contentText=`Board: ${body.board||""}\nSubject: ${body.subject||""}\nChapter: ${body.chapter||""}\nSource: ${body.url||"uploaded PDF/text"}\n\n${extracted.slice(0,120000)}`;
 const hash=crypto.createHash("sha256").update(contentText).digest("hex");
 const note=await prisma.note.upsert({where:{ownerId_contentHash:{ownerId:userId,contentHash:hash}},update:{title:body.title,sourceType:"BOARD_CORPUS",contentText},create:{ownerId:userId,title:body.title,sourceType:"BOARD_CORPUS",contentText,contentHash:hash,summary:"BoardAI book/PYQ corpus indexed for retrieval-grounded question generation.",keyConcepts:JSON.stringify([body.subject,body.chapter].filter(Boolean)),geniffyStatus:"indexed-local"}});
 const model=await autoTrain(userId);res.status(201).json({ok:true,id:note.id,chars:contentText.length,model:{documents:model.documents,vocabulary:model.vocabulary},message:"Material indexed and core AI auto-trained locally. No Gemini API used."});
});
export default router;

const boardSchema=z.object({board:z.enum(["CBSE","ICSE","WBBSE"]),classLevel:z.string().min(1).max(60)});
router.post("/profile-board",async(req,res)=>{
 const body=boardSchema.parse(req.body); const userId=req.user!.id;
 const existing=await prisma.profile.findUnique({where:{userId}});
 let interests:string[]=[]; try{interests=JSON.parse(existing?.interests||"[]")}catch{}
 interests=[`board:${body.board}`,...interests.filter(x=>!x.startsWith("board:"))];
 const profile=await prisma.profile.upsert({where:{userId},update:{classLevel:body.classLevel,interests:JSON.stringify(interests)},create:{userId,classLevel:body.classLevel,interests:JSON.stringify(interests)}});
 res.json({ok:true,board:body.board,classLevel:profile.classLevel});
});
router.get("/profile-board",async(req,res)=>{
 const profile=await prisma.profile.findUnique({where:{userId:req.user!.id}});
 let interests:string[]=[]; try{interests=JSON.parse(profile?.interests||"[]")}catch{}
 res.json({board:interests.find(x=>x.startsWith("board:"))?.slice(6)||"CBSE",classLevel:profile?.classLevel||"10"});
});

router.post("/train",async(req,res)=>{
 const userId=req.user!.id;
 const [notes,misconceptions]=await Promise.all([prisma.note.findMany({where:{ownerId:userId},take:100}),prisma.misconceptionRecord.findMany({where:{studentId:userId},take:100})]);
 const corpus=notes.filter(n=>n.sourceType!=="BOARD_MODEL").map(n=>({title:n.title,text:n.contentText,source:n.sourceType}));
 const model=trainBoardModel(corpus,misconceptions.map(m=>({topic:m.topic,description:m.description,status:m.status})));
 const contentText=JSON.stringify(model); const hash=crypto.createHash("sha256").update("BOARD_MODEL"+userId).digest("hex");
 await prisma.note.upsert({where:{ownerId_contentHash:{ownerId:userId,contentHash:hash}},update:{contentText,summary:`Trained BoardAI model: ${model.documents} docs, ${model.vocabulary} terms`},create:{ownerId:userId,title:"MindTrack BoardAI trained model",sourceType:"BOARD_MODEL",contentText,contentHash:hash,summary:`Trained BoardAI model: ${model.documents} docs, ${model.vocabulary} terms`,geniffyStatus:"trained-local"}});
 res.json({ok:true,model,message:"Your own BoardAI model trained locally on uploaded corpus + student misconceptions. No Gemini API."});
});

function detectMeta(text:string){
 const lower=text.toLowerCase();
 const board=lower.includes("icse")?"ICSE":lower.includes("wbbse")||lower.includes("madhyamik")?"WBBSE":"CBSE";
 const classMatch=lower.match(/class\s*(1[0-2]|[1-9])/)||lower.match(/leph1|lepy1/); const classLevel=classMatch?.[1]||(lower.includes("leph")?"12":"10");
 const subjects=["Mathematics","Physics","Chemistry","Biology","English","Social Science","Accountancy","Science","EVS"];
 let subject=subjects.find(x=>lower.includes(x.toLowerCase()))||"Mathematics";
 if(/electromagnetic|electric field|magnetic field|energy density|wavelength|frequency/.test(lower))subject="Physics";
 const lines=text.split(/\n+/).map(x=>x.trim()).filter(x=>x.length>2&&x.length<110);
 let chapter="";
 const known:[RegExp,string][]=[[/leph101/i,"Electric Charges and Fields"],[/leph102/i,"Electrostatic Potential and Capacitance"],[/leph103/i,"Current Electricity"],[/leph104/i,"Moving Charges and Magnetism"],[/leph105/i,"Magnetism and Matter"],[/leph106/i,"Electromagnetic Induction"],[/leph107|alternating current/i,"Alternating Current"],[/leph108/i,"Electromagnetic Waves"],[/leph109/i,"Ray Optics and Optical Instruments"],[/leph110/i,"Wave Optics"],[/leph111/i,"Dual Nature of Radiation and Matter"],[/leph112/i,"Atoms"],[/leph113/i,"Nuclei"],[/leph114/i,"Semiconductor Electronics"],[/moving charges and magnetism|lorentz force|force on an electric charge/i,"Moving Charges and Magnetism"],[/magnetism and matter/i,"Magnetism and Matter"],[/electromagnetic waves|energy density in e field/i,"Electromagnetic Waves"],[/units and measurements/i,"Units and Measurements"],[/motion in a straight line/i,"Motion in a Straight Line"],[/motion in a plane/i,"Motion in a Plane"],[/laws of motion/i,"Laws of Motion"],[/real numbers/i,"Real Numbers"],[/polynomials/i,"Polynomials"],[/trigonometry/i,"Introduction to Trigonometry"],[/chemical reactions/i,"Chemical Reactions and Equations"],[/light\s*[-–]\s*reflection/i,"Light – Reflection and Refraction"],[/electricity/i,"Electricity"]];
 for(const [re,name] of known)if(re.test(text)){chapter=name;break;}
 if(!chapter){for(let i=0;i<lines.length;i++){if(/^chapter\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i.test(lines[i])){const next=lines.slice(i+1,i+5).find(x=>/[A-Za-z]{4}/.test(x)&&!/^chapter/i.test(x));if(next){chapter=next.replace(/\s+/g," ");break;}}}}
 if(!chapter)chapter=lines.find(x=>/chapter|unit/i.test(x)&&x.length>12)||lines.find(x=>/[A-Za-z]{5}/.test(x))||"Board Chapter";
 chapter=chapter.replace(/^chapter\s+\S+\s*[:.-]?\s*/i,"").trim();
 return {board,classLevel,subject,chapter};
}
router.post("/add-subject-from-material",async(req,res)=>{
 const body=corpusSchema.parse(req.body); const userId=req.user!.id;
 let extracted=body.text||"";
 if(body.pdfBase64){const parsed=await pdfParse(Buffer.from(body.pdfBase64,"base64"));extracted=parsed.text;}
 if(body.url){const u=new URL(body.url);const r=await fetch(u,{signal:AbortSignal.timeout(15000)});const buf=Buffer.from(await r.arrayBuffer());extracted=(r.headers.get("content-type")||"").includes("pdf")||u.pathname.toLowerCase().endsWith(".pdf")?(await pdfParse(buf)).text:buf.toString("utf8").replace(/<[^>]+>/g," ");}
 if(extracted.trim().length<80) return res.status(400).json({error:"No extractable text found"});
 const meta=detectMeta(`${body.title} ${body.board||""} ${body.subject||""} ${body.chapter||""} ${extracted.slice(0,4000)}`);
 const subject=await prisma.subject.create({data:{studentId:userId,name:`${meta.subject} - ${meta.chapter}`,description:`${meta.chapter} · Auto-added by BoardAI from ${body.title}`,academicLevel:`${meta.board} Class ${meta.classLevel}`,learningGoal:`Master ${meta.chapter} for ${meta.board} board exam`,topics:{create:[{title:meta.chapter,description:"Auto-detected by BoardAI core from book/link/PDF",learningOrder:0,keyConcepts:JSON.stringify([meta.board,meta.subject,meta.chapter])}]}} ,include:{topics:true}});
 const contentText=`Board: ${meta.board}\nClass: ${meta.classLevel}\nSubject: ${meta.subject}\nChapter: ${meta.chapter}\nSource: ${body.url||body.title}\n\n${extracted.slice(0,120000)}`;
 const hash=crypto.createHash("sha256").update(contentText).digest("hex");
 await prisma.note.upsert({where:{ownerId_contentHash:{ownerId:userId,contentHash:hash}},update:{contentText,sourceType:"BOARD_CORPUS"},create:{ownerId:userId,title:body.title,sourceType:"BOARD_CORPUS",contentText,contentHash:hash,summary:"Auto-added subject material indexed by BoardAI core.",geniffyStatus:"indexed-local"}});
 const model=await autoTrain(userId);res.status(201).json({ok:true,meta,subject,model:{documents:model.documents,vocabulary:model.vocabulary},message:"Subject created and core AI auto-trained on this material."});
});
