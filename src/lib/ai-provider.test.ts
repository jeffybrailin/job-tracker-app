import {parseResumeText} from "./resume/extract.ts";
import {geminiJson} from "./gemini.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {generate as guardedGenerate, providerOrder} from "./ai-provider.ts";
import {groundedEdit} from "./ats/tailoring.ts";
import {acceptCopilotRewrite} from "./career-platform.ts";

const allow = async () => true;
const generate = <T>(providers: Parameters<typeof guardedGenerate>[0], instruction: string, source: string, validate: (value: Record<string, unknown>) => T | null, ...rest: Parameters<typeof guardedGenerate<T>> extends [unknown,unknown,unknown,unknown,unknown,...infer R] ? R : never) => guardedGenerate(providers,instruction,source,validate,allow,...rest);
const keys = {GEMINI_API_KEY:"test-google", GROQ_API_KEY:"test-groq"};
const both = providerOrder(true, "both", "configured");
const accept = (data: Record<string,unknown>) => data.ok === true ? "valid" : null;
function google(value: unknown) {
  return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(value)}]}}]});
}
function groq(value: unknown) {
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(value)}}]});
}

test("strict consent and named providers only", async () => {
  assert.deepEqual(providerOrder(true,undefined,"gemini"),["gemini"]);
  assert.deepEqual(providerOrder(true,"groq","configured"),["groq"]);
  let calls = 0;
  for (const order of [providerOrder(false,"both","configured"),providerOrder("true","both","gemini"),
    providerOrder(true,"https://example.org","configured"), providerOrder(true,null,"configured")]) {
    assert.equal(await generate(order,"edit","data",accept,keys,async()=>{ calls++; return google({ok:true}); }), null);
  }
  assert.equal(calls,0);
});

test("fixed endpoints and separate header credentials, never in URL or payload", async () => {
  for (const provider of both) {
    const seen: Request[] = [];
    const valid = await generate([provider],"edit","data",accept,keys,async(url,init) => {
      seen.push(new Request(url,init));
      return provider==="gemini" ? google({ok:true}) : groq({ok:true});
    });
    assert.equal(valid?.provider,provider);
    const [req] = seen;
    assert.equal(req.redirect,"error");
    assert.equal(req.cache,"no-store");
    assert.equal(new URL(req.url).host,provider==="gemini"?"generativelanguage.googleapis.com":"api.groq.com");
    const payload = await req.text();
    assert.doesNotMatch(req.url + payload,/test-google|test-groq/);
    if (provider === "groq") {
      assert.equal(JSON.parse(payload).model, "openai/gpt-oss-120b");
      assert.equal(JSON.parse(payload).reasoning_effort, "low");
    }
    assert.equal(req.headers.get("authorization"),provider==="groq"?"Bearer test-groq":null);
    assert.equal(req.headers.get("x-goog-api-key"),provider==="gemini"?"test-google":null);
  }
});

test("outages and malformed replies use the authorized backup once", async () => {
  for (const first of [() => {throw new Error("timeout");},()=>new Response("",{status:429}),
    ()=>new Response("",{status:503}),()=>new Response("bad"),()=>google([]),()=>google({}),
    ()=>new Response("x".repeat(131073))]) {
    let calls=0;
    const result = await generate(both,"edit","data",accept,keys,async()=>++calls===1?first():groq({ok:true}));
    assert.equal(result?.provider,"groq");
    assert.equal(calls,2);
  }
});

test("no fallback on refusal, unselected provider or absent keys", async () => {
  let calls=0;
  const fail = async () => { calls++; return new Response("",{status:503}); };
  assert.equal(await generate(both,"edit","data",accept,{},fail),null);
  assert.equal(await generate(["gemini"],"edit","data",accept,keys,fail),null);
  assert.equal(await generate(both,"edit","data",accept,keys,async()=>{
    calls++; return Response.json({promptFeedback:{blockReason:"SAFETY"}});
  }),null);
  assert.equal(calls,2);
});

