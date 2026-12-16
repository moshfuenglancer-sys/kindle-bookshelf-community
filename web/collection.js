"use strict";

function setupCollection() {
  const $ = element;
  const dialog = $("collection");
  const en = () => document.documentElement.lang === "en";
  const t = (zh, english) => en() ? english : zh;
  const listKey = "kindle-bookshelf.favorites.v1";
  const cartKey = "kindle-bookshelf.cart.v1";
  const note = (text="", error=false) => showMessage($("list-status"),text,error);
  const report = (text="", error=false) => showMessage($("batch-report"),text,error);
  const label = book => JSON.stringify([book.title.trim(), (book.author || "").trim()]);
  const valid = book => typeof book?.title === "string" && book.title.trim() && book.title.length <= 512 &&
    typeof book.author === "string" && book.author.length <= 256;
  function read(key) {
    try {
      const values = JSON.parse((key === listKey ? localStorage : sessionStorage).getItem(key));
      return Array.isArray(values) ? values.filter(valid) : [];
    } catch { return []; }
  }
  let saved = read(listKey);
  let cart = read(cartKey).filter(b => typeof b.token === "string" && ["epub","pdf"].includes(b.format));
  let busy = false, stopping = false, nextPane = "favorites";
  let pending = [], cards = [], page = 0, stream, scanId = 0;
  const heartIcon = $("open-list").querySelector("svg");
  function button(text, action, cls="plain") {
    const el = document.createElement("button");
    el.type = "button";
    el.className = cls;
    el.textContent = text;
    el.onclick = action;
    return el;
  }
  function textNode(tag, value) {
    const el = document.createElement(tag);
    el.translate = false;
    el.textContent = value;
    return el;
  }
  function persist(items) {
    try { localStorage.setItem(listKey, JSON.stringify(items)); }
    catch { alert(t("无法保存书单，请检查浏览器存储。","Cannot save list. Check browser storage.")); return false; }
    saved = items;
    sync();
    return true;
  }
  function toggle(book) {
    const other = saved.filter(item => label(item) !== label(book));
    if (other.length === saved.length) other.unshift({title:book.title.trim(),author:(book.author || "").trim()});
    if (persist(other)) renderList();
  }
  function updateHeart(el) {
    const active = saved.some(item => label(item) === el.dataset.book);
    el.setAttribute("aria-pressed", String(active));
    el.title = active ? "移出书单" : "加入书单";
    el.setAttribute("aria-label", el.title);
  }
  function heart(book) {
    const el = button("", () => toggle(book), "heart");
    el.dataset.book = label(book);
    el.append(heartIcon.cloneNode(true));
    updateHeart(el);
    return el;
  }
  function sync() {
    document.querySelectorAll(".heart").forEach(updateHeart);
    document.querySelectorAll(".cart-add").forEach(updateCartButton);
    $("cart-link").hidden = !cart.length;
    $("cart-link").querySelector("b").textContent = cart.length;
  }
  function saveCart() {
    try {
      // Never persist the source session, credentials or SMTP settings here.
      sessionStorage.setItem(cartKey, JSON.stringify(cart.map(({title,author,format,origin,token}) =>
        ({title,author,format,origin,token}))));
    } catch { /* The in-memory cart still works when session storage is blocked. */ }
    sync();
  }
  function updateCartButton(el) {
    const added = cart.some(item => item.token === el.dataset.token);
    el.textContent = added ? "✓ 已加入待传" : "＋ 加入待传";
    el.setAttribute("aria-pressed", String(added));
    el.disabled = busy;
  }
  function markRow(row, book, bookSource) {
    const tools = document.createElement("div");
    tools.className = "mark-tools";
    const add = button("", () => {
      const i = cart.findIndex(item => item.token === book.token);
      if (i >= 0) cart.splice(i,1);
      else cart.push({title:book.title,author:book.author || "",format:book.format,origin:bookSource.origin,token:book.token});
      report();
      saveCart();
    }, "cart-add");
    add.dataset.token = book.token;
    updateCartButton(add);
    tools.append(heart(book),add);
    row.querySelector(".book-detail").append(tools);
  }
  function rowFor(book, searchable) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const title = searchable ? button(book.title, () => {
      dialog.close();
      $("format").value = "";
      findBook(book.title.slice(0,200));
    }, "plain lookup") : textNode("strong",book.title);
    title.translate = false;
    info.append(title,textNode("small",[book.author,book.format?.toUpperCase()].filter(Boolean).join(" · ")));
    li.append(info);
    return li;
  }
  function renderList() {
    $("share-list").disabled = !saved.length;
    const list = $("favorites-list");
    list.replaceChildren(...saved.map(book => {
      const li = rowFor(book,true);
      li.append(heart(book));
      return li;
    }));
    if (!saved.length) list.textContent = "还没有收藏，点书旁的爱心加入书单。";
  }
  function renderCart() {
    const list = $("batch-list");
    list.replaceChildren(...cart.map(book => {
      const li = rowFor(book,true);
      li.querySelector("button").disabled = busy;
      const remove = button("移除", () => { cart = cart.filter(b => b !== book); saveCart(); renderCart(); report(); });
      remove.disabled = busy;
      li.append(remove);
      if (book.status) {
        const state = document.createElement("small");
        state.textContent = book.status;
        state.className = book.failed ? "problem" : "";
        if (book.downloadHost && !busy) {
          offerDownloadHost(state, book.downloadHost, book.retrySend, () => batch(book.retrySend, [book]));
        }
        li.append(state);
      }
      return li;
    }));
    if (!cart.length) list.textContent = "在搜索结果中选择「加入待传」。";
    $("batch-stop").hidden = !busy;
    $("batch-stop").disabled = stopping;
    $("batch-send").disabled = $("batch-download").disabled = busy || !cart.length;
  }
  async function batch(send, queue = cart.slice()) {
    if (busy || !cart.length) return;
    if (!source || (send && !mail)) {
      selectTab(source ? "mail-panel" : "source-panel");
      location.hash = "settings";
      return;
    }
    const session = source, settings = mail;
    const files = [], done = new Set();
    let bytes = 0;
    busy = true;
    stopping = false;
    for (const book of queue) book.status = "";
    sync();
    try {
      for (const [i,book] of queue.entries()) {
        if (stopping || session !== source || (send && settings !== mail)) break;
        report((send ? t("发送中","Sending") : t("下载中","Downloading")) + " · " + (i+1) + " / " + queue.length);
        book.downloadHost = null;
        book.status = "处理中…";
        book.failed = false;
        renderCart();
        try {
          if (![session.origin,...(session.backupOrigins || [])].includes(book.origin)) {
            throw Error(t("书源已变更，请重新搜索。","Source changed. Search again."));
          }
          const selection = {source:{...session,origin:book.origin},token:book.token};
          if (send) {
            await trackDelivery(book.title,false,() => postJSON("/api/send-book",{...selection,mail:settings}));
          } else {
            const response = await postJSON("/api/file",selection);
            const blob = await response.blob();
            const name = book.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").slice(0,70);
            files.push({name:(i+1)+" - "+name+"."+book.format,blob});
            bytes += blob.size;
          }
          book.status = send ? "已提交" : "已下载";
          done.add(book);
          if (send) {
            // A reload or interruption must not requeue earlier accepted messages.
            cart = cart.filter(item => item !== book);
            saveCart();
          }
          // Keep one archive bounded on mobile. Remaining items stay queued.
          if (bytes >= 80*1024*1024) break;
        } catch (err) {
          book.failed = true;
          book.status = err.message;
          if (err.downloadHost) {
            book.downloadHost = err.downloadHost;
            book.retrySend = send;
            break;
          }
          if (err.status === 429 || err.status === 401) break;
        }
      }
      if (files.length) saveFile(await makeArchive(files),"Kindle-books.zip");
      cart = cart.filter(book => !done.has(book));
      const summary = send ? t("邮件已提交","Emails submitted") : t("已打包","Archived");
      report(summary+" "+done.size+" / "+queue.length+(cart.length ? t("，其余留在待传清单。"," · Remaining items kept in queue.") : ""));
    } catch {
      report(t("打包失败，请分批下载。","Archive failed. Try smaller batches."),true);
    } finally {
      busy = false;
      saveCart();
      renderCart();
    }
  }
  $("batch-send").onclick = () => batch(true);
  $("batch-download").onclick = () => batch(false);
  $("batch-stop").onclick = () => { stopping = true; renderCart(); };
  function stopCamera() {
    scanId++;
    stream?.getTracks().forEach(track => track.stop());
    stream = $("list-video").srcObject = null;
    $("list-video").hidden = true;
    $("scan-list").textContent = "打开相机";
  }
  function pane(id) {
    stopCamera();
    note();
    for (const name of ["favorites","batch","share","import"]) {
      $(name+"-pane").hidden = name !== id;
    }
    $("favorites-tab").setAttribute("aria-pressed",String(id !== "batch"));
    $("batch-tab").setAttribute("aria-pressed",String(id === "batch"));
    $("share-list").hidden = $("import-list").hidden = id !== "favorites";
    if (id === "favorites") renderList();
    if (id === "batch") renderCart();
    if (id !== "share") cards = [];
    dialog.scrollTop = 0;
  }
  $("favorites-tab").onclick = () => pane("favorites");
  $("batch-tab").onclick = () => pane("batch");
  $("open-list").onclick = () => { nextPane = "favorites"; };
  $("cart-link").onclick = () => { nextPane = "batch"; };
  window.addEventListener("storage", event => {
    if (!event.key || event.key === listKey) { saved = read(listKey); sync(); renderList(); }
  });
  dialog.addEventListener("close",stopCamera);
  document.addEventListener("visibilitychange", () => { if (document.hidden && stream) stopCamera(); });
  function showCard(index) {
    page = index;
    const entries = cards[page];
    const matrix = qrcode(0,"M");
    matrix.addData(encodeList(entries));
    matrix.make();
    drawListCard($("list-card"),matrix,entries,page,cards.length,en());
    $("card-paging").hidden = cards.length < 2;
    $("card-paging").querySelector("span").textContent = (page+1)+" / "+cards.length;
    $("card-prev").disabled = page === 0;
    $("card-next").disabled = page === cards.length-1;
  }
  $("share-list").onclick = async () => {
    const id = scanId;
    try {
      await qrTools.library("qrcode");
      if (id !== scanId || !saved.length) return;
      cards = [];
      let group = [];
      for (const {title,author} of saved) {
        const entry = [title,author];
        if (group.length && encodeList([...group,entry]).length > 850) {
          cards.push(group);
          group = [];
        }
        group.push(entry);
      }
      cards.push(group);
      showCard(0);
      pane("share");
    } catch { note(t("无法生成分享卡，请刷新重试。","Cannot create card. Reload and retry."),true); }
  };
  $("card-prev").onclick = () => showCard(page-1);
  $("card-next").onclick = () => showCard(page+1);
  const cardFile = () => new Promise(resolve => {
    const name = "Reading-list-"+(page+1)+".png";
    $("list-card").toBlob(blob => resolve(new File([blob],name,{type:"image/png"})));
  });
  $("save-card").onclick = async () => { const file = await cardFile(); saveFile(file,file.name); };
  $("send-card").hidden = !navigator.canShare;
  $("send-card").onclick = async () => {
    try {
      const files = [await cardFile()];
      if (!navigator.canShare({files})) throw Error();
      await navigator.share({files});
    } catch (err) {
      if (err.name !== "AbortError") note(t("请保存图片后分享。","Save the image to share it."),true);
    }
  };
  function preview(value) {
    stopCamera();
    if (!value?.startsWith("KLIST1.") || value.length > 3100) throw Error();
    const bytes = Uint8Array.from(atob(value.slice(7)), c => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    if (!Array.isArray(data) || !data.length || data.length > 100) throw Error();
    if (!data.every(row => Array.isArray(row) && row.length === 2)) throw Error();
    const items = data.map(([title,author]) => ({title,author}));
    if (!items.every(valid)) throw Error();
    pending = items;
    $("import-preview").replaceChildren(...items.map(b => rowFor(b,false)));
    $("merge-list").hidden = false;
    note();
  }
  function resetImport() {
    pending = [];
    $("merge-list").hidden = true;
    $("import-preview").replaceChildren();
    note();
  }
  $("import-list").onclick = () => { resetImport(); pane("import"); };
  $("merge-list").onclick = () => {
    const merged = new Map(saved.map(b => [label(b),b]));
    for (const book of pending) merged.set(label(book),book);
    const count = merged.size - saved.length;
    if (persist([...merged.values()])) {
      pane("favorites");
      note(t("新增书目","Added")+" · "+count);
    }
  };
  const unreadable = () => note(t("未识别到书单，请使用完整的书单二维码。","Use a complete reading list QR code."),true);
  $("pick-list").onclick = () => { stopCamera(); $("list-image").click(); };
  $("list-image").onchange = async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    resetImport();
    const id = ++scanId;
    try {
      if (file.size > 12000000 || !file.type.startsWith("image/")) throw Error();
      await qrTools.library("jsQR");
      const image = await createImageBitmap(file);
      try {
        if (scanId === id) preview(qrTools.decode(image,image.width,image.height,1800));
      } finally { image.close(); }
    } catch { if (dialog.open && !$("import-pane").hidden) unreadable(); }
  };
  $("scan-list").onclick = async () => {
    if (stream) return stopCamera();
    resetImport();
    const id = ++scanId;
    const video = $("list-video");
    try {
      await qrTools.library("jsQR");
      if (id !== scanId) return;
      const camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280}},audio:false});
      if (id !== scanId || document.hidden) { camera.getTracks().forEach(track => track.stop()); return; }
      stream = video.srcObject = camera;
      video.hidden = false;
      $("scan-list").textContent = "停止扫码";
      await video.play();
      while (id === scanId && stream) {
        if (video.readyState >= 2) {
          const value = qrTools.decode(video,video.videoWidth,video.videoHeight,1280);
          if (value) {
            try { preview(value); } catch { unreadable(); }
            return;
          }
        }
        await new Promise(resolve => setTimeout(resolve,240));
      }
    } catch {
      if (scanId === id) {
        stopCamera();
        note(t("无法打开相机，请允许相机权限或导入二维码图片。","Allow camera access or import an image."),true);
      }
    }
  };
  sync();
  return {
    heart, markRow, open:() => pane(nextPane),
    clearCart() { stopping = true; cart = []; saveCart(); report(); }
  };
}

