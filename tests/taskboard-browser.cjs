/* Local Chromium smoke test. Run: NODE_PATH=/Users/myk/node_modules node tests/taskboard-browser.cjs */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Core = require("../public/taskboard-core.js");

const origin = "https://campus-agent.test";
const root = path.resolve(__dirname, "../public");
const feedURL = "https://raw.githubusercontent.com/mykcs/campus-agent-data/main/data/notices.json";
const articleURL = "https://ai.zju.edu.cn/2026/1020/c90497a3216866/page.htm";
const now = new Date();
const today = Core.sgtToday(now);
const deadline = Core.addDays(today, 2);
const start = Core.addDays(today, -3);
const payload = {
  version: 2,
  checked_at: now.toISOString(),
  sources: [{
    id: "zju-ai-admissions", name: "浙江大学人工智能学院 · 招生通知",
    status: "ok", count: 1, url: "https://ai.zju.edu.cn/zstz/list1.htm"
  }],
  errors: [],
  notices: [{
    id: "notice_test_1", title: "浙江大学人工智能学院2027年博士研究生招生简章",
    url: articleURL, department: "人工智能学院", department_id: "zju-ai", school: "浙江大学",
    category: "博士招生", topics: ["admissions"], source_id: "zju-ai-admissions",
    published_at: start, excerpt: "博士招生条件与申请办法以官方原文为准。",
    date_candidates: [{ value: deadline + "T20:00", context: "研究生网上报名时间可能涉及的日期，仅为线索", verified: false }]
  }, {
    id: "notice_scholar_2", title: "其他学院研究生奖学金公开申报通知",
    url: "https://mse.zju.edu.cn/2026/1119/c51031a3229169/page.htm",
    department: "材料学院", department_id: "zju-mse", school: "浙江大学",
    category: "奖助", topics: ["scholarships"], source_id: "zju-mse-student",
    published_at: start, excerpt: "材料学院奖学金信息需核对校方原文。", date_candidates: []
  }]
};

async function openFixture(browser, options, errors) {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      const file = path.join(root, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({ path: file });
      return route.fulfill({ status: 404 });
    }
    if (url.origin + url.pathname === feedURL) {
      return route.fulfill({ json: payload, headers: { "access-control-allow-origin": origin } });
    }
    if (url.href === articleURL) return route.fulfill({ contentType: "text/plain", body: "Official notice fixture" });
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(now);
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector("#resultCount")?.textContent === "1 条");
  return page;
}

function focused(page, locator) {
  return locator.and(page.locator(":focus")).waitFor({ state: "visible" });
}

async function noOverflow(page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  assert.ok(sizes.scrollWidth <= sizes.clientWidth, JSON.stringify(sizes));
}

function paint(locator) {
  return locator.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const transitions = element.getAnimations().filter(animation => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map(animation => animation.finished));
    const { backgroundColor, borderColor, boxShadow } = getComputedStyle(element);
    return { backgroundColor, borderColor, boxShadow };
  });
}

async function taskStatus(page, locator, value, destination = locator) {
  await locator.focus();
  await locator.selectOption(value);
  await focused(page, destination);
  assert.equal(await destination.inputValue(), value);
}

