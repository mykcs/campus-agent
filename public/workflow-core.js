/* Pure workflow supervision contract. No storage, network, DOM, or AI dependency. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.CampusWorkflowCore=api;
})(typeof globalThis!=="undefined"?globalThis:null,function workflowFactory(){
  "use strict";
  const MAX_STEPS=80;
  const states=new Set(["todo","doing","unknown","blocked","verified"]);
  const applicability=new Set(["required","unknown","not-applicable"]);
  const idPattern=/^[a-zA-Z0-9_-]{1,80}$/;
  const isObject=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const keys=(x,allowed)=>isObject(x)&&Object.keys(x).every(k=>allowed.includes(k));
  const nonempty=(x,max)=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
  const timestamp=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&(new Date(x).toISOString()===x||new Date(x).toISOString().replace(".000Z","Z")===x);
  function evidenceValid(e){
    return keys(e,["kind","summary","checkedAt"])&&["user-observation","official-confirmation"].includes(e.kind)&&nonempty(e.summary,600)&&timestamp(e.checkedAt);
  }
  function stepValid(s){
    if(!keys(s,["id","label","requirement","source","dependsOn","status","evidence","applicabilityEvidence","finalOutcome"]))return false;
    if(typeof s.id!=="string"||!idPattern.test(s.id)||!nonempty(s.label,180)||!applicability.has(s.requirement)||!states.has(s.status)||typeof s.finalOutcome!=="boolean")return false;
    if(!nonempty(s.source,600)||!Array.isArray(s.dependsOn)||s.dependsOn.length>MAX_STEPS||s.dependsOn.some(v=>typeof v!=="string"||!idPattern.test(v))||new Set(s.dependsOn).size!==s.dependsOn.length)return false;
    if(s.evidence!==null&&!evidenceValid(s.evidence))return false;
    if(s.applicabilityEvidence!==null&&!evidenceValid(s.applicabilityEvidence))return false;
    if(s.status==="verified"&&!s.evidence)return false;
    if(s.requirement==="not-applicable"&&!s.applicabilityEvidence)return false;
    if(s.finalOutcome&&(s.requirement!=="required"||(s.status==="verified"&&s.evidence.kind!=="official-confirmation")))return false;
    return true;
  }
  function validateWorkflow(w){
    if(!keys(w,["version","steps","review","confirmation"])||w.version!==1||!Array.isArray(w.steps)||w.steps.length<1||w.steps.length>MAX_STEPS||!w.steps.every(stepValid))return false;
    if(w.review!==null&&(!keys(w.review,["checkedAt","summary"])||!timestamp(w.review.checkedAt)||!nonempty(w.review.summary,600)))return false;
    if(w.confirmation!==null&&(!keys(w.confirmation,["confirmedAt"])||!timestamp(w.confirmation.confirmedAt)))return false;
    const byId=new Map(w.steps.map(s=>[s.id,s]));
    if(byId.size!==w.steps.length||w.steps.filter(s=>s.finalOutcome).length!==1)return false;
    const seen=new Set(),active=new Set();
    function visit(id){
      if(active.has(id)||!byId.has(id))return false;
      if(seen.has(id))return true;
      active.add(id);
      for(const p of byId.get(id).dependsOn)if(!visit(p))return false;
      active.delete(id);seen.add(id);return true;
    }
    return w.steps.every(s=>visit(s.id));
  }
  function evaluateWorkflow(w){
    if(!validateWorkflow(w))return {valid:false,complete:false,canConfirm:false,steps:[],next:{kind:"invalid",id:null},requiredCount:0,verifiedCount:0};
    const byId=new Map(w.steps.map(s=>[s.id,s])),memo=new Map();
    function state(s){
      if(memo.has(s.id))return memo.get(s.id);
      let v;
      if(s.requirement==="not-applicable")v="not-applicable";
      else if(s.requirement==="unknown")v="unknown";
      else if(s.dependsOn.some(id=>!["verified","not-applicable"].includes(state(byId.get(id)))))v="blocked";
      else v=s.status;
      memo.set(s.id,v);return v;
    }
    const steps=w.steps.map(s=>({id:s.id,state:state(s),finalOutcome:s.finalOutcome,requirement:s.requirement}));
    const required=steps.filter(s=>s.requirement==="required");
    const verified=required.filter(s=>s.state==="verified");
    const allApplicable=steps.every(s=>["verified","not-applicable"].includes(s.state));
    const times=w.steps.flatMap(s=>[s.evidence?.checkedAt,s.applicabilityEvidence?.checkedAt]).filter(Boolean).map(Date.parse);
    const reviewCurrent=!!w.review&&times.every(t=>Date.parse(w.review.checkedAt)>=t);
    const canConfirm=allApplicable&&reviewCurrent;
    const complete=canConfirm&&!!w.confirmation&&Date.parse(w.confirmation.confirmedAt)>=Date.parse(w.review.checkedAt);
    const candidate=steps.find(s=>s.requirement==="unknown")||steps.find(s=>!["verified","not-applicable","blocked"].includes(s.state))||steps.find(s=>s.state==="blocked");
    const next=complete?{kind:"complete",id:null}:candidate?{kind:candidate.state==="unknown"?"verify-applicability-or-evidence":candidate.state==="blocked"?"resolve-blocker":"act",id:candidate.id}:!reviewCurrent?{kind:"review-requirements",id:null}:{kind:"confirm",id:null};
    return {valid:true,complete,canConfirm,steps,next,requiredCount:required.length,verifiedCount:verified.length};
  }
  function confirmWorkflow(w,confirmedAt){
    if(!timestamp(confirmedAt)||!evaluateWorkflow(w).canConfirm||Date.parse(confirmedAt)<Date.parse(w.review.checkedAt))throw Error("workflow-not-ready");
    return {...w,confirmation:{confirmedAt}};
  }
  function replaceStep(w,id,patch){
    if(!validateWorkflow(w)||!isObject(patch)||!w.steps.some(s=>s.id===id)||Object.hasOwn(patch,"id"))throw Error("invalid-workflow-update");
    const updated={...w,steps:w.steps.map(s=>s.id===id?{...s,...patch}:s),review:null,confirmation:null};
    if(!validateWorkflow(updated))throw Error("invalid-workflow-update");
    return updated;
  }
  return {validateWorkflow,evaluateWorkflow,confirmWorkflow,replaceStep};
});
