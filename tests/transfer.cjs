const assert = require("node:assert/strict");
global.crypto = require("node:crypto").webcrypto;
const codec = require("../web/transfer.js");
const qr = require("../web/qrcode.js");
const read = require("../web/jsQR.js");

(async () => {
  const password = "迁移测试口令-2026";
  const data = {
    source:{origin:"https://books.example.com",userId:"1234",userKey:"a".repeat(64),
        fileHosts:["cdn.example.com"],backupOrigins:["https://backup.example.com"]},
    credentials:{email:"test@example.com",password:"example-password"},
    mail:{user:"test@example.com",password:"sample-code",host:"smtp.example.com",
        security:"ssl",sender:"",recipient:"sample@kindle.com"}
  };
  const sealed = await codec.encrypt(data,password);
  assert(!sealed.includes("example"));
  assert.deepEqual(await codec.decrypt(sealed,password),data);
  await assert.rejects(codec.decrypt(sealed,"wrong password"));
  await assert.rejects(codec.decrypt(sealed.slice(0,-8)+"AAAA",password));
  await assert.rejects(codec.encrypt({source:{...data.source,origin:"http://localhost"}},password));
  const portable = await codec.pack(data);
  assert.deepEqual(await codec.unpack(portable),data);
  await assert.rejects(codec.unpack(portable.slice(0,-8)+"AAAA"));
  for (const payload of [portable,sealed]) {
  const code = qr(0,"M");
  code.addData(payload);
  code.make();
  const size = (code.getModuleCount()+8)*4;
  const pixels = new Uint8ClampedArray(size*size*4).fill(255);
  for(let y=16;y<size-16;y++) for(let x=16;x<size-16;x++){
    if (code.isDark((y>>2)-4,(x>>2)-4)) pixels.fill(0,(y*size+x)*4,(y*size+x)*4+3);
  }
  const scan = read(pixels,size,size,{inversionAttempts:"dontInvert"});
  assert.equal(scan.data,payload);
  assert.deepEqual(await codec.unpack(scan.data,payload === sealed ? password : ""),data);
  }
  console.log("Encrypted backup, wrong password, tamper, host validation and QR roundtrip passed");
})().catch(e=>{console.error(e);process.exitCode=1});
