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
    }
    await verify("pay");
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    assert.match(await dialog.locator(".workflow-next").innerText(),/正式提交报名/);
    await page.screenshot({path:"test-results/workflow-"+label+"-unregistered.png",fullPage:true});
    await verify("submit");await verify("receipt");
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    await dialog.locator("#workflowReviewSummary").fill("All synthetic official requirements reviewed");
    await dialog.getByRole("button",{name:"保存最终复核"}).click();
    await dialog.getByRole("button",{name:"确认整个申请已完成"}).click();
    assert.match(await dialog.locator(".workflow-next").innerText(),/已确认完成/);
    await dialog.getByRole("button",{name:"关闭",exact:true}).click();
    await page.reload();await page.locator('[data-view="progress"]').click();
    assert.match(await page.locator("#progressList .workflow-summary").innerText(),/已确认完成/);
    await page.locator("#progressList .workflow-open").click();
    await dialog.getByRole("button",{name:"重新打开流程"}).click();
    assert.equal(await dialog.getByRole("button",{name:"确认整个申请已完成"}).isDisabled(),true);
    const sizes=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,dialog:document.querySelector("#workflowDialog").scrollWidth,dialogWidth:document.querySelector("#workflowDialog").clientWidth}));
    assert.ok(sizes.scroll<=sizes.width&&sizes.dialog<=sizes.dialogWidth+1,JSON.stringify(sizes));
    await page.screenshot({path:"test-results/workflow-"+label+"-reopen.png",fullPage:true});
    console.log(label+" manual workflow PASS");
   }finally{await browser.close();}
  }
  assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
