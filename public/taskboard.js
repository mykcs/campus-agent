"use strict";
/* Campus Agent personal deadline workspace.
 * The public notice index is not a task list; dates must be confirmed by the user.
 * No school account, hosted database, calendar OAuth or AI call is required.
 */
(function(){
  const Core=window.CampusTaskCore;
  if(!Core)throw Error("CampusTaskCore must load before taskboard.js");
  const STORAGE_KEY=Core.TASK_KEY;
  const $=id=>document.getElementById(id);
  let notices=[];
  let taskSnapshotRaw=null,storageError=false;
  let tasks=readTasks();
  let activeEvidence=null;

  function element(tag,cls,text){
    const x=document.createElement(tag);
    if(cls)x.className=cls;
    if(text!==undefined&&text!==null)x.textContent=String(text);
    return x;
  }
  function readTasks(){
    try{
      taskSnapshotRaw=localStorage.getItem(STORAGE_KEY);
      const rows=Core.parseTaskSnapshot(taskSnapshotRaw);
      storageError=false;return rows;
    }catch{storageError=true;return [];}
  }
  function saveTasks(next){
    try{
      if(storageError)throw Error("invalid-local-task-state");
      if(localStorage.getItem(STORAGE_KEY)!==taskSnapshotRaw){
        tasks=readTasks();render();alert("任务已在其他页面修改，请重新核对后操作。");return false;
      }
      Core.validateTaskSnapshot(next);
      const raw=JSON.stringify(next);
      localStorage.setItem(STORAGE_KEY,raw);
      taskSnapshotRaw=raw;tasks=next;
      render();
      return true;
    }catch{
      alert(storageError?"本地任务数据无法校验，原数据未修改。请先恢复或检查备份。":"任务未保存。请检查本地存储容量或任务核查状态。");
      return false;
    }
  }
  function officialLink(label,url,cls){
    const href=window.CampusSources?.officialURL(url);
    if(!href)return element("span",cls,label);
    const a=element("a",cls,label);
    a.href=href;a.target="_blank";a.rel="noopener noreferrer";
    return a;
  }
  function countSummary(){
    const now=new Date();
    const current=tasks.filter(t=>t.status!=="done");
    const dueNow=current.filter(t=>Core.statusKind(t,undefined,now)==="today").length;
    const overdue=current.filter(t=>Core.statusKind(t,undefined,now)==="overdue").length;
    const soon=current.filter(t=>{
      const d=Core.taskDays(t,now);
      return d!==null&&d>=0&&d<=7;
    }).length;
    const completed=tasks.filter(t=>t.status==="done").length;
    const area=$("todaySummary");area.replaceChildren();
    for(const [count,label,kind] of [
      [dueNow,"今天截止","urgent"],[overdue,"已逾期","overdue"],[soon,"7天内待办","soon"],[completed,"已完成","complete"]
    ]){
      const card=element("div","summary-stat "+kind);
      card.append(element("strong","",count),element("span","",label));
      area.append(card);
    }
  }
  function statusSelect(task){
    const select=element("select","task-status");
    select.setAttribute("aria-label","更改"+task.title+"的完成状态");
    for(const [value,label] of [["todo","未开始"],["doing","进行中"],["done","已完成"]]){
      const option=element("option","",label);
      option.value=value;
      if(task.status===value)option.selected=true;
      if(value==="done"&&Core.hasWorkflow(task))option.disabled=true;
      select.append(option);
    }
    select.addEventListener("change",()=>{
      try{
        if(!saveTasks(tasks.map(x=>x.id===task.id?Core.transitionTaskStatus(x,select.value):x)))select.value=task.status;
      }catch{select.value=task.status;alert("此任务需通过流程核查和最终确认才能完成。");}
    });
    return select;
  }
  function taskTitle(task){
    const div=element("div","task-title-col");
    div.append(officialLink(task.title,task.officialUrl,"task-title-link"));
    if(task.evidenceRole||task.evidenceScope)div.append(element("span","task-notes","依据："+(Core.ROLE_LABELS[task.evidenceRole]||"待核对日期")+(task.evidenceScope?" · "+task.evidenceScope:"")));
    if(task.notes)div.append(element("span","task-notes",task.notes));
    return div;
  }
  function taskStatusText(task){
    const kind=Core.statusKind(task);
    return element("span","deadline-label "+kind,Core.dueLabel(task));
  }
  function renderToday(){
    const now=new Date(),today=Core.sgtToday(now);
    const upcoming=tasks.filter(t=>{
      const days=Core.taskDays(t,now);
      return (t.status!=="done"&&(days!==null&&days<=7||t.status==="doing"))||
        (t.status==="done"&&t.completedAt&&Core.sgtToday(new Date(t.completedAt))===today);
    });
    upcoming.sort((a,b)=>(a.status==="done"?1:0)-(b.status==="done"?1:0)||
      Core.taskDays(a,now)-Core.taskDays(b,now));
    $("todayCount").textContent=upcoming.length+" 项";
    const area=$("todayTaskBoard");area.replaceChildren();
    if(!upcoming.length){
      const empty=element("div","task-empty");
      empty.append(element("strong","","今天没有紧急待办"));
      empty.append(element("p","","未来7天的未完成任务会出现在这里。尚未核对的日期仍放在下方候选区。"));
      area.append(empty);return;
    }
    for(const task of upcoming){
      const row=element("div","today-task");
      const flag=element("span","today-indicator "+Core.statusKind(task));
      flag.textContent=task.status==="done"?"✓":"•";
      const body=element("div","today-body");
      body.append(taskTitle(task),taskStatusText(task));
      if(Core.hasWorkflow(task)&&window.CampusWorkflowUI)body.append(window.CampusWorkflowUI.summary(task,true));
      row.append(flag,body,statusSelect(task));
      area.append(row);
    }
  }
  function renderProgress(){
    const area=$("progressList");area.replaceChildren();
    $("progressCount").textContent=tasks.length+" 项";
    if(!tasks.length){
      const empty=element("div","task-empty");
      empty.append(element("strong","","还没有跟踪的申请任务"));
      empty.append(element("p","","选择一条官方通知，核对日期后加入进度。你可以把学校的申请窗口变成时间条来管理。"));
      area.append(empty);return;
    }
    const sorted=[...tasks].sort((a,b)=>(a.status==="done"?1:0)-(b.status==="done"?1:0)||
      a.deadlineDate.localeCompare(b.deadlineDate));
    const now=new Date();
    for(const task of sorted){
      const card=element("article","progress-card"+(task.status==="done"?" task-is-done":""));
      const head=element("div","progress-card-head");
      const title=taskTitle(task);
      const meta=element("div","progress-meta");
      meta.append(taskStatusText(task));
      head.append(title,meta);
      const track=element("div","progress-track");
      const fill=element("div","progress-fill "+Core.statusKind(task));
      const start=Core.dateOrdinal(task.publishedAt)>Core.dateOrdinal(task.deadlineDate)?task.deadlineDate:task.publishedAt;
      const pct=Core.elapsedFraction(start,task.deadlineDate,Core.taskToday(task,now));
      fill.style.width=pct+"%";
      const marker=element("div","progress-today-marker");
      marker.style.left=pct+"%";
      track.setAttribute("role","img");
      track.setAttribute("aria-label","时间已过去约"+pct+"%，不代表任务完成率");
      track.append(fill,marker);
      const span=element("div","progress-span");
      const display=CampusDisplay.calendar;
      span.append(element("span","",(task.startIsTracking?"开始跟踪：":"公告：")+display(start)),
        element("span","","截止："+display(task.deadlineDate)+(task.deadlineTime?" "+task.deadlineTime:" · 日期")+" · "+Core.zoneLabel(Core.taskZone(task))));
      const action=element("div","progress-actions");
      action.append(statusSelect(task));
      const google=Core.googleCalendarUrl(task);
      if(google){
        const a=element("a","task-calendar-link","加入 Google 日历 ↗");
        a.href=google;a.target="_blank";a.rel="noopener noreferrer";
        a.title="在 Google 日历中添加一次性事件，不会同步任务状态";
        action.append(a);
      }
      const remove=element("button","task-delete","移除");
      remove.type="button";remove.setAttribute("aria-label","移除任务："+task.title);
      remove.addEventListener("click",()=>{
        if(confirm("从此浏览器删除这条任务？不会影响学校公告。")){
          saveTasks(tasks.filter(x=>x.id!==task.id));
        }
      });
      action.append(remove);
      card.append(head,track,span);
      if(window.CampusWorkflowUI)card.append(window.CampusWorkflowUI.summary(task,false));
      card.append(action);area.append(card);
    }
  }
  function renderCandidates(){
    const area=$("candidateList");area.replaceChildren();
    const tracked=new Set(tasks.map(t=>t.evidenceKey).filter(Boolean));
    const candidates=Core.candidateDates(notices,{limit:60}).filter(c=>!tracked.has(c.key)&&!(c.typed===false&&tasks.some(t=>!t.evidenceKey&&t.noticeId===c.noticeId&&t.deadlineDate===c.date&&String(t.deadlineTime||"")===c.time))).slice(0,25);
    if(!candidates.length){
      const empty=element("div","candidate-empty","没有可展示的日期线索；这不代表学校没有新的申请截止日。");
      area.append(empty);
      return;
    }
    for(const c of candidates){
      const row=element("div","candidate-row");
      const info=element("div","candidate-main");
      const meta=element("div","candidate-meta");
      const unresolved={missing_year:"年份待核对",unresolved_time:"时刻待核对",invalid_date:"无有效日期",unknown:"日期待核对"};
      meta.append(element("span","candidate-tag","未核对的日期线索"),
        element("span","",c.roleLabel),
        element("span","",c.date?CampusDisplay.calendar(c.date)+(c.time?" "+c.time:""):(c.raw||"日期不完整")+" · "+(unresolved[c.resolution]||"待核对")),
        element("span","",c.reportedTimezone?("原文时区："+c.reportedTimezone):"时区待核对"));
      info.append(meta,officialLink(c.title,c.officialUrl,"candidate-title"));
      if(c.scope)info.append(element("p","candidate-context","适用范围线索："+c.scope));
      if(c.context)info.append(element("p","candidate-context",c.context));
      const actions=element("div","candidate-actions");
      actions.append(officialLink("读原文 ↗",c.officialUrl,""));
      const add=element("button","task-link-button",c.mayPrefill?"核对并跟踪":"核对后手填");
      add.type="button";
      add.addEventListener("click",()=>openDialog({noticeId:c.noticeId,evidence:c,date:c.mayPrefill?c.date:"",time:c.mayPrefill?c.time:""}));
      actions.append(add);
      row.append(info,actions);
      area.append(row);
    }
  }
  function render(){
    const notice=$("taskStorageNotice");
    if(notice)notice.hidden=!storageError;
    countSummary();renderToday();renderProgress();renderCandidates();
    $("exportTaskCalendar").disabled=!tasks.length;
    $("exportTaskCalendar").title=tasks.length?"下载一次性 .ics 文件（非自动订阅）":"先核对日期并添加任务";
  }
  function updateSourceLink(){
    const source=notices.find(n=>n.id===$("taskNoticeSelect").value), area=$("taskSourceLink");
    area.replaceChildren();
    if(source)area.append(officialLink("打开学校官方原文 ↗",source.url,""));
  }
  function setZone(value){
    const select=$("taskZone");
    for(const option of [...select.options])if(option.dataset.explicit==="true")option.remove();
    const zone=Core.normalizeZone(value);
    if(zone&&![...select.options].some(o=>o.value===zone)){
      const option=element("option","",Core.zoneLabel(zone));option.value=zone;option.dataset.explicit="true";select.append(option);
    }
    select.value=zone||"";
  }
  function showEvidence(e){
    const panel=$("taskEvidence");panel.replaceChildren();panel.hidden=!e;
    if(e)panel.append(element("strong","","待核对线索："+e.roleLabel),
      element("p","candidate-context",[e.scope,e.raw,e.context].filter(Boolean).join(" · ")),
      element("p","candidate-context",e.mayPrefill?"预填仅供核对，仍需确认适用范围和时区。":"不是可直接采用的截止日；请阅读原文后手动填写。"));
  }
  function openDialog({noticeId=null,date="",time="",evidence=null}={}){
    // Reset native input editors before populating a different task. In WebKit,
    // clearing an optional time value alone can leave an invalid segmented editor.
    $("taskForm").reset();
    const select=$("taskNoticeSelect");select.replaceChildren();
    if(!notices.length){
      const option=element("option","","没有可用的官方公告");
      option.value="";select.append(option);
      $("taskFormError").textContent="尚未加载可跟踪的官方通知，稍后再试。";
    }else $("taskFormError").textContent="";
    for(const item of notices){
      const option=element("option","",item.title);
      option.value=item.id;
      select.append(option);
    }
    if(noticeId&&notices.some(x=>x.id===noticeId))select.value=noticeId;
    activeEvidence=evidence;
    $("taskDueDate").value=date;
    $("taskDueTime").value=time;
    setZone(evidence?.zone||"");
    updateSourceLink();showEvidence(evidence);
    $("taskNotes").value="";
    $("taskVerified").checked=false;
    $("taskDialog").showModal();
  }
  function newTaskFromForm(event){
    event.preventDefault();
    const source=notices.find(n=>n.id===$("taskNoticeSelect").value);
    const date=$("taskDueDate").value;
    const time=$("taskDueTime").value;
    const zone=Core.normalizeZone($("taskZone").value);
    if(!source){$("taskFormError").textContent="请先选择一条官方通知。";return;}
    if(!zone){$("taskFormError").textContent="请核对并选择截止日期所用的时区。";return;}
    if(Core.dateOrdinal(date)===null||!Core.validTime(time)){
      $("taskFormError").textContent="请填写有效的日期与时间。";return;
    }
    if(time&&Core.deadlineEpoch(date,time,zone)===null){$("taskFormError").textContent="此时刻不存在或在夏令时回拨时重复；请核对原文并选择明确的 UTC 偏移。";return;}
    if(!$("taskVerified").checked){
      $("taskFormError").textContent="请阅读学校原文并确认已核对截止日期。";return;
    }
    if(tasks.length>=300){$("taskFormError").textContent="本地任务已达到 300 条上限，请先整理现有任务。";return;}
    const knownPublication=Core.dateOrdinal(source.published_at)!==null;
    const published=knownPublication?source.published_at:Core.todayInZone(zone);
    if(knownPublication&&Core.dateOrdinal(date)<Core.dateOrdinal(published)){
      $("taskFormError").textContent="截止日期早于公告发布日期，请核对时间是否正确。";return;
    }
    const newTask={
      id:"task_"+(crypto.randomUUID?crypto.randomUUID().replace(/-/g,""):Math.random().toString(36).slice(2)),
      noticeId:source.id,title:String(source.title).slice(0,220),
      officialUrl:source.url,sourceId:source.source_id||"",
      publishedAt:knownPublication?published:(date<published?date:published),startIsTracking:!knownPublication,deadlineDate:date,deadlineTime:time,deadlineTimezone:zone,
      ...(activeEvidence?.noticeId===source.id?{evidenceKey:activeEvidence.key,evidenceRole:activeEvidence.role,evidenceScope:activeEvidence.scope}:{}),
      notes:$("taskNotes").value.trim().slice(0,300),
      status:"todo",createdAt:new Date().toISOString(),confirmedAt:new Date().toISOString(),completedAt:null
    };
    if(!Core.validateTask(newTask)){
      $("taskFormError").textContent="任务数据无法通过校验，请刷新后重试。";return;
    }
    if(saveTasks([...tasks,newTask])){
      $("taskDialog").close();
      // Keep user's location within the task board.
      document.querySelector("#progressList")?.scrollIntoView({behavior:"smooth",block:"start"});
    }
  }
  function exportICS(){
    if(!tasks.length)return;
    const ics=Core.icsDocument(tasks);
    const blob=new Blob([ics],{type:"text/calendar;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const a=element("a","");
    a.href=url;a.download="campus-agent-deadlines-"+Core.sgtToday()+".ics";
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function bind(){
    $("newProgressTask").addEventListener("click",()=>openDialog());
    $("closeTaskDialog").addEventListener("click",()=>$("taskDialog").close());
    $("cancelTask").addEventListener("click",()=>$("taskDialog").close());
    $("taskForm").addEventListener("submit",newTaskFromForm);
    $("taskNoticeSelect").addEventListener("change",()=>{activeEvidence=null;showEvidence(null);updateSourceLink();$("taskDueDate").value="";$("taskDueTime").value="";setZone("");$("taskVerified").checked=false;});
    for(const id of ["taskDueDate","taskDueTime","taskZone"])$(id).addEventListener("change",()=>{$("taskVerified").checked=false;});
    $("exportTaskCalendar").addEventListener("click",exportICS);
  }
  function updateWorkflowTask(id,transition,expected){
    const current=tasks.find(t=>t.id===id);
    if(storageError||!current||typeof expected!=="string"||JSON.stringify(current)!==expected)return false;
    try{return saveTasks(tasks.map(t=>t.id===id?transition(t):t));}
    catch{return false;}
  }
  bind();
  render();
  window.addEventListener("storage",event=>{
    if(event.key===STORAGE_KEY||event.key===null){tasks=readTasks();render();}
  });
  window.addEventListener("focus",()=>{tasks=readTasks();render();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)render();});
  window.CampusTaskBoard={
    setNotices(rows){notices=Array.isArray(rows)?rows.filter(x=>x?.id&&x?.title&&x?.url):[];render();},
    render,openDialog,
    // Only the future user-reviewed supervisor UI should call these transitions.
    // There is no AI or external write path.
    getTask(id){const t=tasks.find(row=>row.id===id);return t?JSON.parse(JSON.stringify(t)):null;},
    setWorkflow(id,workflow,expected){return updateWorkflowTask(id,task=>Core.setTaskWorkflow(task,workflow),expected);},
    reviewWorkflow(id,summary,expected){return updateWorkflowTask(id,task=>Core.reviewTaskWorkflow(task,summary),expected);},
    confirmWorkflow(id,expected){return updateWorkflowTask(id,task=>Core.confirmTaskWorkflow(task),expected);},
    reopenWorkflow(id,expected){return updateWorkflowTask(id,task=>Core.transitionTaskStatus(task,"doing"),expected);},
    setReminder(id,minutes,expected){return updateWorkflowTask(id,task=>Core.setTaskReminder(task,minutes),expected);},
    markChecked(id,expected){return updateWorkflowTask(id,task=>Core.markTaskChecked(task),expected);},
    count(){return tasks.length;}
  };
})();
