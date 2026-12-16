const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const js = fs.readFileSync("web/app.js","utf8");
const body = js.slice(js.indexOf("async function search("), js.indexOf("searchForm.addEventListener(\"submit\""));
async function run(sequence) {
  const calls = [];

  const node = {append(br,link){calls.push("manual:"+link.href);assert.equal(link.target,"_blank")},replaceChildren(){},value:"三体"};
  const context = {
    URL,URLSearchParams,AbortController, source:{origin:"https://a.test",backupOrigins:["https://b.test"]},
    knownOrigins:[],window:{isSecureContext:true,scrollTo(){}},historyItems:[],element:id=>id==="format"?{value:"epub"}:node,
    results:{},sort:{},books:node,pages:{},searchMessage:node,searchRequest:null,activeSearch:null,
    showRecent(){},showMessage(){},orderResults(){},document:{createElement:()=>({isConnected:true}),querySelector:()=>null},
    setTimeout:()=>assert.fail("unexpected timer"),location:{assign:()=>assert.fail("unexpected navigation")},
    async postJSON(path,args){
      calls.push(args.mode+":"+args.source.origin.slice(8,9));
      const status=sequence.shift();
      if (status!==200) throw Object.assign(new Error("test"),{status});
      return {json:async()=>({books:[],hasMore:false})};
    }
  };
  await vm.runInNewContext(body+';search("三体","epub",1)',context);

  return calls;
}
(async()=>{
  assert.deepEqual(await run([200]),["general:a"]);
  assert.deepEqual(await run([503,200]),["general:a","general:b"]);
  assert.deepEqual(await run([503,502,200]),["general:a","general:b","fulltext:a"]);
  assert.deepEqual(await run([503,502,502,502]),["general:a","general:b","fulltext:a","fulltext:b","manual:https://a.test/fulltext/%E4%B8%89%E4%BD%93?type=phrase&page=1&extensions%5B%5D=epub"]);
  assert.deepEqual(await run([429]),["general:a"]);
  console.log("Search order OK");
})().catch(e=>{console.error(e);process.exitCode=1});
