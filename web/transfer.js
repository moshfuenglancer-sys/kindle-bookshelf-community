"use strict";

// KBS1 uses a passphrase. KBS2 is portable and unencrypted.
const backupCodec = (() => {
  const encoder = new TextEncoder();
  const prefix = "KBS1:";
  async function derive(password, salt) {
    if (password.trim().length < 10 || password.length > 128) throw Error("请输入至少 10 位的迁移口令。");
    const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2", salt, iterations:600000, hash:"SHA-256"},
      base, {name:"AES-GCM",length:256}, false, ["encrypt","decrypt"]);
  }

  function validate(data) {
    const check = ok => { if (!ok) throw Error("配置格式不正确，未导入。"); };
    const text = (s, max) => typeof s === "string" && s.length && s.length <= max;
    const host = s => text(s,253) && /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/i.test(s);
    const origin = s => typeof s === "string" && s.startsWith("https://") && host(s.slice(8));
    const email = s => text(s,254) && /^[^@\s]+@[^@\s]+$/.test(s);
    const {source:s, credentials:c, mail:m} = data || {};
    const clean = {};
    check(s || m);
    if (s) {
      const {origin:url,userId,userKey,fileHosts=[],backupOrigins=[]} = s;
      check(origin(url) && text(userId,24) && /^\d+$/.test(userId) && text(userKey,1024) && /^[A-Za-z0-9._~%+:/=-]+$/.test(userKey));
      check(Array.isArray(fileHosts) && fileHosts.length <= 8 && fileHosts.every(host));
      check(Array.isArray(backupOrigins) && backupOrigins.length <= 5 && backupOrigins.every(origin));
      clean.source = {origin:url,userId,userKey,fileHosts,backupOrigins};
      clean.credentials = null;
      if (c) {
        check(email(c.email) && text(c.password,1024));
        clean.credentials = {email:c.email,password:c.password};
      }
    }
    if (m) {
      const {recipient,host:server,user,password,security,sender=""} = m;
      check(email(recipient) && /@kindle\.com$/i.test(recipient) && host(server) && email(user));
      check(text(password,512) && ["ssl","starttls"].includes(security) && (sender === "" || email(sender)));
      clean.mail = {recipient,host:server,user,password,security,sender};
    }
    return clean;
  }

  async function encrypt(data,password) {
    const bytes = crypto.getRandomValues(new Uint8Array(28));
    const key = await derive(password, bytes.slice(0,16));
    const raw = encoder.encode(JSON.stringify(validate(data)));
    const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv:bytes.slice(16)}, key, raw);
    return prefix + btoa(String.fromCharCode(...bytes,...new Uint8Array(cipher)));
  }

  async function decrypt(value,password) {
    if (value.length > 65536 || !value.startsWith(prefix)) throw Error("未识别到书架配置，请选择导出的文件或二维码。");
    let data;
    try {
      const bytes = Uint8Array.from(atob(value.slice(prefix.length)), c => c.charCodeAt(0));
      const key = await derive(password,bytes.slice(0,16));
      const raw = await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(16,28)},key,bytes.slice(28));
      data = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      throw Error("迁移口令不匹配或配置已损坏，原设置未变。");
    }
    return validate(data);
  }
  // The checksum detects accidental damage only. Always preview before saving.
  async function checksum(raw) {
    const digest = await crypto.subtle.digest("SHA-256", raw);
    return btoa(String.fromCharCode(...new Uint8Array(digest)));
  }
  async function pack(data,password="") {
    if (password) return encrypt(data,password);
    const raw = encoder.encode(JSON.stringify(validate(data)));
    return "KBS2:" + await checksum(raw) + ":" + btoa(String.fromCharCode(...raw));
  }
  async function unpack(value,password="") {
    if (value.startsWith(prefix)) return decrypt(value,password);
    if (value.length > 65536 || !value.startsWith("KBS2:")) throw Error("未识别到书架配置。");
    try {
      const [,hash,body,...extra] = value.split(":");
      const raw = Uint8Array.from(atob(body), c=>c.charCodeAt(0));
      if (extra.length || hash !== await checksum(raw)) throw Error();
      return validate(JSON.parse(new TextDecoder().decode(raw)));
    } catch { throw Error("配置格式错误或文件已损坏，原设置未变。"); }
  }
  return {encrypt,decrypt,pack,unpack};
})();

