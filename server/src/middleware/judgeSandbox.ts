import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db.js";
import { verifyAuthToken } from "../lib/auth.js";
import { isJudgeDemoEmail } from "../services/judgeDemo.js";
const ALLOWED = new Set(["POST /api/tutor/submit","POST /api/tutor/teach-back","POST /api/tutor/extract-question","POST /api/auth/login","POST /api/auth/judge-demo","POST /api/auth/logout"]);
/** Judge Demo sandbox: reads + ephemeral tutor evaluation only. */
export async function blockJudgeMutations(req:Request,res:Response,next:NextFunction):Promise<void>{
 if(["GET","HEAD","OPTIONS"].includes(req.method)){next();return}
 if(ALLOWED.has(`${req.method} ${req.path}`)){next();return}
 const h=req.headers.authorization; if(!h?.startsWith("Bearer ")){next();return}
 try{
  const payload=verifyAuthToken(h.slice(7).trim());
  const user=await prisma.user.findUnique({where:{id:payload.userId},select:{email:true}});
  if(user&&isJudgeDemoEmail(user.email)){res.status(403).json({error:"Judge Demo sandbox: changes are not saved for this account.",code:"JUDGE_SANDBOX"});return}
 }catch{/* auth middleware will reject */}
 next();
}
