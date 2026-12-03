/* Actual built-site manual workflow interaction at configured desktop/tablet/phone viewports. */
const {chromium,webkit}=require("@playwright/test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const T=require("../public/taskboard-core.js");
(async()=>{
 const root=path.resolve(__dirname,"../dist");
 fs.mkdirSync("test-results",{recursive:true});
 const server=http.createServer((req,res)=>{
  const p=new URL(req.url,"http://127.0.0.1").pathname,target=path.resolve(root,"."+(p==="/"?"/index.html":p));
  if(!target.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  res.setHeader("Content-Type",({".css":"text/css",".js":"text/javascript",".html":"text/html",".svg":"image/svg+xml"}[path.extname(target)]||"text/plain"));
  fs.createReadStream(target).on("error",()=>{res.writeHead(404);res.end()}).pipe(res);
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const url="http://127.0.0.1:"+server.address().port;
 const errors=[],day=T.sgtToday();
 const task={id:"task_workflow_browser",title:"Synthetic application",officialUrl:"https://ai.zju.edu.cn/example",publishedAt:T.addDays(day,-2),deadlineDate:T.addDays(day,2),status:"todo",completedAt:null};
 try{
  for(const [label,engine,options] of [["desktop",chromium,{viewport:{width:1440,height:900}}],["tablet",webkit,{viewport:{width:1376,height:1032},deviceScaleFactor:2,hasTouch:true,isMobile:true}],["phone",webkit,{viewport:{width:440,height:956},deviceScaleFactor:3,hasTouch:true,isMobile:true}]]){
   const browser=await engine.launch({headless:true});
   try{
    const page=await browser.newPage(options);
    page.on("pageerror",e=>errors.push(label+": "+e.message));
    await page.route("**/mykcs/campus-agent-data/main/data/notices.json*",r=>r.fulfill({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify({version:2,checked_at:new Date().toISOString(),sources:[],errors:[],notices:[]})}));
    await page.addInitScript(t=>{if(localStorage.getItem("campus-agent:tasks:v1")===null)localStorage.setItem("campus-agent:tasks:v1",JSON.stringify([t]));},task);
    await page.goto(url);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).lineHeight),"26.4px");
    await page.locator("#themePreference").click();await page.locator("#themePreference").click();
    assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
    await page.locator('[data-view="progress"]').click();
    await page.locator("#progressList .workflow-open").click();
    await page.getByRole("button",{name:"缴费 → 报名 → 回执示例"}).click();
    const dialog=page.locator("#workflowDialog");
    async function verify(id){
     await dialog.locator('[data-step-id="'+id+'"]').getByRole("button",{name:/编辑/}).click();
     if(id!=="receipt")await dialog.locator("#workflowRequirement").selectOption("required");
     await dialog.locator("#workflowStepSource").fill("Synthetic official source; "+task.officialUrl);
     await dialog.locator("#workflowStepStatus").selectOption("verified");
     await dialog.locator("#workflowEvidence").fill("Synthetic observed evidence for "+id);
     await dialog.getByRole("button",{name:"保存并记录核查"}).click();
     assert.match(await dialog.locator("#workflowEditor").innerText(),/请先确认本人/);
     await dialog.locator("#workflowObservationConfirmed").check();
     await dialog.getByRole("button",{name:"保存并记录核查"}).click();
    }
    await verify("pay");
    const visibleNext=await dialog.evaluate(el=>{const next=el.querySelector(".workflow-next").getBoundingClientRect(),outer=el.getBoundingClientRect();return {scroll:el.scrollTop,nextVisible:next.top>=outer.top&&next.bottom<=outer.bottom,focus:document.activeElement.id};});
    assert.ok(visibleNext.scroll<=1&&visibleNext.nextVisible&&visibleNext.focus==="workflowTitle",JSON.stringify(visibleNext));
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    assert.match(await dialog.locator(".workflow-next").innerText(),/正式提交报名/);
    // Actual rendered contrast for each readable key element and active theme.
    const contrast=await dialog.evaluate(root=>{
      const lum=css=>{const rgb=css.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
      const errors=[];for(const n of root.querySelectorAll("h2,strong,small,p,a,button,summary,select")){
        if(!n.getClientRects().length||!n.textContent.trim()||n.disabled)continue;
        let a=n,bg;while(a){const c=getComputedStyle(a).backgroundColor;if(c!=="rgba(0, 0, 0, 0)"&&c!=="transparent"){bg=c;break;}a=a.parentElement;}
        if(!bg)continue;const f=lum(getComputedStyle(n).color),b=lum(bg),ratio=(Math.max(f,b)+.05)/(Math.min(f,b)+.05);
        if(ratio<4.5)errors.push({text:n.textContent.slice(0,50),ratio});
      }return errors;
    });
    assert.deepEqual(contrast,[]);
    await page.screenshot({path:"test-results/workflow-"+label+"-dark-unregistered.png",fullPage:true});
    // Exercise actual reminder controls before restoring the in-progress workflow.
    await dialog.locator("#workflowCadence").selectOption("60");
    await dialog.getByRole("button",{name:"记录本次复查"}).click();
    assert.match(await dialog.innerText(),/下次复查/);
    await dialog.locator("#workflowCadence").selectOption("0");
    assert.match(await dialog.innerText(),/本地复查提醒已停用/);
    await dialog.getByRole("button",{name:"关闭",exact:true}).click();
    assert.equal(await page.locator("#todayTaskBoard .workflow-open").count()+await page.locator("#progressList .workflow-open").count(),2);
    const beforeBackup=await page.evaluate(()=>JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]);
    const pendingDownload=page.waitForEvent("download");await page.locator("#exportBackup").click();
    const download=await pendingDownload;let backupText="";for await(const chunk of await download.createReadStream())backupText+=chunk.toString();
    const backup=JSON.parse(backupText);assert.equal(backup.version,2);assert.deepEqual(backup.tasks,[beforeBackup]);assert.equal(beforeBackup.workflowReminder.intervalMinutes,0);
    if(label==="desktop"){
      // An old backup must not replace the same in-progress task with a legacy done flag.
      const old={...task,status:"done",completedAt:new Date().toISOString()},legacy={...backup,version:1,tasks:[old]};
      await page.locator("#openBackup").click();
      await page.locator("#backupFile").setInputFiles({name:"legacy.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(legacy))});
      await page.locator("#backupMode").selectOption("replace");
      await page.locator("#backupConfirmed").check();
      assert.equal(await page.locator("#applyBackup").isDisabled(),true);assert.match(await page.locator("#backupFeedback").innerText(),/禁止替换/);
      await page.locator("#closeBackup").click();
      assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]),beforeBackup);
      // Simulate corrupt state only in this disposable test browser. Recover original bytes, then v2 backup.
      await page.evaluate(()=>localStorage.setItem("campus-agent:tasks:v1","{broken"));
      await page.reload();await page.locator('[data-view="progress"]').click();
      assert.equal(await page.locator("#taskStorageNotice").isVisible(),true);
      await page.locator("#openBackup").click();
      await page.locator("#backupFile").setInputFiles({name:"workflow-v2.json",mimeType:"application/json",buffer:Buffer.from(backupText)});
      await page.locator("#backupMode").selectOption("replace");
      await page.locator("#backupRecovery").waitFor({state:"visible"});
      await page.locator("#backupConfirmed").check();
      assert.equal(await page.locator("#applyBackup").isDisabled(),true);
      const rawDownload=page.waitForEvent("download");await page.locator("#downloadRecovery").click();
      const raw=await rawDownload;let rawText="";for await(const chunk of await raw.createReadStream())rawText+=chunk.toString();
      assert.equal(JSON.parse(rawText).taskRaw,"{broken");
      assert.equal(await page.locator("#applyBackup").isDisabled(),true);
      await page.locator("#recoverySaved").check();
      await Promise.all([page.waitForNavigation(),page.locator("#applyBackup").click()]);
      await page.locator('[data-view="progress"]').click();
      assert.equal(await page.locator("#taskStorageNotice").isVisible(),false);
      assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]),beforeBackup);
      console.log("desktop workflow v2 export, blocked legacy replacement, corrupt recovery PASS");
    }
    await page.locator("#progressList .workflow-open").click();
    assert.match(await dialog.locator(".workflow-next").innerText(),/正式提交报名/);
    await verify("submit");await verify("receipt");
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    await dialog.locator("#workflowReviewSummary").fill("All synthetic official requirements reviewed");
    await dialog.getByRole("button",{name:"保存最终复核"}).click();
    await dialog.getByRole("button",{name:"确认整个申请已完成"}).click();
    assert.match(await dialog.locator(".workflow-next").innerText(),/已确认完成/);
    await dialog.getByRole("button",{name:"关闭",exact:true}).click();
    await page.reload();assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
    await page.locator("#themePreference").click();await page.locator("#themePreference").click();assert.equal(await page.locator("html").getAttribute("data-theme"),"light");
    await page.locator('[data-view="progress"]').click();
    assert.match(await page.locator("#progressList .workflow-summary").innerText(),/已确认完成/);
    await page.locator("#progressList .workflow-open").click();
    await dialog.getByRole("button",{name:"重新打开流程"}).click();
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    const sizes=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,dialog:document.querySelector("#workflowDialog").scrollWidth,dialogWidth:document.querySelector("#workflowDialog").clientWidth}));
    assert.ok(sizes.scroll<=sizes.width&&sizes.dialog<=sizes.dialogWidth+1,JSON.stringify(sizes));
    await page.screenshot({path:"test-results/workflow-"+label+"-reopen.png",fullPage:true});
    console.log(label+" manual workflow PASS");
    if(label==="desktop"){
      const proposal=require("./fixtures/workflow-multi-source-example.json");
      await dialog.locator("summary").filter({hasText:"AI 深度核查"}).click();
      const before=await page.evaluate(()=>localStorage.getItem("campus-agent:tasks:v1"));
      const hostile=JSON.parse(JSON.stringify(proposal));hostile.steps[0].status="verified";
      await dialog.locator("#workflowProposalJSON").fill(JSON.stringify(hostile));
      await dialog.getByRole("button",{name:"校验并预览 AI 提案"}).click();
      assert.match(await dialog.innerText(),/提案无效/);
      assert.equal(await page.evaluate(()=>localStorage.getItem("campus-agent:tasks:v1")),before);
      await dialog.locator("#workflowProposalJSON").fill(JSON.stringify(proposal));
      await dialog.getByRole("button",{name:"校验并预览 AI 提案"}).click();
      assert.match(await dialog.innerText(),/不会替换现有清单/);
      assert.equal(await dialog.getByRole("button",{name:"导入未核实清单"}).isDisabled(),true);
      assert.equal(await page.evaluate(()=>localStorage.getItem("campus-agent:tasks:v1")),before);
      await dialog.getByRole("button",{name:"关闭",exact:true}).click();
      // Isolated browser fixture only; not a real personal task.
      await page.evaluate(t=>localStorage.setItem("campus-agent:tasks:v1",JSON.stringify([t])),{...task,id:"task_ai_browser",officialUrl:proposal.steps[0].sourceUrl});
      await page.reload();await page.locator('[data-view="progress"]').click();
      await page.locator("#progressList .workflow-open").click();
      await dialog.locator("summary").filter({hasText:"AI 深度核查"}).click();
      await dialog.locator("#workflowProposalJSON").fill(JSON.stringify(proposal));
      await dialog.getByRole("button",{name:"校验并预览 AI 提案"}).click();
      assert.ok((await dialog.innerText()).includes((proposal.steps.length+proposal.gaps.length)+" 项待核实 · 0 项已核实"));
      assert.equal(await dialog.getByRole("button",{name:"导入未核实清单"}).isDisabled(),true);
      await dialog.locator("#workflowProposalReviewed").check();
      await dialog.getByRole("button",{name:"导入未核实清单"}).click();
      const imported=await page.evaluate(()=>JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]);
      assert.ok(imported.workflow.steps.every(s=>s.status==="unknown"&&s.evidence===null));
      assert.equal(imported.status,"doing");
      assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
      await page.screenshot({path:"test-results/workflow-desktop-ai-import.png",fullPage:true});
      console.log("desktop AI proposal review / negative imports PASS");
      // The current public project notice and FAQ were read from official sources.
      // Feed below is an isolated public-source fixture, not the live collector.
      const real=require("./fixtures/workflow-current-public-case.json");
      const official=real.steps.find(s=>s.id==="group").sourceUrl;
      const business=await browser.newPage({viewport:{width:1440,height:900}});
      try{
        const notice={id:"qa-current-thu-project",title:"QA · 2027 创新领军工程博士公开简章",url:official,department:"研究生招生",department_id:"tsinghua-admissions",school:"清华大学",category:"博士招生",topics:["admissions"],source_id:"tsinghua-admissions",published_at:"2026-11-27",excerpt:"公开招生简章验收；非真实申请。",date_candidates:[]};
        await business.route("**/mykcs/campus-agent-data/main/data/notices.json*",r=>r.fulfill({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify({version:2,checked_at:new Date().toISOString(),sources:[{id:"tsinghua-admissions",name:"清华公开招生简章测试",url:official,status:"ok",count:1}],errors:[],notices:[notice]})}));
        await business.goto(url);await business.locator('[data-feed="all"]').click();
        await business.locator(".notice-main-link").waitFor();
        assert.equal(await business.locator(".notice-main-link").getAttribute("href"),official);
        await business.locator(".task-one").click();
        assert.equal(await business.locator("#taskVerified").isChecked(),false);
        await business.locator("#taskDueDate").fill("2026-12-31");
        await business.locator("#taskDueTime").fill("16:00");
        // For QA only, the reviewer explicitly chooses UTC+8 for this China-local source.
        await business.locator("#taskZone").selectOption("Asia/Singapore");
        await business.locator("#taskNotes").fill("SYNTHETIC QA ONLY — no personal application");
        await business.locator("#taskVerified").check();
        await business.locator('#taskForm button[type="submit"]').click();
        await business.locator('[data-view="progress"]').click();
        await business.locator("#progressList .workflow-open").click();
        const wd=business.locator("#workflowDialog");
        await wd.locator("summary").filter({hasText:"AI 深度核查"}).click();
        const prompt=await wd.locator("#workflowPrompt").inputValue();
        assert.ok(prompt.includes(official)&&!prompt.includes("SYNTHETIC QA ONLY"));
        await wd.locator("#workflowProposalJSON").fill(JSON.stringify(real));
        await wd.getByRole("button",{name:"校验并预览 AI 提案"}).click();
        assert.ok((await wd.innerText()).includes((real.steps.length+real.gaps.length)+" 项待核实 · 0 项已核实"));
        await wd.locator("#workflowProposalReviewed").check();
        await wd.getByRole("button",{name:"导入未核实清单"}).click();
        for(const id of ["eligibility","group","registration","pay"]){
          await wd.locator('[data-step-id="'+id+'"]').getByRole("button",{name:/编辑/}).click();
          await wd.locator("#workflowRequirement").selectOption("required");
          await wd.locator("#workflowStepStatus").selectOption("verified");
          await wd.locator("#workflowEvidence").fill("SYNTHETIC QA ONLY — no actual applicant evidence");
          await wd.locator("#workflowObservationConfirmed").check();
          await wd.getByRole("button",{name:"保存并记录核查"}).click();
        }
        assert.equal(await wd.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
        const row=await business.evaluate(()=>JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]);
        assert.equal(row.officialUrl,official);assert.equal(row.deadlineDate,"2026-12-31");
        assert.equal(row.status,"doing");
        assert.equal(row.workflow.steps.find(x=>x.id==="pay").status,"verified");
        assert.equal(row.workflow.steps.find(x=>x.id==="materials").status,"unknown");
        assert.equal(row.workflow.steps.find(x=>x.id==="recommend").status,"unknown");
        assert.equal(row.workflow.confirmation,null);
        await business.screenshot({path:"test-results/workflow-current-public-case-paid-incomplete.png",fullPage:true});
        console.log("desktop current-public-source notice → confirmed task → reviewed AI import → synthetic paid/incomplete PASS");
      }finally{await business.close();}

    }
   }finally{await browser.close();}
  }
  assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