function qrHelpers() {
  const scripts = new Map();
  function library(name) {
    if (!scripts.has(name)) scripts.set(name,new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = "/" + name + ".js";
      script.onload = resolve;
      script.onerror = () => { scripts.delete(name); reject(Error("二维码组件未加载，请刷新重试。")); };
      document.head.append(script);
    }));
    return scripts.get(name);
  }
  const frame = document.createElement("canvas");
  const ctx = frame.getContext("2d",{willReadFrequently:true});
  function decode(media,w,h,limit) {
    const ratio = Math.min(1,limit/Math.max(w,h));
    frame.width = Math.round(w*ratio);
    frame.height = Math.round(h*ratio);
    ctx.drawImage(media,0,0,frame.width,frame.height);
    const pixels = ctx.getImageData(0,0,frame.width,frame.height);
    frame.width = 0;
    return jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:"dontInvert"})?.data;
  }
  return {library,decode};
}

const qrTools = typeof document === "undefined" ? null : qrHelpers();

if (typeof module !== "undefined") module.exports = backupCodec;
else setupTransfer();

function setupTransfer() {
  const {library,decode} = qrTools;
  const key = element("transfer-key"), file = element("backup-input");
  const options = element("transfer-options"), unlock = element("unlock-backup");
  let locked;
  const video = element("scan-preview"), scan = element("scan-qr"), code = element("backup-code");
  const confirm = element("transfer-confirm"), output = element("qr-output");
  const status = (msg="", problem=false) => showMessage(element("transfer-state"),msg,problem);
  let pending, generation=0, timeout, timer, stream;
  function stopScan() {
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
    stream = video.srcObject = null;
    video.hidden = true;
    scan.textContent = "扫码导入";
  }
  function hideCode() {
    clearTimeout(timeout);
    code.width = 0;
    const restoreFocus = !output.hidden && element("settings").open;
    output.hidden = true;
    element("transfer-tools").hidden = false;
    if (restoreFocus) element("backup-qr").focus();
  }
  function reset(clearKey=true) {
    generation++;
    stopScan();
    hideCode();
    pending = null;
    confirm.hidden = true;
    element("transfer-summary").textContent = "";
    status();
    locked = null;
    unlock.hidden = true;
    if (clearKey) {
      key.value = "";
      options.open = false;
    }
  }
  element("settings").addEventListener("close",()=>reset());
  element("transfer-panel").addEventListener("leave",()=>reset());
  window.addEventListener("pagehide",()=>reset());
  document.addEventListener("visibilitychange",()=>{if (document.hidden && stream) reset();});
  key.oninput = () => { if (!locked) reset(false); };
  options.ontoggle = () => {
    if (!options.open) {
      key.value = "";
      if (locked) reset();
    }
  };
  unlock.onclick = () => {
    if (locked) preview(locked,generation,key.value).catch(error=>status(error.message,true));
  };
  element("cancel-transfer").onclick = () => reset();
  element("hide-qr").onclick = () => reset();

  function run(task) {
    reset(false);
    const id = generation;
    if (!window.isSecureContext || !crypto.subtle) return status("请通过 HTTPS 或本机地址使用配置迁移。",true);

    status("正在处理…");
    task(id,options.open ? key.value : "").catch(error=>{
      if (id !== generation) return;
      stopScan();
      status(error.message || "配置处理失败，请重试。",true);
    });
  }
  async function backup(id,password,qr) {
    const data = {source:load("source"),mail:load("mail"),credentials:load("credentials")};
    if (!data.source && !data.mail) throw Error("尚无已保存的书源或邮件配置。");
    if (options.open && !password) throw Error("请填写口令，或收起加密选项后免口令导出。");
    const payload = await backupCodec.pack(data,password);
    if (id !== generation) return;
    if (qr) {
      await library("qrcode");
      if (id !== generation) return;
      const matrix = qrcode(0,"M");
      matrix.addData(payload);
      try { matrix.make(); } catch { throw Error("配置超出二维码容量，请改用导出文件。"); }
      const n = matrix.getModuleCount();
      code.width = code.height = (n+8)*6;
      const ctx = code.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0,0,code.width,code.height);
      ctx.fillStyle = "black";
      for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
        if (matrix.isDark(y,x)) ctx.fillRect((x+4)*6,(y+4)*6,6,6);
      }
      element("transfer-tools").hidden = true;
      output.hidden = false;
      timeout = setTimeout(()=>reset(),120000);
      status();
      element("transfer-panel").scrollTop = 0;
      element("hide-qr").focus({preventScroll:true});
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([payload],{type:"application/octet-stream"}));
      a.download = "kindle-settings.kbs";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      status(password ? "已生成加密配置文件。" : "已生成未加密配置文件，请在迁移后删除。");
    }
  }
  element("backup-file").onclick = () => run((id,pw)=>backup(id,pw,false));
  element("backup-qr").onclick = () => run((id,pw)=>backup(id,pw,true));

  async function preview(value,id,password) {
    stopScan();
    if (value.startsWith("KBS1:")) {
      locked = value;
      options.open = true;
      unlock.hidden = false;
      if (!password) {
        status("这份备份已加密，请输入原口令并解锁。");
        key.focus();
        return;
      }
    }
    status("正在读取配置…");
    const result = await backupCodec.unpack(value,password);
    if (id !== generation) return;
    locked = null;
    unlock.hidden = true;
    const lines = ["将覆盖以下配置，未列出的设置保持不变。请核实所有地址。"];
    const {source:s,mail:m,credentials:c} = result;
    if (s) {
      lines.push("书源 " + s.origin, "账号 " + (c?.email || s.userId));
      if (s.backupOrigins.length) lines.push("备用 " + s.backupOrigins.join("、"));
      if (s.fileHosts.length) lines.push("下载 " + s.fileHosts.join("、"));
    }
    if (m) lines.push("发件 " + m.user + " · " + m.host, "Kindle " + m.recipient);
    pending = result;
    element("transfer-summary").textContent = lines.join("\n");
    status();
    confirm.hidden = false;
    confirm.scrollIntoView({block:"nearest"});
  }
  element("apply-transfer").onclick = () => {
    if (!pending) return;
    const original = Object.keys(pending).map(k=>[k,load(k)]);
    try {
      for (const [k,v] of Object.entries(pending)) save(k,v);
    } catch {
      for (const [k,v] of original.reverse()) save(k,v);
      return status("保存失败，请检查浏览器存储权限。",true);
    }
    reset();
    location.reload();
  };

  element("restore-file").onclick = () => run(async()=>{status();file.click();});
  file.onchange = () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    run(async(id,pw)=>{
      if (f.type.startsWith("image/")) {
        if (f.size > 12000000) throw Error("请使用小于 12 MB 的二维码图片。");
        await library("jsQR");
        const image = await createImageBitmap(f);
        try {
          if (id !== generation) return;
          const value = decode(image,image.width,image.height,1800);
          if (!value) throw Error("未识别到二维码，请裁剪图片后重试。");
          await preview(value,id,pw);
        } finally { image.close(); }
      } else {
        if (f.size > 65536) throw Error("配置文件过大。");
        const value = await f.text();
        if (id === generation) await preview(value.trim(),id,pw);
      }
    });
  };
  scan.onclick = () => {
    if (stream) return reset(false);
    run(async(id,pw)=>{
      await library("jsQR");
      if (generation !== id) return;
      let camera;
      try {
        camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280}},audio:false});
      } catch { throw Error("无法打开相机，请允许相机权限或导入二维码图片。"); }
      if (id !== generation || document.hidden) { camera.getTracks().forEach(track=>track.stop()); return; }
      stream = video.srcObject = camera;
      scan.textContent = "停止扫码";
      video.hidden = false;
      await video.play();
      if (generation !== id) return;
      status("请将完整二维码对准镜头。");
      video.scrollIntoView({block:"nearest"});
      while (generation === id && stream) {
        if (video.readyState >= 2) {
          const value = decode(video,video.videoWidth,video.videoHeight,1280);
          if (value) return preview(value,id,pw);
        }
        await new Promise(resolve=>{ timer=setTimeout(resolve,220); });
      }
    });
  };
}
