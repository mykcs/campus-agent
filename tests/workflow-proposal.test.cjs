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