test("ATS and career validators reject unsupported answers before fallback", async () => {
  const source = "Built a SQL parser";
  const ats = await generate(both,"edit",source,p=>typeof p.edit==="string" && groundedEdit(source,p.edit)?p.edit:null,
    keys,async url=>String(url).includes("googleapis")?google({edit:"Added AWS"}):groq({edit:"Built SQL parser"}));
  assert.equal(ats?.value,"Built SQL parser");
  const coach = await generate(both,"edit",source,p=>acceptCopilotRewrite(p.paragraphs,source),
    keys,async url=>String(url).includes("googleapis")?google({paragraphs:["You are eligible"]}):groq({paragraphs:[source]}));
  assert.equal(coach?.provider,"groq");
});

test("resume import validates structure and email never crosses to Groq", async t => {
  const saved = process.env;
  process.env = {...saved,...keys};
  t.after(() => {process.env = saved;});
  const hosts: string[] = [];
  t.mock.method(globalThis,"fetch",async (url: string) => {
    hosts.push(new URL(url).hostname);
    return url.includes("googleapis") ? google({unrelated:true}) :
      groq({summary:"Test",skills:["SQL"],projects:[],education:[],experience:[]});
  });
  const sample = "Synthetic candidate with SQL and database experience.";
  await assert.rejects(parseResumeText(sample,false,"both",allow));
  assert.equal(hosts.length,0);
  const result = await parseResumeText(sample,true,"both",allow);
  assert.equal(result.provider,"groq");
  assert.deepEqual(result.resume.skills,["SQL"]);
  assert.equal((await geminiJson("classify","synthetic message",allow))?.unrelated,true);
  assert.deepEqual(hosts,["generativelanguage.googleapis.com","api.groq.com","generativelanguage.googleapis.com"]);
});


test("AI import preserves Resume Studio contact, certification and achievement evidence", async t => {
  const saved = process.env;
  process.env = {...saved, ...keys};
  t.after(() => {process.env = saved;});
  t.mock.method(globalThis, "fetch", async () => groq({
    summary: "Synthetic developer",
    skills: ["SQL"], experience: [], projects: [], education: [],
    certifications: ["Invented certificate"], achievements: ["Invented award"],
    contact: {email: "incorrect@example.invalid", phone: "", location: ""}
  }));
  const sample = "Synthetic developer\nEmail: candidate@example.invalid\nPhone: 12345\nSkills: SQL\nCertifications: SQL Fundamentals\nAchievements: College coding contest";
  const result = await parseResumeText(sample, true, "groq",allow);
  assert.equal(result.resume.contact?.email, "candidate@example.invalid");
  assert.equal(result.resume.contact?.phone, "12345");
  assert.deepEqual(result.resume.certifications, ["SQL Fundamentals"]);
  assert.deepEqual(result.resume.achievements, ["College coding contest"]);
});

test("Groq coach requests strict paragraphs and still rejects unsupported claims", async () => {
  for (const line of ["Practice SQL.", "You are eligible"]) {
    const result = await generate(["groq"], "edit", "Practice SQL.",
      p => acceptCopilotRewrite(p.paragraphs, "Practice SQL."), keys, async (_, init) => {
        const body = JSON.parse(String(init?.body));
        if (!body.response_format.json_schema?.strict ||
            body.response_format.json_schema.schema.required[0] !== "paragraphs") throw new Error("Missing strict schema");
        return groq({ paragraphs: [line] });
      }, undefined, "career-notes");
    assert.equal(result?.provider, line === "Practice SQL." ? "groq" : undefined);
  }
});


test("durable AI budget denies unavailable quota and counts each fallback attempt", async () => {
  let calls = 0;
  let reservations = 0;
  const send = async () => { calls++; return new Response("", {status:429}); };
  assert.equal(await guardedGenerate(both,"edit","test",accept,async () => false, keys,send),null);
  assert.equal(await guardedGenerate(both,"edit","test",accept,async () => {throw new Error("offline");}, keys,send),null);
  assert.equal(calls,0);
  assert.equal(await guardedGenerate(both,"edit","test",accept,async () => ++reservations === 1, keys,send),null);
  assert.equal(reservations,2);
  assert.equal(calls,1);
});
