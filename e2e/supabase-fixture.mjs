// Loopback-only fake Supabase for Grow Track browser tests. Not imported by the application.
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";

const app = "http://127.0.0.1:4317";
const key = "fixture-local-only";
const timestamp = new Date().toISOString();
const alpha = "c0ffee00-0000-4000-8000-000000000001";
const beta = "c0ffee00-0000-4000-8000-000000000002";
const known = [alpha, beta];
const jobId = "c0ffee00-0000-4000-8000-000000000031";
const closedId = "c0ffee00-0000-4000-8000-000000000032";
const startupId = "c0ffee00-0000-4000-8000-0000000000aa";
const baseJob = {
  id: jobId, external_id: "fixture:one", title: "Platform Engineer", company: "Example Labs", city: "Bengaluru",
  location: "Bengaluru, India", country: "India", opportunity_type: "job", apply_url: "https://careers.example.org/jobs/platform",
  source_ats: "greenhouse", source_portal: "Greenhouse", description_snippet: "Build platform tools using Python and SQL.",
  posted_at: timestamp, discovered_at: timestamp, published_at: timestamp, last_verified_at: timestamp,
  health_checked_at: timestamp, verification_status: "verified_source", availability_state: "open",
  link_health: "working", listing_status: "open", is_stale: false, experience_band: "Fresher",
  role_category: "Engineering", company_type: "Startup", work_arrangement: "onsite",
};
const tables = {
  jobs: [baseJob,
    { ...baseJob, id: closedId, external_id: "fixture:closed", title: "Closed Research Role", description_snippet: "Study ecology and land use.", availability_state: "closed", listing_status: "closed" },
    { ...baseJob, id: "c0ffee00-0000-4000-8000-000000000033", external_id: "fixture:security", title: "Cybersecurity Engineer", company: "Secure Fixture", source_ats: "lever" },
    { ...baseJob, id: "c0ffee00-0000-4000-8000-000000000034", published_at: null, external_id: "fixture:sales", title: "Software Sales Executive", company: "Sales Fixture" },
    { ...baseJob, id: "c0ffee00-0000-4000-8000-000000000035", external_id: "fixture:intern", title: "Summer Research Intern", company: "Example Institute", country: "Switzerland", location: "Geneva, Switzerland", city: null, opportunity_type: "research_internship", eligibility_for_india: "stated_open", official_source_url: "https://careers.example.org/interns/summer", duration_text: "8 weeks", funding_details: "Stipend stated by the institute", accommodation_support: "not stated", travel_support: "not stated", application_deadline: "2027-03-01T00:00:00.000Z", organization_id: startupId },
    { ...baseJob, id: "c0ffee00-0000-4000-8000-000000000036", external_id: "fixture:restricted", title: "Restricted Fellowship", company: "Example Institute", country: "Switzerland", location: "Zurich, Switzerland", city: null, opportunity_type: "fellowship", eligibility_for_india: "stated_restricted", official_source_url: "https://careers.example.org/fellowships/restricted", duration_text: "10 weeks", funding_details: null, application_deadline: "2027-02-01T00:00:00.000Z" },
  ],
  profiles: known.map((user_id) => ({ user_id, full_name: user_id === alpha ? "Alex Fixture" : "Taylor Fixture", headline: "", student_profile_json: {}, parsed_resume_json: {}, created_at: timestamp, updated_at: timestamp })),
  applications: [], ats_analyses: [], email_events: [], application_status_events: [], mail_integrations: [],
  opportunity_imports: [], opportunity_dismissals: [], organization_follows: [], opportunity_notices: [],
  job_alerts: [], organizations: [{ id: startupId, name: "Example Labs", organization_type: "startup", industry: "Software", headquarters: "Bengaluru", country: "India", careers_url: "https://careers.example.org", verified_active_openings: 1, last_hiring_verified_at: timestamp }], sources: [{ id: "fixture-greenhouse", provider: "greenhouse", enabled: true, terms_review_status: "permitted", health: "ok", last_successful_at: timestamp }], source_runs: [],
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const sig = (value) => createHmac("sha256", key).update(value).digest("base64url");
const account = (id) => ({
  id, email: id === alpha ? "alex@example.invalid" : "taylor@example.invalid", aud: "authenticated", role: "authenticated",
  app_metadata: { provider: "github", providers: ["github"] }, user_metadata: { full_name: id === alpha ? "Alex Fixture" : "Taylor Fixture" },
  created_at: timestamp, updated_at: timestamp, email_confirmed_at: timestamp, identities: [],
});
function session(id) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({ sub: id, aud: "authenticated", role: "authenticated", exp, iat: exp - 3600 });
  return { access_token: unsigned + "." + sig(unsigned), refresh_token: "fixture-refresh-" + id, expires_in: 3600, expires_at: exp, token_type: "bearer", user: account(id) };
}

