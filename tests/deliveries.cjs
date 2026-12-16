// Run with Playwright and Chrome. All API calls are intercepted locally.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const page = await browser.newPage({viewport:{width:390,height:800}});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let attempt = 0;
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/search") return route.fulfill({json:{
        books:[{title:"测试图书",author:"作者",format:"epub",token:"private-token"}]
      }});
      if (url.pathname === "/api/send-book") return route.fulfill({json:{accepted:true}});
      if (url.pathname === "/api/send") {
        if (++attempt === 1) return route.fulfill({status:429,json:{error:"busy"}});
        if (attempt === 2) return route.abort();
        if (attempt === 4) return pending.then(() => route.fulfill({json:{accepted:true}}));
        return route.fulfill({status:502,json:{error:"unknown",code:"smtp_unconfirmed"}});
      }
      if (url.pathname.startsWith("/api/")) return route.fulfill({json:{books:[],history:[],origins:[]}});
      return route.fulfill({path:path.join(__dirname,"../web",url.pathname === "/" ? "index.html" : url.pathname)});
    });
    await page.goto("https://shelf.test/");
    await page.evaluate(() => {
      localStorage.setItem("kindle-bookshelf.mail.v2",JSON.stringify({password:"private-mail"}));
      localStorage.setItem("kindle-bookshelf.source.v2",JSON.stringify({origin:"https://books.test"}));
    });
    await page.reload();
    await page.fill("#query","测试");
    await page.press("#query","Enter");
    await page.click(".send");
    await page.waitForSelector('.send[data-sent=true]');
    await page.click('[href="#upload"]');
    await page.setInputFiles("#local-file",{name:"demo.pdf",mimeType:"application/pdf",buffer:Buffer.from("test")});
    for (let i=0;i<3;i++) {
      await page.click("#upload-button");
      await page.waitForSelector("#upload-button:enabled");
    }
    await page.click("#upload .close");
    await page.click('[href="#deliveries"]');
    await page.reload();
    const states = await page.locator("#delivery-list span").allTextContents();
    assert.deepEqual(states,["结果未知","结果未知","发送失败","已提交"]);
    assert.match(await page.innerText("#delivery-list"),/测试图书/);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k])=>k.includes(".delivery.")))),/private-/);
    await page.click("#deliveries .close");
    await page.click("#locale");
    await page.click('[href="#deliveries"]');
    await page.waitForSelector("#delivery-list span:text('Submitted')");
    page.on("dialog", dialog => dialog.accept());
    await page.click("#delivery-clear");
    assert.equal(await page.locator("#delivery-list li").count(),0);
    assert.ok(await page.evaluate(() => localStorage.getItem("kindle-bookshelf.mail.v2")));
    await page.click("#deliveries .close");
    for (const width of [320,390,440,641,1024]) {
      await page.setViewportSize({width,height:800});
      assert.ok(await page.evaluate(() => document.querySelector(".top nav").getBoundingClientRect().right <= innerWidth), String(width));
    }
    await page.click('[href="#upload"]');
    await page.setInputFiles("#local-file",{name:"pending.pdf",mimeType:"application/pdf",buffer:Buffer.from("test")});
    await page.click("#upload-button");
    await page.click("#upload .close");
    await page.click('[href="#deliveries"]');
    await page.waitForSelector("#delivery-list span:text('Sending')");
    await page.click("#delivery-clear");
    finish();
    await page.waitForFunction(() => document.querySelector("#local-file").disabled === false);
    await page.reload();
    assert.equal(await page.locator("#delivery-list li").count(),0);
    assert.deepEqual(errors,[]);
    console.log("Delivery history passed");
  } finally { await browser.close(); }
})();
