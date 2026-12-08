import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type" };
Deno.serve(async (req) => {
 if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
 try {
  const auth=req.headers.get("Authorization")||"";
  const sb=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:userErr}=await sb.auth.getUser();
  if(userErr||!user) return Response.json({error:"Não autorizado"},{status:401,headers:cors});
  const {report_id}=await req.json();
  const {data:report,error}=await sb.from("emporio_daily_reports").select("id,audio_path").eq("id",report_id).single();
  if(error||!report) return Response.json({error:"Relatório não encontrado"},{status:404,headers:cors});
  const {data:file,error:downloadErr}=await sb.storage.from("daily-reports").download(report.audio_path);
  if(downloadErr||!file) throw new Error("Não foi possível abrir o áudio.");
  const key=Deno.env.get("OPENAI_API_KEY");
  if(!key) return Response.json({saved:true,transcription_configured:false,message:"Áudio salvo; falta configurar OPENAI_API_KEY como segredo da função."},{headers:cors});
  const form=new FormData(); form.append("file",file,"relatorio.webm"); form.append("model","gpt-4o-mini-transcribe"); form.append("language","pt");
  const response=await fetch("https://api.openai.com/v1/audio/transcriptions",{method:"POST",headers:{Authorization:"Bearer "+key},body:form});
  const result=await response.json();
  if(!response.ok) throw new Error(result.error?.message||"Falha na transcrição.");
  const {error:updateErr}=await sb.from("emporio_daily_reports").update({transcript:result.text,status:"pending"}).eq("id",report.id);
  if(updateErr) throw updateErr;
  return Response.json({saved:true,transcript:result.text},{headers:cors});
 } catch(e) { return Response.json({error:e.message||"Erro interno"},{status:500,headers:cors}); }
});