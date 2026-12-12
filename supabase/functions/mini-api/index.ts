import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-mini-admin-key, x-telegram-bot-api-secret-token","Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS"};
const json=(x,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const enc=new TextEncoder();
const hex=(b:Uint8Array)=>Array.from(b).map(x=>x.toString(16).padStart(2,"0")).join("");
const sha=async(s:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))));
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function cryptoKey(){const raw=await crypto.subtle.digest("SHA-256",enc.encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!));return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function seal(s:string){const iv=crypto.getRandomValues(new Uint8Array(12));const c=await crypto.subtle.encrypt({name:"AES-GCM",iv},await cryptoKey(),enc.encode(s));return b64(iv)+"."+b64(new Uint8Array(c))}
async function open(s:string){const [i,c]=s.split(".");const p=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(i)},await cryptoKey(),un64(c));return new TextDecoder().decode(p)}
async function adminOk(req:Request){const k=req.headers.get("x-mini-admin-key")||"";if(!k)return false;const {data}=await supabase.from("admin_keys").select("active").eq("key_hash",await sha(k)).maybeSingle();return data?.active===true}
async function tg(token:string,method:string,body:any){const r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const j=await r.json();if(!j.ok)throw new Error(j.description||"Telegram API error");return j.result}
async function meta(client:any,eventId:string,eventTime:number,userId?:string){if(!client.meta_pixel_id||!client.meta_capi_token_enc)return;const token=await open(client.meta_capi_token_enc);const ud:any={};if(userId)ud.external_id=[await sha(userId)];const payload={data:[{event_name:"Subscribe",event_time:eventTime,event_id:eventId,action_source:"website",user_data:ud,custom_data:{client_name:client.client_name}}]};const r=await fetch("https://graph.facebook.com/v22.0/"+client.meta_pixel_id+"/events?access_token="+encodeURIComponent(token),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const j=await r.json();if(!r.ok)throw new Error(JSON.stringify(j))}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const url=new URL(req.url);const parts=url.pathname.split("/").filter(Boolean);const action=parts.join("/");
 try{
  if(action.startsWith("telegram/")){
   const code=action.split("/")[1];const {data:client}=await supabase.from("clients").select("*").eq("short_code",code).eq("active",true).is("deleted_at",null).maybeSingle();if(!client)return json({error:"client not found"},404);
   const secret=req.headers.get("x-telegram-bot-api-secret-token")||"";const expected=await open(client.telegram_webhook_secret_enc);if(secret!==expected)return json({error:"unauthorized"},401);
   const update=await req.json();const {error:dup}=await supabase.from("telegram_updates").insert({client_id:client.id,update_id:update.update_id});if(dup)return json({ok:true,duplicate:true});
   const jr=update.chat_join_request;if(jr){const uid=String(jr.from.id);const eventId="tg_"+code+"_"+uid;const {data:user,error}=await supabase.from("telegram_users").insert({client_id:client.id,telegram_user_id:uid,first_name:jr.from.first_name||null,username:jr.from.username||null}).select("id").maybeSingle();if(!error&&user){await supabase.from("tracking_events").insert({client_id:client.id,event_id:eventId,event_name:"Subscribe",event_source:"telegram",telegram_user_id:uid,source_url:jr.invite_link?.invite_link||null});try{await meta(client,eventId,Math.floor(Date.now()/1000),uid)}catch(e){await supabase.from("meta_event_queue").upsert({client_id:client.id,event_id:eventId,payload:{telegram_user_id:uid},last_error:String(e),status:"pending"},{onConflict:"client_id,event_id"})}}}
   return json({ok:true});
  }
  if(action==="redirect"){const code=url.searchParams.get("code")||"";const {data:c}=await supabase.from("clients").select("*").eq("short_code",code).eq("active",true).is("deleted_at",null).maybeSingle();if(!c)return json({error:"unknown link"},404);const eid=crypto.randomUUID();await supabase.from("tracking_events").insert({client_id:c.id,event_id:eid,event_name:"PageView",event_source:"redirect",source_url:c.landing_page_url});return Response.redirect(c.landing_page_url,302)}
  if(action==="track"&&req.method==="POST"){const b=await req.json();const {data:c}=await supabase.from("clients").select("id").eq("short_code",b.code).eq("active",true).is("deleted_at",null).maybeSingle();if(!c)return json({error:"unknown client"},404);await supabase.from("tracking_events").upsert({client_id:c.id,event_id:b.event_id||crypto.randomUUID(),event_name:b.event_name==="TelegramJoinClick"?"TelegramJoinClick":"PageView",event_source:"browser",source_url:String(b.source_url||"").slice(0,1000)},{onConflict:"client_id,event_id",ignoreDuplicates:true});return json({ok:true})}
  if(!await adminOk(req))return json({error:"unauthorized"},401);
  if(action==="clients"&&req.method==="GET"){const {data,error}=await supabase.from("clients").select("id,client_name,landing_page_url,telegram_chat_id,meta_pixel_id,short_code,active,created_at").is("deleted_at",null).order("created_at",{ascending:false});if(error)throw error;return json({clients:data})}
  if(action==="clients"&&req.method==="POST"){const b=await req.json();if(!b.client_name||!b.landing_page_url||!b.telegram_bot_token||!b.telegram_chat_id) return json({error:"Client name, landing URL, bot token and channel/group ID are required"},400);const target=new URL(b.landing_page_url);if(!["http:","https:"].includes(target.protocol))return json({error:"Invalid landing URL"},400);const code=Array.from(crypto.getRandomValues(new Uint8Array(5))).map(x=>"abcdefghijklmnopqrstuvwxyz0123456789"[x%36]).join("");const webhookSecret=Array.from(crypto.getRandomValues(new Uint8Array(24))).map(x=>x.toString(16).padStart(2,"0")).join("");const {data,error}=await supabase.from("clients").insert({client_name:b.client_name,landing_page_url:target.toString(),telegram_bot_token_enc:await seal(b.telegram_bot_token),telegram_chat_id:b.telegram_chat_id,meta_pixel_id:b.meta_pixel_id||null,meta_capi_token_enc:b.meta_capi_token?await seal(b.meta_capi_token):null,telegram_webhook_secret_enc:await seal(webhookSecret),short_code:code}).select("id,client_name,landing_page_url,telegram_chat_id,meta_pixel_id,short_code,active").single();if(error)throw error;return json({client:data,webhook_secret:undefined},201)}
  const id=action.split("/")[1];
  if(action.startsWith("clients/")&&req.method==="PATCH"){const b=await req.json();const patch:any={};for(const k of ["client_name","landing_page_url","telegram_chat_id","meta_pixel_id","active"])if(b[k]!==undefined)patch[k]=b[k];if(b.telegram_bot_token)patch.telegram_bot_token_enc=await seal(b.telegram_bot_token);if(b.meta_capi_token)patch.meta_capi_token_enc=await seal(b.meta_capi_token);patch.updated_at=new Date().toISOString();const {data,error}=await supabase.from("clients").update(patch).eq("id",id).select("id,client_name,landing_page_url,telegram_chat_id,meta_pixel_id,short_code,active").single();if(error)throw error;return json({client:data})}
  if(action.startsWith("clients/")&&req.method==="DELETE"){const {error}=await supabase.from("clients").update({active:false,deleted_at:new Date().toISOString()}).eq("id",id);if(error)throw error;return json({ok:true})}
  if(action.startsWith("invite/")&&req.method==="POST"){const {data:c}=await supabase.from("clients").select("*").eq("id",id).eq("active",true).maybeSingle();if(!c)return json({error:"client not found"},404);const token=await open(c.telegram_bot_token_enc);const inv=await tg(token,"createChatInviteLink",{chat_id:c.telegram_chat_id,creates_join_request:true,name:"Mini tracking "+c.short_code});return json({invite_link:inv.invite_link})}
  if(action.startsWith("webhook/")&&req.method==="POST"){const {data:c}=await supabase.from("clients").select("*").eq("id",id).eq("active",true).maybeSingle();if(!c)return json({error:"client not found"},404);const token=await open(c.telegram_bot_token_enc);const secret=await open(c.telegram_webhook_secret_enc);const endpoint=Deno.env.get("SUPABASE_URL")+"/functions/v1/mini-api/telegram/"+c.short_code;const result=await tg(token,"setWebhook",{url:endpoint,secret_token:secret,allowed_updates:["chat_join_request"]});return json({ok:result===true||!!result,webhook_url:endpoint})}
  if(action==="stats"&&req.method==="GET"){
   const since=new Date(Date.now()-3*24*60*60*1000).toISOString();
   const {data:clients,error:clientsError}=await supabase.from("clients").select("id,client_name,short_code,active").is("deleted_at",null).order("created_at",{ascending:false});
   if(clientsError)throw clientsError;
   const rows=await Promise.all((clients||[]).map(async(c:any)=>{
    const countEvent=async(name:string)=>{
     const {count,error}=await supabase.from("tracking_events").select("id",{count:"exact",head:true}).eq("client_id",c.id).eq("event_name",name).gte("created_at",since);
     if(error)throw error;
     return count||0;
    };
    const [adClicks,pageViews,telegramClicks,joinRequests]=await Promise.all([countEvent("AdClick"),countEvent("PageView"),countEvent("TelegramJoinClick"),countEvent("Subscribe")]);
    return {client_id:c.id,client_name:c.client_name,short_code:c.short_code,active:c.active,ad_clicks:adClicks,page_views:pageViews,telegram_clicks:telegramClicks,join_requests:joinRequests,conversion_rate:adClicks?Number((joinRequests/adClicks*100).toFixed(1)):0};
   }));
   return json({period_days:3,clients:rows,totals:rows.reduce((a:any,c:any)=>({ad_clicks:a.ad_clicks+c.ad_clicks,page_views:a.page_views+c.page_views,telegram_clicks:a.telegram_clicks+c.telegram_clicks,join_requests:a.join_requests+c.join_requests}),{ad_clicks:0,page_views:0,telegram_clicks:0,join_requests:0})});
  }
  return json({error:"not found"},404);
 }catch(e){return json({error:e instanceof Error?e.message:"server error"},500)}
});