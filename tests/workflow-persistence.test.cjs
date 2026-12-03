const test=require("node:test"),assert=require("node:assert/strict");
const T=require("../public/taskboard-core.js"),B=require("../public/backup-core.js");
const now="2026-12-02T18:30:00Z",later="2026-12-02T18:40:00Z";
const base={id:"task_example",title:"Synthetic application",officialUrl:"https://ai.zju.edu.cn/example",publishedAt:"2026-11-25",deadlineDate:"2026-12-10",status:"todo",completedAt:null};
const follows={schools:[],departments:["zju-ai"],topics:[]};
const obs=(kind="user-observation")=>({kind,summary:"Synthetic evidence",checkedAt:now});
const step=(id,more={})=>({id,label:id,requirement:"required",source:"Synthetic public source",dependsOn:[],status:"todo",evidence:null,applicabilityEvidence:null,finalOutcome:false,...more});
function workflow(complete=false){return {version:1,steps:[
  step("pay",{status:"verified",evidence:obs()}),
  step("submit",{dependsOn:["pay"],...(complete?{status:"verified",evidence:obs()}: {})}),
  step("receipt",{dependsOn:["submit"],finalOutcome:true,...(complete?{status:"verified",evidence:obs("official-confirmation")}: {})})
],review:null,confirmation:null};}
const pending=()=>T.setTaskWorkflow(base,workflow());
const ready=()=>T.reviewTaskWorkflow(T.setTaskWorkflow(base,workflow(true)),"Reviewed official requirements",now);
const complete=()=>T.confirmTaskWorkflow(ready(),later);
function store(initial={}){const m=new Map(Object.entries(initial));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test("legacy task and backup v1 roundtrip; workflow uses v2 without changing legacy records",()=>{
  assert.equal(B.document([base],follows).version,1);
  assert.deepEqual(B.parse(JSON.stringify(B.document([base],follows))).tasks,[base]);
  const row=pending(),doc=B.document([base,{...row,id:"task_workflow"}],follows);
  assert.equal(doc.version,2);assert.deepEqual(B.parse(JSON.stringify(doc)).tasks,doc.tasks);
  assert.throws(()=>B.parse(JSON.stringify({...doc,version:1})));
});
test("payment alone cannot be marked done via legacy status, confirm, restore or snapshot",()=>{
  const row=pending(),forged={...row,status:"done",completedAt:later};
  assert.throws(()=>T.transitionTaskStatus(row,"done"));assert.throws(()=>T.confirmTaskWorkflow(row,later));
  assert.equal(T.validateTask(forged),false);assert.throws(()=>T.parseTaskSnapshot(JSON.stringify([forged])));
  const doc=B.document([row],follows);assert.throws(()=>B.parse(JSON.stringify({...doc,tasks:[forged]})));
});
test("explicit review and confirmation bind completedAt; reopening/edit clears review",()=>{
  const row=complete();assert.equal(row.status,"done");assert.equal(row.completedAt,later);assert.equal(T.validateTask(row),true);
  assert.equal(T.validateTask({...row,completedAt:now}),false);
  const reopened=T.transitionTaskStatus(row,"doing");assert.equal(reopened.completedAt,null);assert.equal(reopened.workflow.review,null);assert.equal(reopened.workflow.confirmation,null);
  const edited=T.setTaskWorkflow(row,workflow());assert.equal(edited.status,"doing");assert.equal(edited.workflow.confirmation,null);
});
test("completed workflow survives v2 roundtrip and legacy ICS remains valid",()=>{
  const row=complete();assert.deepEqual(B.parse(JSON.stringify(B.document([row],follows))).tasks,[row]);
  assert.match(T.icsDocument([row]),/BEGIN:VEVENT/);
  assert.equal(T.validateTask(T.transitionTaskStatus(base,"done",now)),true);
});
test("invalid nested input, future version, oversized or corrupt snapshot rejected",()=>{
  const row=pending(),doc=B.document([row],follows);
  for(const candidate of [{...doc,version:3},{...doc,tasks:[{...row,workflow:{...row.workflow,secret:"forbidden"}}]},{...doc,tasks:[{...row,workflow:null}]}])assert.throws(()=>B.parse(JSON.stringify(candidate)));
  assert.throws(()=>T.parseTaskSnapshot("{"));assert.throws(()=>T.parseTaskSnapshot(JSON.stringify([row,row])));assert.throws(()=>T.parseTaskSnapshot("x".repeat(T.MAX_TASK_BYTES+1)));
});
test("nested key order is not a conflict; genuine workflow edits preserve current on merge",()=>{
  const row=pending(),reordered=JSON.parse(JSON.stringify(row));reordered.workflow=Object.fromEntries(Object.entries(reordered.workflow).reverse());
  let p=B.preview({tasks:[row],follows},B.document([reordered],follows));assert.equal(p.identical,1);
  p=B.preview({tasks:[row],follows},B.document([ready()],follows));assert.equal(p.conflicts,1);assert.deepEqual(p.tasks,[row]);
});
test("v2 restore requires consent and rolls back on second storage write",()=>{
  const initial={[B.TASK_KEY]:JSON.stringify([base]),[B.FOLLOWS_KEY]:JSON.stringify(follows),model:"NOT_EXPORTED"};
  const s=store(initial),observed=B.read(s),doc=B.document([pending()],follows),plan=B.preview(observed,doc,"replace");
  assert.throws(()=>B.apply(s,observed,plan));assert.ok(!JSON.stringify(doc).includes("NOT_EXPORTED"));
  let once=true;const original=s.setItem;s.setItem=(k,v)=>{if(k===B.FOLLOWS_KEY&&once){once=false;throw Error("quota");}original(k,v)};
  assert.throws(()=>B.apply(s,observed,plan,{confirmed:true}),/rolled-back/);assert.equal(s.getItem(B.TASK_KEY),initial[B.TASK_KEY]);
  B.apply(s,observed,plan,{confirmed:true});assert.deepEqual(B.read(s).tasks,[pending()]);
});

test("legacy replacement cannot erase workflow evidence or certify payment-only task",()=>{
 const row=pending(),s=store({[B.TASK_KEY]:JSON.stringify([row]),[B.FOLLOWS_KEY]:JSON.stringify(follows)}),observed=B.read(s);
 const incoming=B.document([T.transitionTaskStatus(base,"done",later)],follows);
 assert.deepEqual(B.preview(observed,incoming,"merge").tasks,[row]);
 assert.throws(()=>B.preview(observed,incoming,"replace"),/workflow-downgrade/);
 assert.throws(()=>B.apply(s,observed,{...incoming,mode:"replace"},{confirmed:true}),/workflow-downgrade/);
 assert.deepEqual(B.read(s).tasks,[row]);
});
test("conflicting older completed workflow restores evidence but requires reconfirmation",()=>{
 const row=pending(),s=store({[B.TASK_KEY]:JSON.stringify([row]),[B.FOLLOWS_KEY]:JSON.stringify(follows)}),observed=B.read(s),incoming=B.document([complete()],follows);
 const plan=B.preview(observed,incoming,"replace");assert.equal(plan.reopened,1);assert.equal(plan.tasks[0].status,"doing");assert.equal(plan.tasks[0].workflow.confirmation,null);assert.equal(plan.tasks[0].workflow.steps.length,3);
 assert.throws(()=>B.apply(s,observed,{...incoming,mode:"replace"},{confirmed:true}),/workflow-reconfirmation-required/);
 B.apply(s,observed,plan,{confirmed:true});assert.equal(B.read(s).tasks[0].status,"doing");
});
test("corrupt state recovery requires original export and explicit replace; rollback preserves original raw bytes",()=>{
 const original="{broken",s=store({[B.TASK_KEY]:original,[B.FOLLOWS_KEY]:JSON.stringify(follows),model:"NOT_EXPORTED"}),observed=B.inspect(s);
 assert.equal(observed.invalid,true);const diagnostic=B.recoveryDocument(observed);assert.equal(diagnostic.taskRaw,original);assert.ok(!JSON.stringify(diagnostic).includes("NOT_EXPORTED"));
 const incoming=B.document([complete()],follows);assert.throws(()=>B.preview(observed,incoming,"merge"),/replace-only/);
 const plan=B.preview(observed,incoming,"replace");assert.equal(plan.recovery,true);assert.equal(plan.reopened,1);assert.equal(plan.tasks[0].status,"doing");
 assert.throws(()=>B.apply(s,observed,plan,{confirmed:true}),/recovery-export-required/);
 const forged={...plan,tasks:[complete()]};assert.throws(()=>B.apply(s,observed,forged,{confirmed:true,recoveryExported:true}),/reconfirmation/);
 let once=true;const write=s.setItem;s.setItem=(key,value)=>{if(key===B.FOLLOWS_KEY&&once){once=false;throw Error("quota");}write(key,value)};
 assert.throws(()=>B.apply(s,observed,plan,{confirmed:true,recoveryExported:true}),/rolled-back/);assert.equal(s.getItem(B.TASK_KEY),original);
 B.apply(s,observed,plan,{confirmed:true,recoveryExported:true});assert.equal(B.read(s).tasks[0].status,"doing");
});