function encodeList(entries) {
  return "KLIST1."+btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(entries))));
}

// Keep artwork outside the square, including its four-module quiet zone.
function drawListCard(canvas, matrix, entries, page, total, en) {
  const ctx = canvas.getContext("2d");
  const ink = "#163e39";
  const rect = (color,x,y,w,h) => { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); };
  function line(value,y,font,color,max=870) {
    ctx.font = font;
    const chars = Array.from(value);
    while (chars.length && ctx.measureText(chars.join("")+"…").width > max) chars.pop();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.fillText(chars.join("")+(chars.length < Array.from(value).length ? "…" : ""),500,y);
  }
  rect("#f9f5e9",0,0,1000,1400);
  line("K I N D L E    /    B O O K S H E L F",79,"bold 24px sans-serif",ink);
  line(en ? "A reading list for you" : "想和你一起读的书",183,"bold 68px Georgia, Songti SC, serif",ink);
  line((en ? entries.length+" BOOKS" : "共 "+entries.length+" 本")+(total>1 ? "     ✦     "+(page+1)+" / "+total : ""),245,"bold 32px sans-serif","#a14f30");
  const n = matrix.getModuleCount();
  const scale = Math.floor(704/(n+8));
  const start = Math.round(500-n*scale/2);
  ctx.fillStyle = "white";
  ctx.beginPath();
  ctx.roundRect(142,294,716,716,28);
  ctx.fill();
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    if (matrix.isDark(y,x)) rect("#0d302e",start+x*scale,start+152+y*scale,scale,scale);
  }
  line(entries.slice(0,3).map(([title]) => en ? title : "《"+title+"》").join(en ? "  ·  " : " "),1080,"bold 37px Georgia, serif",ink);
  line(en ? "Open My list → Scan to import" : "打开「我的书单」 · 扫码导入",1140,"30px sans-serif","#48695d");
  ctx.fillStyle="#ed8059";
  ctx.beginPath();
  ctx.arc(690,1270,80,0,Math.PI*2);
  ctx.fill();
  ["#b9d2c4","#76a297","#326967",ink].forEach((color,i) => {
    ctx.beginPath();
    ctx.moveTo(0,1400);
    for (let x=0;x<=1000;x+=5) {
      ctx.lineTo(x,1240+i*43+45*Math.sin(x/175+i)+20*Math.sin(x/91-i)+4*Math.sin(x/6+i));
    }
    ctx.lineTo(1000,1400);
    ctx.fillStyle=color;
    ctx.fill();
  });
}

