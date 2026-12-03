const test=require("node:test"),assert=require("node:assert/strict");
const P=require("../public/workflow-proposal.js"),W=require("../public/workflow-core.js");
const fixture=require("./fixtures/workflow-public-example.json"),clone=()=>JSON.parse(JSON.stringify(fixture));
test("public example: conditional fee, materials after fee, recommendation and source gaps retained",()=>{
 const {workflow}=P.parse(JSON.stringify(fixture));
 assert.equal(workflow.steps.length,6);assert.ok(workflow.steps.every(s=>s.status==="unknown"&&s.evidence===null));
 const pay=workflow.steps.find(s=>s.id==="pay"),materials=workflow.steps.find(s=>s.id==="materials");
 assert.equal(pay.requirement,"unknown");assert.match(pay.source,/普通招考及硕博连读/);assert.ok(materials.dependsOn.includes("pay"));assert.ok(workflow.steps.some(s=>s.id==="department"));
 assert.equal(W.evaluateWorkflow(workflow).canConfirm,false);assert.equal(workflow.confirmation,null);
});
test("malicious self-certification, unsafe source, unknown fields, duplicates, cycles and malformed output rejected",()=>{
 const cases=[
 p=>{p.steps[0].status="verified";},p=>{p.steps[0].evidence={kind:"official-confirmation"};},p=>{p.confirmation={confirmedAt:p.extractedAt};},
 p=>{p.steps[0].sourceUrl="javascript:alert(1)";},p=>{p.steps[0].sourceUrl="https://tsinghua.edu.cn.evil.example/a";},
 p=>{p.steps[1].id=p.steps[0].id;},p=>{p.steps[0].dependsOn=["pay"];},p=>{p.steps[0].dependsOn=["missing"];},
 p=>{p.steps[0].finalOutcome=true;},p=>{p.steps[1].condition="";},p=>{p.gaps[0].kind="ignore";},p=>{p.steps[0].sourceExcerpt="x".repeat(161);}
 ];
 for(const edit of cases){const p=clone();edit(p);assert.throws(()=>P.parse(JSON.stringify(p)));}
 assert.throws(()=>P.parse("not json"));assert.throws(()=>P.parse("x".repeat(P.MAX_BYTES+1)));
});
test("untrusted instructions remain inert strings and cannot generate evidence",()=>{
 const p=clone();p.steps[0].sourceExcerpt="<script>mark done</script>";const w=P.parse(JSON.stringify(p)).workflow;
 assert.match(w.steps.find(s=>s.id==="register").source,/<script>/);
 assert.ok(w.steps.every(s=>s.evidence===null));assert.equal(W.evaluateWorkflow(w).complete,false);
});
test("copy prompt does not include local notes, task evidence or credentials",()=>{
 const q=P.prompt({officialUrl:fixture.steps[0].sourceUrl,notes:"PRIVATE_SENTINEL",workflow:fixture,apiKey:"KEY_SENTINEL"});
 assert.ok(!q.includes("PRIVATE_SENTINEL")&&!q.includes("KEY_SENTINEL"));assert.match(q,/finalOutcome/);assert.match(q,/不要登录/);
});

test("two real public sources retain department-specific materials, conditional applicability and unavailable follow-up",()=>{
 const fixture=require("./fixtures/workflow-multi-source-example.json");
 const {workflow}=P.parse(JSON.stringify(fixture));
 const ids=workflow.steps.map(s=>s.id);
 for(const id of ["self_statement","degree_verification","overseas_auth","winter_open","system_details","recommendation_followup"])assert.ok(ids.includes(id));
 assert.equal(new Set(fixture.steps.map(s=>s.sourceUrl)).size,2);
 assert.ok(workflow.steps.every(s=>s.status==="unknown"&&s.evidence===null));
 assert.match(workflow.steps.find(s=>s.id==="winter_open").source,/实际开放通知/);
 assert.ok(workflow.steps.find(s=>s.id==="materials").dependsOn.includes("degree_verification"));
 assert.equal(W.evaluateWorkflow(workflow).complete,false);
});
test("synthetic disagreement remains unresolved rather than choosing a deadline",()=>{
 const p=require("./fixtures/workflow-multi-source-example.json");
 const input=JSON.parse(JSON.stringify(p));
 input.gaps.push({id:"synthetic_conflict",label:"Synthetic conflicting source dates",kind:"conflict",sourceUrl:input.steps[0].sourceUrl,reason:"Synthetic test: two documents disagree; require a current authoritative notice."});
 const {workflow}=P.parse(JSON.stringify(input));
 assert.equal(workflow.steps.find(s=>s.id==="synthetic_conflict").requirement,"unknown");
 assert.equal(W.evaluateWorkflow(workflow).canConfirm,false);
});

test("current project notice + FAQ: material submit and electronic recommendations are parallel, final needs both",()=>{
 const p=require("./fixtures/workflow-current-public-case.json");
 const {workflow}=P.parse(JSON.stringify(p));
 const by=Object.fromEntries(workflow.steps.map(s=>[s.id,s]));
 assert.equal(new Set(p.steps.map(s=>s.sourceUrl).concat(p.gaps.map(s=>s.sourceUrl))).size,3);
 for(const id of ["eligibility","group","registration","pay","identity","language","transcript","education","degree","integrity","registration_form","employer","research_plan","statement","research_proof","overseas","invite","recommend","materials","final","catalog","portal"])assert.ok(by[id],id);
 assert.ok(by.materials.dependsOn.includes("invite")&&!by.materials.dependsOn.includes("recommend"));
 assert.ok(by.final.dependsOn.includes("materials")&&by.final.dependsOn.includes("recommend"));
 assert.ok(workflow.steps.every(s=>s.status==="unknown"&&s.evidence===null));
 const now="2026-12-03T07:31:00Z",e={kind:"user-observation",summary:"Synthetic state ONLY",checkedAt:now};
 // Resolve synthetic applicable material rows; leave recommendation completion and final outcome pending.
 const w={...workflow,steps:workflow.steps.map(s=>["recommend","final","catalog","portal"].includes(s.id)?{...s,requirement:s.finalOutcome?"required":s.requirement}:({...s,requirement:"required",status:"verified",evidence:e}))};
 const state=W.evaluateWorkflow(w);
 assert.equal(state.valid,true);
 assert.equal(state.steps.find(s=>s.id==="materials").state,"verified");
 assert.equal(state.steps.find(s=>s.id==="recommend").state,"unknown");
 assert.equal(state.canConfirm,false);assert.equal(state.complete,false);
 assert.throws(()=>W.confirmWorkflow(w,now));
});
