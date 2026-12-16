// Run with Playwright, Chrome and Python. No external network or email.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs/promises");
const errors = [], sends = [];
const records = ["三体","小王子","红楼梦"].map((title,i)=>({title,author:"作者"+i,format:"epub",token:"private-"+i}));
async function open(browser) {
  const p = await browser.newPage({viewport:{width:390,height:850}});
  p.setDefaultTimeout(5000);
  p.on("pageerror",err=>{errors.push(err.message);console.error(err.message);});
  await p.route("**/*",async route=>{
    const url = new URL(route.request().url());
    if (url.pathname === "/api/chart") return route.fulfill({json:{books:[{title:"海边的卡夫卡",author:"村上春树",rank:1}],pages:1}});
    if (url.pathname === "/api/douban-search") {
      assert.deepEqual(route.request().postDataJSON(),{query:"三体"});
      return route.fulfill({json:{books:[{title:"三体",subject:"2567698",author:"刘慈欣",year:"2008"}]}});
    }
    if (url.pathname === "/api/subject") return route.fulfill({json:{rating:"9.4",description:"测试简介",comments:[]}});
    if (url.pathname === "/api/short-reviews") return route.fulfill({json:{comments:[{text:"测试短评",author:"读者",rating:4}]}});
    if (url.pathname === "/api/search") return route.fulfill({json:{books:records}});
    if (url.pathname === "/api/send-book") {
      const {token} = route.request().postDataJSON();
      sends.push(token);
      if (token === "private-1") return route.fulfill({status:413,json:{error:"Too big"}});
      return route.fulfill({json:{accepted:true}});
    }
    if (url.pathname === "/api/file") return route.fulfill({body:"file-"+route.request().postDataJSON().token});
    if (url.pathname.startsWith("/api/")) return route.fulfill({json:{origins:[]}});
    return route.fulfill({path:path.join(__dirname,"../web",url.pathname === "/" ? "index.html" : url.pathname)});
  });
  await p.goto("https://shelf.test/");
  return p;
}
async function download(p,id) {
  const future = p.waitForEvent("download");
  await p.click(id);
  return (await future).path();
}
async function importCard(p,file) {
  await p.click("#import-list");
  await p.setInputFiles("#list-image",{name:"list.png",mimeType:"image/png",buffer:await fs.readFile(file)});
  await p.waitForSelector("#merge-list:visible");
  await p.click("#merge-list");
}
(async()=>{
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const p = await open(browser);
    await p.waitForSelector("#chart-modes button");
    for (const width of [320,390,440,1185]) {
      await p.setViewportSize({width,height:734});
      const modes = await p.locator("#chart-modes").boundingBox();
      const form = await p.locator("#douban-form").boundingBox();
      assert.ok(form.x >= modes.x + modes.width && form.width <= 212);
      assert.ok(Math.abs(modes.y+modes.height/2-form.y-form.height/2) < 1);
    }
    await p.setViewportSize({width:390,height:850});
    await p.fill("#douban-query","三体");
    await p.press("#douban-query","Enter");
    await p.click("#douban-books .chart-card");
    await p.waitForSelector("#subject-comments .comment");
    assert.match(await p.innerText("#subject-summary"),/测试简介/);
    assert.match(await p.innerText("#subject-rating"),/9.4/);
    assert.equal(await p.locator("#douban-books b").count(),0);
    await p.click("#subject-heart .heart");
    await p.click("#subject .close");
    await p.click('#douban-books .heart[aria-pressed=true]');
    await p.click("#back-charts");
    await p.click(".chart-tile .heart");
    await p.evaluate(()=>{
      localStorage.setItem("kindle-bookshelf.mail.v2",JSON.stringify({password:"private-mail"}));
      localStorage.setItem("kindle-bookshelf.source.v2",JSON.stringify({origin:"https://books.test",userKey:"private-key"}));
    });
    await p.reload();
    await p.waitForSelector('.chart-tile .heart[aria-pressed=true]');
    await p.fill("#query","三体");
    await p.press("#query","Enter");
    await p.click(".mark-tools .heart");
    const attempts = [];
    await p.route("**/api/send-book",route=>{
      const {source,token} = route.request().postDataJSON();
      attempts.push(token);
      const downloadHost = token === "private-0" ? "cdl.ncdn.ec" : "other.example.org";
      return source.fileHosts?.includes(downloadHost) ? route.fulfill({json:{accepted:true}}) :
        route.fulfill({status:502,json:{code:"download_host_required",downloadHost,error:"Host required"}});
    });
    await p.click(".send");
    await p.click(".book-status .host-action");
    assert.deepEqual(attempts,["private-0"]);
    assert.equal(await p.inputValue("#file-hosts"),"cdl.ncdn.ec");
    await p.click(".book-status .host-action");
    await p.waitForSelector('.send[data-sent=true]');
    await p.locator(".cart-add").nth(1).click();
    await p.locator(".cart-add").nth(2).click();
    await p.click("#cart-link");
    await p.click("#batch-send");
    await p.click("#batch-list .host-action");
    assert.deepEqual(attempts,["private-0","private-0","private-1"]);
    await p.click("#batch-list .host-action");
    await p.waitForSelector("#batch-send:enabled");
    assert.deepEqual(attempts,["private-0","private-0","private-1","private-1"]);
    assert.equal(await p.inputValue("#file-hosts"),"cdl.ncdn.ec, other.example.org");
    await p.click("#batch-list li>button");
    await p.click("#collection .close");
    await p.waitForURL("**/#search");
    await p.unroute("**/api/send-book");
    for (let i=0;i<3;i++) await p.locator(".cart-add").nth(i).click();
    await p.reload();
    await p.click("#cart-link");
    await p.click("#batch-send");
    await p.waitForSelector("#batch-send:enabled");
    assert.deepEqual(sends,records.map(b=>b.token));
    assert.equal(await p.locator("#batch-list li").count(),1);
    await p.click("#collection .close");
    await p.waitForURL("**/#search");
    await p.click("#open-list");
    for (const width of [320,440,1200,390]) {
      await p.setViewportSize({width,height:850});
      assert.ok(await p.evaluate(()=> {
        const dialog = document.querySelector("#collection");
        return dialog.scrollWidth <= dialog.clientWidth && [...dialog.querySelectorAll("#favorites-list li")].every(row=>{
          const box = selector=>row.querySelector(selector).getBoundingClientRect();
          return box(".lookup").x===box("small").x && box(".heart").x>=box(".lookup").right;
        });
      }));
    }
    await p.click("#share-list");
    await p.waitForSelector("#list-card:visible");
    assert.equal(await p.locator("#collection").evaluate(el=>getComputedStyle(el).scrollbarWidth),"none");
    const card = await download(p,"#save-card");
    const other = await open(browser);
    await other.click("#open-list");
    await importCard(other,card);
    // Replay the card through a synthetic camera, never the physical device.
    await other.evaluate(async data => {
      const img = await createImageBitmap(new Blob([new Uint8Array(data)],{type:"image/png"}));
      const screen = document.createElement("canvas");
      screen.width = 700;
      screen.height = 980;
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = screen.captureStream(4);
        window.testTrack = stream.getVideoTracks()[0];
        screen.getContext("2d").drawImage(img,0,0,700,980);
        return stream;
      };
    },Array.from(await fs.readFile(card)));
    await other.click("#import-list");
    await other.click("#scan-list");
    await other.waitForSelector("#merge-list:visible");
    assert.equal(await other.evaluate(()=>window.testTrack.readyState),"ended");
    await other.click("#merge-list");
    assert.equal(await other.locator("#favorites-list li").count(),2);
    assert.doesNotMatch(await other.evaluate(()=>JSON.stringify(localStorage)),/private-/);
    await p.click("#collection .close");
    await p.waitForURL("**/#search");
    await p.fill("#query","小王子");
    await p.press("#query","Enter");
    await p.click(".cart-add");
    await p.click("#cart-link");
    const zip = await download(p,"#batch-download");
    execFileSync("python3",["-c",`import zipfile,sys
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.namelist()==['1 - 小王子.epub','2 - 三体.epub']
 assert z.testzip() is None
 assert z.read(z.namelist()[0])==b'file-private-1'`,zip]);
    await p.click("#collection .close");
    await p.waitForURL("**/#search");
    await p.evaluate(()=>localStorage.setItem("kindle-bookshelf.favorites.v1", JSON.stringify(Array.from({length:32},(_,i)=>({title:"一个非常长的书名与编号"+i,author:"测试作者"})))));
    await p.reload();
    await p.click("#open-list");
    await p.click("#share-list");
    for (;;) {
      await importCard(other,await download(p,"#save-card"));
      if (await p.isDisabled("#card-next")) break;
      await p.click("#card-next");
    }
    assert.equal(await other.locator("#favorites-list li").count(),34);
    await p.click("#collection .close");
    await p.waitForURL("**/#search");
    for (const width of [320,390,440,641,791,1024,1440]) {
      await p.setViewportSize({width,height:850});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth && document.querySelector(".top nav").getBoundingClientRect().right <= innerWidth),String(width));
    }
    assert.deepEqual(errors,[]);
    console.log("Favorites, QR roundtrip, queue, partial delivery, ZIP and responsive layout passed");
  } finally { await browser.close(); }
})();