async function confirmTask(page) {
  assert.equal(await page.locator("#taskVerified").isChecked(), false);
  await page.locator("#taskVerified").check();
  await page.locator("#taskForm button[type=submit]").click();
  await page.locator("#taskDialog").waitFor({ state: "hidden" });
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CAMPUS_AGENT_CHROME });
  try {
    const screenshots = process.env.CAMPUS_AGENT_SCREENSHOTS
      ? path.resolve(process.env.CAMPUS_AGENT_SCREENSHOTS)
      : fs.mkdtempSync(path.join(os.tmpdir(), "campus-agent-browser-"));
    fs.mkdirSync(screenshots, { recursive: true });
    const capture = (page, name) => page.screenshot({ path: path.join(screenshots, name + ".png") });
    const errors = [];
    const page = await openFixture(browser, { viewport: { width: 1280, height: 956 }, acceptDownloads: true }, errors);
    const nav = view => page.locator('[data-view="' + view + '"]');
    assert.equal(await nav("feed").getAttribute("aria-current"), "page");
    assert.equal(await page.locator("#feedView").isVisible(), true);
    assert.equal(await page.locator("#detailPanel, .metric-grid").count(), 0);
    await noOverflow(page);
    await capture(page, "desktop-inbox");

    const notice = page.locator(".notice-main-link").first();
    assert.equal(await notice.getAttribute("href"), articleURL);
    assert.equal(await notice.getAttribute("target"), "_blank");
    const officialIcon = notice.locator('.notice-official-icon[aria-hidden="true"]');
    assert.equal(await officialIcon.isVisible(), true);
    assert.equal(await officialIcon.innerText(), "↗");
    assert.equal(await page.locator(".go-official").count(), 0);
    const [officialTab] = await Promise.all([page.waitForEvent("popup"), notice.press("Enter")]);
    await officialTab.waitForLoadState();
    assert.equal(officialTab.url(), articleURL);
    await officialTab.close();

    const followButton = page.locator("#editFeedFocus");
    const resting = await paint(followButton);
    const restingBox = await followButton.boundingBox();
    await followButton.hover();
    const hovered = await paint(followButton);
    assert.notDeepEqual(hovered, resting, "Hover should visibly respond");
    assert.deepEqual(await followButton.boundingBox(), restingBox);
    await page.mouse.down();
    assert.notDeepEqual(await paint(followButton), hovered, "Pointer-down should provide pressed feedback");
    await page.mouse.move(0, 0);
    await page.mouse.up();

    const allCategories = page.getByRole("button", { name: "全部类别" });
    const admissions = page.getByRole("button", { name: "招生申请" });
    await allCategories.focus();
    await page.keyboard.press("Tab");
    await focused(page, admissions);
    assert.ok(await admissions.evaluate(element => element.matches(":focus-visible")));
    assert.notEqual(await admissions.evaluate(element => getComputedStyle(element).outlineStyle), "none");
    await page.keyboard.press("Space");
    await focused(page, admissions);
    assert.equal(await admissions.getAttribute("aria-pressed"), "true");
    assert.equal(await allCategories.getAttribute("aria-pressed"), "false");
    await allCategories.press("Space");
    const allNotices = page.locator('[data-feed="all"]');
    const followedNotices = page.locator('[data-feed="follow"]');
    await allNotices.press("Space");
    assert.equal(await allNotices.getAttribute("aria-pressed"), "true");
    assert.equal(await followedNotices.getAttribute("aria-pressed"), "false");
    assert.equal(await page.locator("#resultCount").innerText(), "2 条");
    await followedNotices.press("Space");

    // Checked paint belongs to the full label and stays distinct while the checkbox keeps focus.
    await page.locator("#editTopFocus").click();
    const scholarship = page.locator('input[name="topic"][value="scholarships"]');
    const scholarshipChoice = page.locator(".choice").filter({ has: scholarship });
    await scholarship.focus();
    const unchecked = await paint(scholarshipChoice);
    await page.keyboard.press("Space");
    await focused(page, scholarship);
    assert.equal(await scholarship.isChecked(), true);
    assert.notDeepEqual(await paint(scholarshipChoice), unchecked);
    await capture(page, "desktop-follow");
    const reset = page.locator("#resetFocus");
    await reset.press("Enter");
    await focused(page, reset);
    assert.equal(await scholarship.isChecked(), false);
    assert.equal(await page.locator('input[name="department"][value="zju-ai"]').isChecked(), true);
    await scholarship.press("Space");
    await page.locator("#followForm .primary-button").click();
    await focused(page, page.locator("#editTopFocus"));
    assert.equal(await page.locator("#resultCount").innerText(), "2 条");
    assert.match(await page.locator("#noticeFeed").innerText(), /博士/);
    assert.match(await page.locator("#noticeFeed").innerText(), /奖学金/);

    // Canceling a task opened from Inbox moves focus to the now-visible Progress trigger.
    await page.locator(".task-one").first().press("Enter");
    await page.locator("#taskDialog").waitFor({ state: "visible" });
    assert.equal(await nav("progress").getAttribute("aria-current"), "page");
    assert.notEqual(await nav("feed").getAttribute("aria-current"), "page");
    await page.keyboard.press("Escape");
    await focused(page, page.locator("#newProgressTask"));
    assert.match(await page.locator("#candidateList").innerText(), /未核对的日期线索/);
    assert.match(await page.locator("#progressList").innerText(), /还没有跟踪/);
    assert.equal(await page.locator("#progressCount").innerText(), "0 项");

    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await page.locator("#newProgressTask").evaluate(element =>
      getComputedStyle(element).transitionDuration.split(",").every(duration => parseFloat(duration) === 0)), true);
    await page.evaluate(() => {
      const scrollIntoView = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (options?.behavior === "smooth") throw Error("Reduced motion requested smooth scrolling");
        return scrollIntoView.call(this, options);
      };
    });
    const candidate = page.locator("#candidateList .task-link-button").first();
    await candidate.press("Enter");
    await page.keyboard.press("Escape");
    await focused(page, candidate);
    await candidate.press("Enter");
    await page.evaluate(() => window.CampusTaskBoard.render());
    await page.keyboard.press("Escape");
    await focused(page, page.locator("#newProgressTask"));
    await candidate.press("Enter");
    assert.equal(await page.locator("#taskDueDate").inputValue(), deadline);
    await confirmTask(page);
    const progress = page.locator("#progressList");
    const admissionsCard = progress.locator(".progress-card").filter({ hasText: /博士/ });
    const admissionsStatus = admissionsCard.locator(".task-status");
    await focused(page, admissionsStatus);
    assert.equal(await page.locator("#progressCount").innerText(), "1 项");
    assert.match(await admissionsCard.innerText(), /还剩 2 天/);
    assert.equal(await page.locator("#todayCount").innerText(), "1 项");
    const task = await page.evaluate(() => JSON.parse(localStorage.getItem("campus-agent:tasks:v1"))[0]);
    assert.equal(task.deadlineDate, deadline);
    assert.equal(task.deadlineTime, "20:00");
    assert.equal(task.status, "todo");

    const [download] = await Promise.all([
      page.waitForEvent("download"), page.locator("#exportTaskCalendar").click()
    ]);
    assert.match(download.suggestedFilename(), /campus-agent-deadlines-.+\.ics/);
    const calendar = await fs.promises.readFile(await download.path(), "utf8");
    assert.match(calendar, /BEGIN:VEVENT/);
    assert.match(calendar, /DTSTART:\d{8}T120000Z/);
    assert.match(calendar, /END:VCALENDAR/);
    assert.equal(new URL(await admissionsCard.locator(".task-calendar-link").getAttribute("href")).hostname, "calendar.google.com");

    // Today and Progress describe the same task. Completion does not change elapsed position.
    const todayBoard = page.locator("#todayTaskBoard");
    await taskStatus(page, todayBoard.locator(".task-status"), "doing");
    assert.equal(await admissionsStatus.inputValue(), "doing");
    const track = admissionsCard.locator(".progress-track");
    const elapsed = () => track.evaluate(element => ({
      label: element.getAttribute("aria-label"),
      fill: element.querySelector(".progress-fill").style.width,
      marker: element.querySelector(".progress-today-marker").style.left
    }));
    const beforeDone = await elapsed();
    assert.match(beforeDone.label, /时间已过去/);
    assert.equal(beforeDone.fill, Core.elapsedFraction(start, deadline, today) + "%");
    assert.equal(beforeDone.marker, beforeDone.fill);
    await taskStatus(page, admissionsStatus, "done");
    assert.match(await admissionsCard.locator(".deadline-label").innerText(), /已完成/);
    assert.deepEqual(await elapsed(), beforeDone);

    // A far-future todo disappears from Today when the user stops actively working on it.
    await page.locator("#newProgressTask").click();
    await page.locator("#taskNoticeSelect").selectOption("notice_scholar_2");
    await page.locator("#taskDueDate").fill(Core.addDays(today, 14));
    await confirmTask(page);
    const futureStatus = progress.locator(".progress-card").filter({ hasText: /奖学金/ }).locator(".task-status");
    await focused(page, futureStatus);
    await taskStatus(page, futureStatus, "doing");
    const futureToday = todayBoard.locator(".today-task").filter({ hasText: /奖学金/ }).locator(".task-status");
    await taskStatus(page, futureToday, "todo", futureStatus);
    assert.equal(await futureToday.count(), 0);
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#resultCount")?.textContent === "2 条");
    await nav("progress").click();
    assert.equal(await admissionsStatus.inputValue(), "done");
    assert.equal(await futureStatus.inputValue(), "todo");
    await noOverflow(page);
    await capture(page, "desktop-progress");

    for (const width of [700, 701, 1050, 1051]) {
      await page.setViewportSize({ width, height: 956 });
      for (const view of ["feed", "progress"]) {
        await nav(view).click();
        await noOverflow(page);
      }
    }

    const mobile = await openFixture(browser, {
      viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true
    }, errors);
    assert.equal(await mobile.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches), true);
    assert.equal(await mobile.evaluate(() => document.documentElement.clientWidth), 440);
    for (const [selector, label] of [[".task-one", /跟踪/], [".ask-one", /AI 解读/]]) {
      const action = mobile.locator(selector).first();
      assert.match(await action.innerText(), label);
      assert.ok(await action.evaluate(element => parseFloat(getComputedStyle(element).fontSize) > 0));
      const { width, height } = await action.boundingBox();
      assert.ok(width >= 24 && height >= 24, selector + " touch target");
    }
    await noOverflow(mobile);
    await capture(mobile, "touch-inbox");
    await mobile.locator("#editFeedFocus").tap();
    const mobileChoice = mobile.locator(".choice").filter({ has: mobile.locator('input[value="scholarships"]') });
    await mobileChoice.tap();
    assert.equal(await mobileChoice.locator("input").isChecked(), true);
    await noOverflow(mobile);
    await capture(mobile, "touch-follow");
    await mobile.locator("#followForm .primary-button").tap();
    await mobile.locator('[data-view="progress"]').tap();
    await mobile.locator("#candidateList .task-link-button").first().tap();
    await confirmTask(mobile);
    await mobile.locator('[data-view="progress"]').tap();
    await noOverflow(mobile);
    await capture(mobile, "touch-progress");
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ status: "PASS", deadline, screenshots, viewports: ["1280×956", "440×956"], errors }));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
