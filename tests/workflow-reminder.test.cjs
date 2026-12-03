const test=require("node:test"),assert=require("node:assert/strict");
const T=require("../public/taskboard-core.js"),B=require("../public/backup-core.js");
const now=new Date("2026-12-02T18:30:00.000Z");
const task={id:"task_reminder",title:"Synthetic application",officialUrl:"https://ai.zju.edu.cn/example",publishedAt:"2026-11-25",deadlineDate:"2026-12-10",deadlineTimezone:"America/Los_Angeles",status:"todo",completedAt:null};
const step={id:"receipt",label:"Check receipt",source:"Synthetic source",requirement:"required",dependsOn:[],status:"todo",evidence:null,applicabilityEvidence:null,finalOutcome:true};
const pending=()=>T.setTaskWorkflow(task,{version:1,steps:[step],review:null,confirmation:null});
test("local reminder is due, can be checked, scheduled, turned off and persists in v2 backup",()=>{
 const row=pending();assert.equal(T.taskReminder(row,now).kind,"due");
 const checked=T.markTaskChecked(T.setTaskReminder(row,60),now.toISOString());assert.equal(T.taskReminder(checked,now).kind,"scheduled");
 assert.equal(T.taskReminder(checked,new Date("2026-12-02T19:30:00Z")).kind,"due");
 const off=T.setTaskReminder(checked,0);assert.equal(T.taskReminder(off,now).kind,"off");
 const follows={schools:[],departments:["zju-ai"],topics:[]};
 assert.deepEqual(B.parse(JSON.stringify(B.document([off],follows))).tasks,[off]);
});
test("overdue and recheck after edit use confirmed deadline; completed task has inactive reminder",()=>{
 const row=pending();assert.equal(T.taskReminder({...row,deadlineDate:"2026-12-01"},now).kind,"overdue");
 const checked=T.markTaskChecked(row,now.toISOString());
 assert.equal(T.taskReminder(T.setTaskWorkflow(checked,checked.workflow),now).kind,"due");
 const verified={...step,status:"verified",evidence:{kind:"official-confirmation",summary:"Synthetic receipt",checkedAt:now.toISOString()}};
 const done=T.confirmTaskWorkflow(T.reviewTaskWorkflow(T.setTaskWorkflow(task,{version:1,steps:[verified],review:null,confirmation:null}),"Reviewed",now.toISOString()),now.toISOString());
 assert.equal(T.taskReminder(done,now).kind,"inactive");
 assert.equal(T.validateTask({...row,workflowReminder:{intervalMinutes:5,checkedAt:null}}),false);
});