// ZIP store mode: EPUBs and PDFs are already compressed. Keep Blob parts intact.
async function makeArchive(files) {
  const parts = [], entries = [];
  const crcTable = Uint32Array.from({length:256}, (_,n) => {
    for (let bit=0;bit<8;bit++) n = (n>>>1) ^ (n&1 ? 0xedb88320 : 0);
    return n;
  });
  const u16 = n => new Uint8Array([n,n>>>8]);
  const u32 = n => new Uint8Array([n,n>>>8,n>>>16,n>>>24]);
  let offset = 0;
  for (const {name,blob} of files) {
    let crc = -1;
    for (let i=0;i<blob.size;i+=1048576) {
      const bytes = new Uint8Array(await blob.slice(i,i+1048576).arrayBuffer());
      for (const b of bytes) crc = (crc>>>8) ^ crcTable[(crc^b)&255];
    }
    const filename = new TextEncoder().encode(name);
    const fields = [u16(20),u16(0x800),u16(0),u16(0),u16(33),u32(~crc),u32(blob.size),u32(blob.size),u16(filename.length),u16(0)];
    parts.push(u32(0x04034b50),...fields,filename,blob);
    entries.push(u32(0x02014b50),u16(20),...fields,u16(0),u16(0),u16(0),u32(0),u32(offset),filename);
    offset += 30+filename.length+blob.size;
  }
  const directory = new Blob(entries);
  return new Blob([...parts,directory,u32(0x06054b50),u32(0),u16(files.length),u16(files.length),
    u32(directory.size),u32(offset),u16(0)],{type:"application/zip"});
}
