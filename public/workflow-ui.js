/* Manual workflow supervisor. All data stays in the existing local task owner. */
(function(){
  "use strict";
  const Core=window.CampusTaskCore,W=window.CampusWorkflowCore;
  const states={todo:"待办",doing:"进行中",unknown:"待核实",blocked:"阻塞",verified:"已核实","not-applicable":"不适用"};
  const reqLabels={required:"必需",unknown:"适用条件待核实","not-applicable":"不适用"};
  const nextLabels={invalid:"数据待修复","review-requirements":"逐项复核官方要求",confirm:"确认最终结果",complete:"已确认完成"};
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
  function button(text,action,cls="task-secondary"){const b=el("button",cls,text);b.type="button";b.addEventListener("click",action);return b;}
  function field(label,control){const l=el("label","field",label);l.append(control);return l;}
  function input(id,value,max=180){const x=el("input");x.id=id;x.value=value||"";x.maxLength=max;return x;}
  function area(id,value,max=600){const x=el("textarea");x.id=id;x.value=value||"";x.maxLength=max;return x;}
  function select(id,values,current){const x=el("select");x.id=id;for(const [value,text] of values){const o=el("option","",text);o.value=String(value);o.selected=String(value)===String(current);x.append(o);}return x;}
  const board=()=>window.CampusTaskBoard;
  function nextText(task,result){
    if(!result.next.id)return nextLabels[result.next.kind]||"核对下一步";
    const s=task.workflow.steps.find(x=>x.id===result.next.id);
    const prefix=result.next.kind==="verify-applicability-or-evidence"?"核实：":result.next.kind==="resolve-blocker"?"解除阻塞：":"下一步：";
    return prefix+(s?.label||"核对流程");
  }
  function reminderText(task){
    const r=Core.taskReminder(task);
    const label={inactive:"",off:"本地复查提醒已停用",invalid:"提醒设置待核实",due:"本次复查待处理",overdue:"截止已过 · 仍需核对流程",scheduled:"下次复查"}[r.kind];
    const stamp=window.CampusDisplay?.instant;
    return (label||"")+(r.nextAt&&stamp&&r.kind==="scheduled"?" · "+stamp(r.nextAt):"")+(r.checkedAt&&stamp?"；最近复查 "+stamp(r.checkedAt):"");
  }
  function summary(task,compact=false){
    const box=el("div","workflow-summary");
    if(!Core.hasWorkflow(task)){const trigger=button("启用流程监管",()=>open(task.id),"task-secondary workflow-open");trigger.dataset.workflowTask=task.id;box.append(trigger);return box;}
    const result=W.evaluateWorkflow(task.workflow);
    box.append(el("strong","",nextText(task,result)),el("small","",result.verifiedCount+" / "+result.requiredCount+" 项必需步骤已核实（与截止时间进度无关）"));
    const reminder=reminderText(task);if(reminder)box.append(el("p","",reminder));
    const trigger=button(compact?"继续核查":"查看流程监管",()=>open(task.id),"task-secondary workflow-open");trigger.dataset.workflowTask=task.id;box.append(trigger);return box;
  }
  let activeId=null,snapshot=null,dialog,content,feedback,editing=null;
  function ensureDialog(){
    if(dialog)return;
    dialog=el("dialog","modal workflow-modal");dialog.id="workflowDialog";dialog.setAttribute("aria-labelledby","workflowTitle");
    content=el("div","modal-content");dialog.append(content);document.body.append(dialog);
    dialog.addEventListener("close",()=>{const id=activeId;activeId=null;snapshot=null;editing=null;[...document.querySelectorAll("[data-workflow-task]")].find(n=>n.dataset.workflowTask===id&&n.getClientRects().length)?.focus();});
  }
  function report(text){if(feedback)feedback.textContent=text;}
  function focusOverview(){
    if(!dialog?.open)return;
    content.querySelector("#workflowTitle")?.focus({preventScroll:true});
    dialog.scrollTop=0;
  }
  function mutate(operation){
    if(!snapshot)return false;
    const ok=operation(snapshot,JSON.stringify(snapshot));
    if(!ok){editing=null;renderDialog("任务已改变或当前证据不满足要求。请重新核对；未覆盖其他记录。");focusOverview();return false;}
    editing=null;renderDialog();focusOverview();return true;
  }
  function blankStep(id,label,source,extra={}){
    return {id,label,source,requirement:"unknown",dependsOn:[],status:"todo",evidence:null,applicabilityEvidence:null,finalOutcome:false,...extra};
  }
  function createWorkflow(task,template){
    const source="待核对官方说明："+task.officialUrl;
    const final=blankStep("receipt","核对正式成功回执",source,{requirement:"required",finalOutcome:true});
    const steps=template?[blankStep("pay","完成缴费",source),blankStep("submit","正式提交报名",source,{dependsOn:["pay"]}),{...final,dependsOn:["submit"]}]:[final];
    mutate((t,expected)=>board().setWorkflow(t.id,{version:1,steps,review:null,confirmation:null},expected));
  }
  function renderEditor(task,body,stepId){
    const existing=task.workflow.steps.find(s=>s.id===stepId);
    const s=existing||blankStep("step_"+crypto.randomUUID().replace(/-/g,""),"",task.officialUrl);
    const form=el("form","workflow-row");form.id="workflowEditor";
    form.append(el("strong","",existing?"编辑步骤":"新增步骤"));
    const label=input("workflowStepLabel",s.label);label.required=true;
    const source=area("workflowStepSource",s.source);source.required=true;
    const req=select("workflowRequirement",Object.entries(reqLabels),s.requirement);req.disabled=s.finalOutcome;
    const status=select("workflowStepStatus",Object.entries(states).filter(([v])=>v!=="not-applicable"),s.status);
    const evidence=area("workflowEvidence",s.evidence?.summary);
    const exclusion=area("workflowExclusion",s.applicabilityEvidence?.summary);
    form.append(field("步骤名称",label),field("官方依据 / 页面位置 / 原文摘录（勿填凭据）",source),field("适用性",req),field("核查状态",status),field(s.finalOutcome?"正式成功回执的本人核查证据":"本人观察到的证据（已核实必填）",evidence),field("不适用理由及依据（不适用时必填）",exclusion));
    const dep=el("fieldset");dep.append(el("legend","","前置步骤（可选）"));
    for(const other of task.workflow.steps.filter(x=>x.id!==s.id)){
      const l=el("label");const c=el("input");c.type="checkbox";c.name="workflowDependency";c.value=other.id;c.checked=s.dependsOn.includes(other.id);l.append(c,document.createTextNode(other.label));dep.append(l);
    }
    form.append(dep);
    const observation=el("input");observation.type="checkbox";observation.id="workflowObservationConfirmed";
    const observationLabel=el("label","task-confirm");observationLabel.append(observation,el("span","","本人已核对本次证据与上述要求相符（AI 建议不算证据）。"));form.append(observationLabel);
    for(const control of [label,source,req,status,evidence,exclusion,dep])control.addEventListener("input",()=>{observation.checked=false;});
    const error=el("p","form-feedback");error.setAttribute("role","alert");form.append(error);
    const actions=el("div","workflow-row-actions");const save=el("button","primary-button","保存并记录核查");save.type="submit";
    actions.append(save,button("取消编辑",()=>{editing=null;renderDialog();}));form.append(actions);
    form.addEventListener("submit",event=>{
      event.preventDefault();
      const checkedAt=new Date().toISOString(),requirement=s.finalOutcome?"required":req.value;
      if(!label.value.trim()||!source.value.trim()){error.textContent="请填写步骤和依据。";return;}
      if(requirement==="not-applicable"&&!exclusion.value.trim()){error.textContent="请核对并填写不适用的证据。";return;}
      if(status.value==="verified"&&!evidence.value.trim()){error.textContent="已核实必须有本人观察的证据。";return;}
      if((status.value==="verified"||requirement==="not-applicable")&&!observation.checked){error.textContent="请先确认本人已核对本次证据。";return;}
      const update={...s,label:label.value.trim(),source:source.value.trim(),requirement,status:status.value,
        dependsOn:[...dep.querySelectorAll("input:checked")].map(x=>x.value),
        evidence:evidence.value.trim()?{kind:s.finalOutcome?"official-confirmation":"user-observation",summary:evidence.value.trim(),checkedAt}:null,
        applicabilityEvidence:requirement==="not-applicable"?{kind:"user-observation",summary:exclusion.value.trim(),checkedAt}:null};
      const steps=existing?task.workflow.steps.map(x=>x.id===s.id?update:x):[...task.workflow.steps.slice(0,-1),update,task.workflow.steps.at(-1)];
      const workflow={version:1,steps,review:null,confirmation:null};
      if(!W.validateWorkflow(workflow)){error.textContent="步骤、证据或前置关系无效（不能有循环依赖）。请核对。";return;}
      mutate((t,expected)=>board().setWorkflow(t.id,workflow,expected));
    });
    body.append(form);label.focus();
  }
  function proposalPanel(task){
    const P=window.CampusWorkflowProposal;
    if(!P)return null;
    const section=el("details","workflow-row");section.append(el("summary","","AI 深度核查（可选）"));
    section.append(el("p","task-footnote","只复制核查指令；网站不会自动访问学校系统或调用模型。由你选择并脱敏提供公开材料，勿包含身份号码、账号、支付记录、凭据等。AI 提案不代表已核实。"));
    const prompt=area("workflowPrompt",P.prompt(task),20000);prompt.readOnly=true;
    const copied=el("p","form-feedback");copied.setAttribute("role","status");
    section.append(field("发送给你自己的 AI 的核查指令",prompt),button("复制 AI 核查指令",async()=>{
      try{await navigator.clipboard.writeText(prompt.value);copied.textContent="已复制指令。";}catch{prompt.focus();prompt.select();copied.textContent="无法自动复制，请手动复制已选文本。";}
    }),copied);
    const raw=area("workflowProposalJSON","",P.MAX_BYTES);
    section.append(field("粘贴 AI 返回的 JSON（脱敏）",raw));
    const preview=el("div","workflow-row"),error=el("p","form-feedback");error.setAttribute("role","alert");
    let candidate=null;
    const confirmLabel=el("label","task-confirm"),ack=el("input");ack.type="checkbox";ack.id="workflowProposalReviewed";ack.disabled=true;
    confirmLabel.append(ack,el("span","","我已逐项核对提案来源和适用性，明白导入的步骤仍须本人核实。"));
    const apply=button("导入未核实清单",()=>{
      if(!candidate||!ack.checked||Core.hasWorkflow(task))return;
      mutate((t,expected)=>board().setWorkflow(t.id,candidate.workflow,expected));
    },"primary-button");apply.disabled=true;
    const reset=()=>{candidate=null;ack.checked=false;ack.disabled=true;apply.disabled=true;preview.replaceChildren();error.textContent="";};
    raw.addEventListener("input",reset);
    ack.addEventListener("change",()=>{apply.disabled=!candidate||!ack.checked||Core.hasWorkflow(task);});
    section.append(button("校验并预览 AI 提案",()=>{
      reset();
      try{
        candidate=P.parse(raw.value);
        preview.append(el("strong","",candidate.workflow.steps.length+" 项待核实 · 0 项已核实"));
        for(const step of candidate.workflow.steps){
          preview.append(el("p","",step.label),el("small","",step.source));
        }
        if(Core.hasWorkflow(task))error.textContent="此任务已有证据。不会替换现有清单；请根据预览手动补充或编辑步骤。";
        else ack.disabled=false;
      }catch{error.textContent="提案无效、超出限制、依赖循环或来源不符合要求。原任务没有改变；可以继续手动核查。";}
    }),preview,error,confirmLabel,apply);
    return section;
  }
  function renderDialog(message=""){
    snapshot=board().getTask(activeId);
    content.replaceChildren();
    const heading=el("div","modal-heading"),text=el("div");
    const h=el("h2","","流程监管器");h.id="workflowTitle";h.tabIndex=-1;text.append(h,el("p","",snapshot?.title||"任务不可用"));
    const close=button("关闭",()=>dialog.close(),"secondary-button");heading.append(text,close);content.append(heading);
    feedback=el("p","form-feedback",message);feedback.setAttribute("role","status");content.append(feedback);
    if(dialog.open&&editing===null)h.focus({preventScroll:true});
    if(!snapshot){report("任务已移除或本地数据不可读。");return;}
    const task=snapshot;
    const a=el("a","task-calendar-link","打开学校官方原文");a.href=task.officialUrl;a.target="_blank";a.rel="noopener noreferrer";content.append(a);
    if(!Core.hasWorkflow(task)){
      content.append(el("p","task-footnote","示例只用于建立清单，不代表学校要求。请以原文为准逐项核对；不会自动提交或缴费。"));
      const options=el("div","workflow-row-actions");
      options.append(button("从空清单开始",()=>createWorkflow(task,false)),button("缴费 → 报名 → 回执示例",()=>createWorkflow(task,true)));
      content.append(options);const proposal=proposalPanel(task);if(proposal)content.append(proposal);return;
    }
    const result=W.evaluateWorkflow(task.workflow),next=el("div","workflow-next");
    next.append(el("strong","",nextText(task,result)),el("p","",result.verifiedCount+" / "+result.requiredCount+" 项必需步骤已核实"));
    content.append(next);
    if(editing!==null){renderEditor(task,content,editing);return;}
    for(const step of task.workflow.steps){
      const row=el("section","workflow-row");row.dataset.stepId=step.id;
      const state=result.steps.find(x=>x.id===step.id)?.state;
      row.append(el("strong","",step.label),el("small","",(reqLabels[step.requirement]||"待核实")+" · "+(states[state]||"待核实")+(step.finalOutcome?" · 最终结果":"")),el("small","",step.source));
      const sourceUrl=window.CampusSources?.officialURL(step.source.split("\n")[0].trim());
      if(sourceUrl){const sourceLink=el("a","task-calendar-link","查看该步骤的官方来源 ↗");sourceLink.href=sourceUrl;sourceLink.target="_blank";sourceLink.rel="noopener noreferrer";row.append(sourceLink);}
      if(step.evidence)row.append(el("small","","证据："+step.evidence.summary+" · "+CampusDisplay.instant(step.evidence.checkedAt)));
      if(step.applicabilityEvidence)row.append(el("small","","不适用依据："+step.applicabilityEvidence.summary+" · "+CampusDisplay.instant(step.applicabilityEvidence.checkedAt)));
      const actions=el("div","workflow-row-actions");
      actions.append(button("编辑："+step.label,()=>{editing=step.id;renderDialog();}));
      if(!step.finalOutcome)actions.append(button("移除："+step.label,()=>{
        if(!confirm("移除此步骤及对它的前置依赖？移除后必须重新核对全部要求。"))return;
        const steps=task.workflow.steps.filter(x=>x.id!==step.id).map(x=>({...x,dependsOn:x.dependsOn.filter(id=>id!==step.id)}));
        mutate((t,expected)=>board().setWorkflow(t.id,{version:1,steps,review:null,confirmation:null},expected));
      }));
      row.append(actions);content.append(row);
    }
    content.append(button("添加步骤",()=>{editing="new";renderDialog();}));
    const proposal=proposalPanel(task);if(proposal)content.append(proposal);
    const reminders=el("section","workflow-row");reminders.append(el("strong","","本地复查提醒"),el("p","task-footnote","只在打开或返回页面时检查，不是后台推送。"+reminderText(task)));
    const cadence=select("workflowCadence",[[0,"停用"],[60,"每小时"],[360,"每6小时"],[1440,"每天"],[4320,"每3天"]],task.workflowReminder?.intervalMinutes??1440);
    cadence.addEventListener("change",()=>mutate((t,expected)=>board().setReminder(t.id,Number(cadence.value),expected)));
    reminders.append(field("复查间隔",cadence));
    if(task.status!=="done")reminders.append(button("记录本次复查",()=>mutate((t,expected)=>board().markChecked(t.id,expected))));
    content.append(reminders);
    if(result.complete){content.append(button("重新打开流程",()=>mutate((t,expected)=>board().reopenWorkflow(t.id,expected))));return;}
    const review=el("section","workflow-row");review.append(el("strong","","最终复核"),el("p","task-footnote","逐项核对官方要求、材料、提交和正式成功证据。AI 不能替代本人确认。"));
    const note=area("workflowReviewSummary",task.workflow.review?.summary);
    review.append(field("本人复核说明",note));
    const check=button("保存最终复核",()=>{if(!note.value.trim()){report("请填写本人复核说明。");return;}mutate((t,expected)=>board().reviewWorkflow(t.id,note.value.trim(),expected));});
    check.disabled=!result.steps.every(s=>["verified","not-applicable"].includes(s.state));
    const confirmButton=button("确认整个申请已完成",()=>mutate((t,expected)=>board().confirmWorkflow(t.id,expected)),"primary-button");
    confirmButton.disabled=!result.canConfirm;
    const buttons=el("div","workflow-row-actions");buttons.append(check,confirmButton);review.append(buttons);content.append(review);
  }
  function open(id){ensureDialog();activeId=id;editing=null;renderDialog();if(!dialog.open)dialog.showModal();focusOverview();}
  window.CampusWorkflowUI={summary,open};
})();