function userId(req) {
  const [a, b, c] = (req.headers.authorization ?? "").replace(/^Bearer /, "").split(".");
  if (!a || !b || !c || sig(a + "." + b) !== c) return null;
  try { const p = JSON.parse(Buffer.from(b, "base64url")); return known.includes(p.sub) && p.exp > Date.now() / 1000 ? p.sub : null; }
  catch { return null; }
}

async function jsonBody(req) {
  const chunks = [];
  for await (const part of req) chunks.push(part);
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

function orTerms(expression) {
  const text = expression.replace(/^\(|\)$/g, "");
  let depth = 0;
  let start = 0;
  const terms = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) {
      terms.push(text.slice(start, i));
      start = i + 1;
    }
  }
  terms.push(text.slice(start));
  return terms;
}

function matches(row, field, expr) {
  if (field === "or") {
    return orTerms(expr).some((term) => {
      if (term.startsWith("and(")) {
        return orTerms(term.slice(3)).every((part) => {
          const dot = part.indexOf(".");
          return dot > 0 && matches(row, part.slice(0, dot), part.slice(dot + 1));
        });
      }
      const split = term.indexOf(".");
      return split > 0 && matches(row, term.slice(0, split), term.slice(split + 1));
    });
  }
  let [op, ...rest] = expr.split(".");
  let negate = false;
  if (op === "not") { negate = true; op = rest.shift(); }
  const val = rest.join(".");
  const [rootField,jsonKey]=field.split("->>");
  const column = jsonKey ? row[rootField]?.[jsonKey]??null : row[field]??null;
  const comparable = String(column);
  let result = true;
  if (op === "eq") result = comparable === val;
  else if (op === "neq") result = comparable !== val;
  else if (op === "is") result = comparable === val;
  else if (op === "in") result = val.replace(/^\(|\)$/g, "").split(",").includes(comparable);
  else if (op === "ilike") result = comparable.toLowerCase().includes(val.replaceAll("%", "").toLowerCase());
  else if (op === "gte") result = comparable >= val;
  else if (op === "lte") result = comparable <= val;
  else if (op.startsWith("wfts")) {
    const corpus = [row.title, row.company, row.description_snippet].join(" ").toLowerCase();
    result = val.toLowerCase().split(/\s+or\s+/).some((part) => corpus.includes(part.replaceAll('"', "").trim()));
  }
  return negate ? !result : result;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:4318");
  const path = url.pathname;
  const id = userId(req);
  const reply = (body, status = 200, range) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    if (range) res.setHeader("content-range", range);
    res.end(req.method === "HEAD" || status === 204 ? undefined : JSON.stringify(body));
  };
  const status = (message, code) => reply({ message, code: "fixture" }, code);
  try {
    if (path === "/__ready") return reply({ ok: true });
    // Synthetic-only, loopback fixture data. Never part of the real application.
    if(path==="/__seed_gmail_reminders"&&req.method==="POST"){
      const received=new Date().toISOString();
      const examples=[
        {id:"gmail-campus-fixture",user_id:alpha,subject:"Fixture Campus Round 2 interview",detected_company:"Fixture Campus",detected_role:"Engineer",classified_stage:"interview",raw_snippet:"Interview tomorrow at 10 AM IST",sender:"placement@college.ac.in",application_id:null,external_message_id:"gfixture123",deadline_at:null,confidence_score:92,created_at:received,agent_trace_json:{source:"apps_script",received_at:received,thread_id:"fixtureth1"}},
        {id:"gmail-receipt-fixture",user_id:alpha,subject:"Fixture Employer application submitted",detected_company:"Fixture Employer",detected_role:"Graduate Engineer",classified_stage:"applied",raw_snippet:"Application submitted successfully",sender:"hr@example.invalid",application_id:null,external_message_id:"gfixture456",deadline_at:null,confidence_score:92,created_at:received,agent_trace_json:{source:"gmail_oauth",received_at:received,thread_id:"fixtureth2",requisition:"123456"}},
        {id:"gmail-other-fixture",user_id:beta,subject:"Other Account Assessment",detected_company:"Other Account Campus",detected_role:"Engineer",classified_stage:"assessment",raw_snippet:"Assessment tomorrow 3 PM IST",sender:"hr@example.invalid",application_id:null,external_message_id:"gfixture789",deadline_at:null,confidence_score:92,created_at:received,agent_trace_json:{source:"gmail_oauth",received_at:received,thread_id:"fixtureth3"}}
      ];
      // Reproduce a backwards historical backfill: old mail gets newer
      // insertion dates and would evict the recent receipts before sorting.
      const older = new Date(Date.now()-60*86400000).toISOString();
      for (let i=0;i<55;i++) examples.push({...examples[1], id:"older-backfill-"+i, subject:"Older backfill "+i,
        detected_company:"Backfill Employer "+i, external_message_id:"backfill"+i, created_at:new Date(Date.now()+1000+i).toISOString(),
        agent_trace_json:{source:"apps_script",received_at:older}});
      for(const example of examples)if(!tables.email_events.some(e=>e.id===example.id))tables.email_events.push(example);
      return reply({ok:true});
    }
    res.setHeader("access-control-allow-origin", app);
    res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "authorization,apikey,content-type");
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
    if (req.method === "OPTIONS") return reply(null, 204);
    if (path === "/auth/v1/authorize") {
      const next = new URL(url.searchParams.get("redirect_to") ?? "/auth/callback", app);
      if (next.origin !== app || next.pathname !== "/auth/callback") return status("Fixture only accepts its own app callback.", 400);
      next.searchParams.set("code", "test-github-code");
      res.writeHead(302, { location: next.toString() });
      return res.end();
    }
    if (path === "/auth/v1/token" && req.method === "POST") {
      const payload = await jsonBody(req);
      if (payload.auth_code !== "test-github-code" || !payload.code_verifier) return status("Expected the test code and PKCE verifier.", 400);
      return reply(session(alpha));
    }
    if (path === "/auth/v1/verify" && req.method === "POST") {
      const payload = await jsonBody(req);
      if (payload.token_hash !== "fixture-account-beta") return status("Unknown test link.", 400);
      return reply(session(beta));
    }
    if (path === "/auth/v1/user") return id ? reply(account(id)) : status("No fixture session.", 401);
    if (path === "/auth/v1/logout") return reply(null, 204);
    if (path === "/rest/v1/rpc/apply_application_transition") {
      const body = await jsonBody(req);
      if (!id || body.p_user_id !== id) return status("Wrong fixture owner.", 403);
      let row = tables.applications.find((r) => r.user_id === id && (body.p_application_id ? r.id === body.p_application_id : r.job_id === body.p_job_id));
      if (body.p_application_id && !row) return status("Application not found.", 404);
      if (!row) { row = { id: randomUUID(), user_id: id, job_id: body.p_job_id, notes: "", removed_at: null, created_at: timestamp }; tables.applications.push(row); }
      const previous = row.status ?? null;
      if (previous !== body.p_new_status || body.p_allow_same_status_event) {
        row.status = body.p_new_status;
        row.last_updated = new Date().toISOString();
        if (row.status === "applied") row.applied_at = row.last_updated;
        tables.application_status_events.push({
          id: randomUUID(), user_id: id, application_id: row.id, previous_status: previous, new_status: row.status,
          source: body.p_source, evidence: body.p_evidence, created_at: row.last_updated,
        });
      }
      return reply(row.id);
    }
    if (!id) return status("Run is not signed in to the fixture.", 401);
    const table = path.match(/^\/rest\/v1\/([^/]+)$/)?.[1];
    if (!table || !Object.hasOwn(tables, table)) return status("Missing fixture table: " + path, 404);
    const rows = tables[table];
    const filter = (row) => (!row.user_id || row.user_id === id) && [...url.searchParams.entries()].every(([field, query]) =>
      ["select", "order", "limit", "offset", "on_conflict"].includes(field) || matches(row, field, query));
    const withRelations = (row) => table === "applications" ? { ...row, jobs: tables.jobs.find((job) => job.id === row.job_id) ?? null } : row;
    if (req.method === "POST") {
      const body = await jsonBody(req);
      const incoming = Array.isArray(body) ? body : [body];
      if (incoming.some((row) => row.user_id && row.user_id !== id)) return status("Wrong fixture owner.", 403);
      const written = incoming.map((entry) => {
        const existing = table === "profiles" ? rows.find((row) => row.user_id === id) : null;
        if (existing) { Object.assign(existing, entry, { updated_at: new Date().toISOString() }); return existing; }
        const row = { id: randomUUID(), created_at: timestamp, user_id: id, ...entry }; rows.push(row); return row;
      });
      if (!String(req.headers.prefer ?? "").includes("return=representation")) return reply(null, 204);
      return reply(String(req.headers.accept).includes("vnd.pgrst.object") ? written[0] : written, 201);
    }
    if (req.method === "PATCH") {
      const body = await jsonBody(req);
      if (body.user_id && body.user_id !== id) return status("Wrong fixture owner.", 403);
      const updated = rows.filter(filter);
      for (const row of updated) Object.assign(row, body, { updated_at: new Date().toISOString() });
      if (!String(req.headers.prefer ?? "").includes("return=representation")) return reply(null, 204);
      return reply(String(req.headers.accept).includes("vnd.pgrst.object") ? updated[0] ?? null : updated);
    }
    if (req.method === "DELETE") {
      tables[table] = rows.filter((row) => !filter(row));
      return reply(null, 204);
    }
    const filtered = rows.filter(filter);
    // Model PostgREST's JSON-path ordering before LIMIT for this inbox.
    if (table === "email_events" && url.searchParams.has("order")) {
      const orders = url.searchParams.get("order").split(",").map(term=>term.split("."));
      const value = (row, field) => { const [root,key] = field.split("->>"); return key ? row[root]?.[key] ?? null : row[root] ?? null; };
      filtered.sort((a,b)=>{
        for (const [field,direction,nulls] of orders) {
          const x=value(a,field), y=value(b,field);
          if (x===y) continue;
          if (x==null||y==null) return (x==null?1:-1)*(nulls==="nullsfirst"?-1:1);
          return String(x).localeCompare(String(y))*(direction==="desc"?-1:1);
        }
        return 0;
      });
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? filtered.length);
    const paged = filtered.slice(offset, offset + limit).map(withRelations);
    const range = paged.length ? `${offset}-${offset + paged.length - 1}/${filtered.length}` : `*/${filtered.length}`;
    if (String(req.headers.accept).includes("vnd.pgrst.object")) return reply(paged[0] ?? null, 200, range);
    return reply(paged, 200, range);
  } catch (error) {
    return status(String(error), 500);
  }
});

server.listen(4318, "127.0.0.1");
