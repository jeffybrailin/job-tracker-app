import { PORTALS, normalizePortal, portalArgs, type PortalQuery, type PortalResult } from "./model.ts";
type Json = Record<string, unknown>;
const VERSION = "2025-03-26";
const MAX_RESPONSE = 400_000;
function obj(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}
async function rpcResponse(response: Response, id:number): Promise<Json> {
  if (!response.ok) { await response.body?.cancel(); throw new Error(response.status === 429 ? "Portal rate limit" : "Portal unavailable"); }
  const reader=response.body?.getReader();
  if (!reader) throw new Error("Empty portal response");
  const decoder=new TextDecoder();
  const sse=response.headers.get("content-type")?.includes("text/event-stream");
  let raw="", size=0;
  try {
    for (;;) {
      const next=await reader.read();
      if (next.done) break;
      size+=next.value.byteLength;
      if (size>MAX_RESPONSE) throw new Error("Oversized portal response");
      raw+=decoder.decode(next.value,{stream:true});
      if (sse) {
        const frames=raw.split(/\r?\n\r?\n/);
        raw=frames.pop()??"";
        for (const frame of frames) {
          const text=frame.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trim()).join("\n");
          if (!text) continue;
          const row=obj(JSON.parse(text));
          if (row.id===id) return row;
        }
      }
    }
    if (sse) throw new Error("No portal response");
    return obj(JSON.parse(raw+decoder.decode()));
  } finally { await reader.cancel().catch(()=>{}); }
}
// Fixed, documented remote endpoints and read-only tool only. Never accept a
// URL, tool name, user auth token, server instructions or arbitrary RPC payload.
export async function searchPortal(input:PortalQuery, send:typeof fetch=fetch, now=new Date()):Promise<PortalResult> {
  const endpoint=PORTALS.find(row=>row.id===input.provider)?.endpoint;
  if (!endpoint) throw new Error("Unknown portal");
  const signal=AbortSignal.timeout(12000);
  const headers:Record<string,string>={"Content-Type":"application/json",Accept:"application/json, text/event-stream"};
  const post=(payload:Json)=>send(endpoint,{method:"POST",headers:{...headers},body:JSON.stringify({jsonrpc:"2.0",...payload}),signal,redirect:"error",cache:"no-store"});
  const init=await post({id:1,method:"initialize",params:{protocolVersion:VERSION,capabilities:{},clientInfo:{name:"grow-track",version:"1.0.0"}}});
  const session=init.headers.get("mcp-session-id");
  const handshake=await rpcResponse(init,1);
  if (handshake.id!==1 || handshake.error || obj(handshake.result).protocolVersion!==VERSION) throw new Error("Unsupported portal protocol");
  headers["MCP-Protocol-Version"]=VERSION;
  if (session) {
    if (!/^[\x21-\x7e]{1,256}$/.test(session)) throw new Error("Invalid portal session");
    headers["Mcp-Session-Id"]=session;
  }
  try {
    const ack=await post({method:"notifications/initialized"});
    if (!ack.ok) throw new Error("Portal initialization failed");
    await ack.body?.cancel();
    const reply=await rpcResponse(await post({id:2,method:"tools/call",params:{name:"search_jobs",arguments:portalArgs(input)}}),2);
    const result=obj(reply.result);
    if (reply.id!==2 || reply.error || result.isError===true) throw new Error("Portal search failed");
    let data=result.structuredContent;
    if (!data && Array.isArray(result.content)) {
      const block=result.content.find((item:unknown)=>obj(item).type==="text" && typeof obj(item).text==="string");
      data=JSON.parse(String(obj(block).text??"null"));
    }
    return normalizePortal(input,data,now);
  } finally {
    // Both current providers are stateless; close a session only if one was assigned.
    if (session) void send(endpoint,{method:"DELETE",headers:{...headers},signal:AbortSignal.timeout(1500),redirect:"error",cache:"no-store"}).then(response=>response.body?.cancel()).catch(()=>{});
  }
}
