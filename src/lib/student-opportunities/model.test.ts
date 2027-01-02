import { test } from "node:test";
import assert from "node:assert/strict";
import { validOpportunity, visibleOpportunities, type StudentOpportunity } from "./model.ts";
import { readFileSync } from "node:fs";
const rows = JSON.parse(readFileSync(new URL("./catalog.json",import.meta.url),"utf8")) as StudentOpportunity[];
test("curated records have safe sources, explicit dates and complete fields",()=>{
 assert.ok(rows.every(validOpportunity));
 assert.equal(new Set(rows.map(r=>r.url)).size,rows.length);
});
const item:StudentOpportunity={title:"Demo",organizer:"Example",kind:"Hackathon",source:"Unstop",url:"https://unstop.com/hackathons/example",deadline:"2030-01-05T10:00:00Z",checkedAt:"2030-01-01T10:00:00Z",location:"Chennai",fee:"Free",eligibility:"Students",deadlineType:"Registration closes"};
const now=Date.parse("2030-01-02T10:00:00Z");
test("show only current, recently reviewed opportunities and deduplicate",()=>{
 assert.deepEqual(visibleOpportunities([item,item,{...item,url:"javascript:alert(1)"},{...item,deadline:"2030-01-01T10:00:00Z"},{...item,checkedAt:"2029-12-20T10:00:00Z"}],now),[item]);
 assert.equal(visibleOpportunities([item],Date.parse("2030-01-05T10:00:00Z")).length,0);
 assert.equal(visibleOpportunities([item],Date.parse("2029-12-31T10:00:00Z")).length,0);
});
test("filters honor fee, source, search and type",()=>{
 assert.equal(visibleOpportunities([item],now,{kind:"Hackathon",source:"Unstop",q:"chennai",free:true}).length,1);
 assert.equal(visibleOpportunities([{...item,fee:"Free first round; ₹100 finale"}],now,{free:true}).length,0);
 assert.equal(visibleOpportunities([item],now,{kind:"Job"}).length,0);
 assert.equal(validOpportunity({...item,url:"https://unstop.com.evil.example/a"}),false);
 assert.equal(validOpportunity({...item,deadline:"2030-01-04"}),false);
});

test("undated public job references are not verified dates and cannot be search result links",()=>{
 const link:StudentOpportunity={...item,kind:"Job",source:"LinkedIn",url:"https://in.linkedin.com/jobs/view/example-123",deadline:null,fee:"Not stated"};
 assert.equal(validOpportunity(link),true);
 assert.equal(visibleOpportunities([link],now).length,1);
 assert.equal(visibleOpportunities([link],now,{free:true}).length,0);
 assert.equal(visibleOpportunities([link],now+72*60*60*1000).length,0);
 assert.equal(validOpportunity({...link,kind:"Hackathon"}),false);
 assert.equal(validOpportunity({...link,url:"https://www.linkedin.com/jobs/search/?keywords=software"}),false);
 assert.equal(validOpportunity({...link,url:"https://linkedin.com.evil.example/jobs/view/123"}),false);
 assert.equal(validOpportunity({...link,source:"Naukri",url:"https://www.naukri.com/jobs-in-india"}),false);
 assert.equal(validOpportunity({...link,source:"Naukri",url:"https://www.naukri.com/job-listings-test-employer-123"}),true);
});
