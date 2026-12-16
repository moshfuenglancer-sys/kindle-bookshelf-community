"use strict";

const element = (id) => document.getElementById(id);
const searchForm = element("search-form");
const searchMessage = element("search-message");
const books = element("books");
const pages = element("pages");
const uploadButton = element("upload-button");
const requestHeader = { "X-Bookshelf-Request": "1" };
const sourceForm = element("source-form");
const mailForm = element("mail-form");
const maxMailBytes = 18 * 1024 * 1024;
const storageKeys = { source: "kindle-bookshelf.source.v2", mail: "kindle-bookshelf.mail.v2", credentials: "kindle-bookshelf.credentials.v1" };
let source = load("source");
let mail = load("mail");
let activeSearch = null;
let searchRequest = null;

const tabButtons = document.querySelectorAll("[data-tab]");
function selectTab(id) {
  if (id !== "transfer-panel") element("transfer-panel").dispatchEvent(new Event("leave"));
  for (const button of tabButtons) {
    const active = button.dataset.tab === id;
    button.setAttribute("aria-pressed", String(active));
    const panel = element(button.dataset.tab);
    panel.hidden = !active;
    if (active) panel.scrollTop = 0;
  }
}
for (const button of tabButtons) button.onclick = () => selectTab(button.dataset.tab);
selectTab("source-panel");

// One key per attempt keeps parallel tabs from overwriting each other's sends.
const deliveryPrefix = "kindle-bookshelf.delivery.v1.";
const activeDeliveries = new Set();
let deliveryStorageError = false;

function deliveryKeys() {
  return Object.keys(localStorage).filter(key => key.startsWith(deliveryPrefix)).sort().reverse();
}

function renderDeliveries() {
  const list = element("delivery-list");
  list.replaceChildren();
  try {
    for (const key of deliveryKeys().slice(0, 200)) {
      let item;
      try { item = JSON.parse(localStorage.getItem(key)); } catch { continue; }
      if (!item || typeof item.title !== "string" || !Number.isFinite(item.time)) continue;
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.translate = false;
      title.textContent = item.title;
      const badge = document.createElement("span");
      badge.dataset.state = activeDeliveries.has(key) ? "sending" : item.state;
      badge.textContent = ({sending:"发送中", accepted:"已提交", failed:"发送失败"})[badge.dataset.state] || "结果未知";
      const meta = document.createElement("small");
      const date = new Date(item.time).toLocaleString(document.documentElement.lang, {dateStyle:"medium", timeStyle:"short"});
      meta.append(item.local ? "本地文件" : "Z-Library", " · " + date);
      row.append(title, badge, meta);
      list.append(row);
    }
  } catch { deliveryStorageError = true; }
  element("delivery-empty").hidden = list.childElementCount > 0 && !deliveryStorageError;
  element("delivery-empty").textContent = deliveryStorageError ? "无法访问浏览器存储，传书记录不可用。" : "暂无传书记录";
  element("delivery-clear").hidden = !list.childElementCount;
}

element("delivery-clear").onclick = () => {
  if (!confirm(document.documentElement.lang === "en" ? "Clear send history in this browser?" : "清空此浏览器的全部传书记录？")) return;
  try { deliveryKeys().forEach(key => localStorage.removeItem(key)); }
  catch { deliveryStorageError = true; }
  renderDeliveries();
};
window.addEventListener("storage", event => {
  if (element("deliveries").open && (!event.key || event.key.startsWith(deliveryPrefix))) renderDeliveries();
});

async function trackDelivery(title, local, submit) {
  const item = { title, local, time: Date.now(), state: "unknown" };
  const key = deliveryPrefix + item.time + "." + Math.random().toString(36).slice(2);
  // Persist an unconfirmed result first in case the tab closes during submission.
  try {
    localStorage.setItem(key, JSON.stringify(item));
    deliveryKeys().slice(200).forEach(old => localStorage.removeItem(old));
    activeDeliveries.add(key);
  } catch { deliveryStorageError = true; }
  try {
    const response = await submit();
    if ((await response.json()).accepted !== true) throw new Error("尚未确认邮件已提交。请检查发件邮箱是否收到退信，再决定是否重试。");
    item.state = "accepted";
  } catch (error) {
    if (error.status && error.status !== 504 && error.code !== "smtp_unconfirmed" &&
        (error.status < 500 || error.fromBookshelf)) item.state = "failed";
    throw error;
  } finally {
    activeDeliveries.delete(key);
    try {
      if (localStorage.getItem(key) !== null) localStorage.setItem(key, JSON.stringify(item));
    } catch { deliveryStorageError = true; }
    if (element("deliveries").open) renderDeliveries();
  }
}

const collection = setupCollection();

function showView() {
  for (const dialog of document.querySelectorAll("dialog[open]")) {
    if (location.hash !== "#" + dialog.id) dialog.close();
  }
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDialogElement && target.querySelector(".close") && !target.open) {
    if (target.id === "deliveries") renderDeliveries();
    if (target.id === "collection") collection.open();
    target.showModal();
    target.scrollTop = 0;
  }
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    if (!dialog.open && location.hash === "#" + dialog.id) history.replaceState(null, "", "#search");
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
}
document.querySelector("[data-mail]").onclick = () => selectTab("mail-panel");
window.addEventListener("hashchange", showView);
showView();

const fileInput = element("local-file");
const drop = element("drop");
const promptText = element("filename").textContent;
function updateFile(clearStatus = true) {
  const file = fileInput.files[0];
  element("filename").textContent = file ? file.name : promptText;
  const invalid = file && (!/\.(epub|pdf)$/i.test(file.name) || file.size > maxMailBytes);
  uploadButton.disabled = !mail || !window.isSecureContext || !file || invalid || fileInput.disabled;
  if (clearStatus && !fileInput.disabled) showMessage(element("upload-status"), invalid ? "请选择不超过 18 MiB 的 EPUB 或 PDF 文件。" : "", true);
}
fileInput.onchange = updateFile;
drop.ondragover = (event) => { event.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  if (fileInput.disabled) return;
  if (event.dataTransfer.files.length !== 1) {
    fileInput.value = "";
    updateFile();
    showMessage(element("upload-status"), "请一次选择一本书。", true);
    return;
  }
  fileInput.files = event.dataTransfer.files;
  updateFile();
};

const results = document.querySelector(".results");
function findBook(title) {
  element("query").value = title;
  searchForm.requestSubmit();
}
let historyItems = [];
function showRecent() {
  const recent = element("recent");
  recent.textContent = historyItems.length ? "最近搜索" : "试试搜索";
  const suggestions = document.documentElement.lang === "en"
    ? ["Dune", "Orwell", "Sapiens", "Emma"] : ["三体", "余华", "百年孤独", "人类简史"];
  const words = historyItems.length ? historyItems : suggestions;
  for (const title of words) {
    const button = document.createElement("button");
    button.textContent = title;
    button.translate = false;
    button.onclick = () => findBook(title);
    recent.append(button);
  }
  if (historyItems.length) {
    const clear = document.createElement("button");
    clear.textContent = "清空";
    clear.onclick = () => { historyItems = []; showRecent(); };
    recent.append(clear);
  }
}
showRecent();

const subjectDialog = element("subject");
let subjectRequest;
subjectDialog.addEventListener("close", () => subjectRequest?.abort());

function excerpt(target, text, limit) {
  const chars = Array.from(text.trim());
  const body = document.createElement("span");
  target.replaceChildren(body);
  if (chars.length <= limit) {
    body.textContent = text;
    return;
  }
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "more";
  function fold(expanded) {
    body.textContent = expanded ? text : chars.slice(0, limit).join("").trimEnd() + "…";
    toggle.textContent = expanded ? "收起" : "展开";
    toggle.setAttribute("aria-expanded", String(expanded));
  }
  toggle.onclick = () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    fold(open);
    if (!open && target.getBoundingClientRect().top < 90) target.scrollIntoView({block:"center"});
  };
  fold(false);
  target.append(toggle);
}

function pageControls(current, total, change, label, hasNext = current < total) {
  const box = document.createElement("div");
  box.className = "page-controls";
  const button = (text, disabled, target) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.disabled = disabled;
    b.onclick = () => change(target);
    return b;
  };
  const input = document.createElement("input");
  input.type = "number";
  input.inputMode = "numeric";
  input.min = 1;
  if (total) input.max = total;
  input.value = current;
  input.setAttribute("aria-label", label + "页码");
  function jump() {
    const n = input.valueAsNumber;
    input.value = current;
    if (Number.isInteger(n) && n > 0 && (!total || n <= total) && n !== current) change(n);
  }
  input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); input.blur(); } };
  input.onchange = jump;
  input.onfocus = () => input.select();
  box.append(button("上一页", current === 1, current-1), input,
             total ? " / " + total : " 页", button("下一页", !hasNext, current+1));
  return box;
}

async function openSubject(book, card) {
  subjectRequest?.abort();
  const request = subjectRequest = new AbortController();
  const cover = element("subject-cover");
  const summary = element("subject-summary");
  const comments = element("subject-comments");
  const rating = element("subject-rating");
  const link = element("subject-link");
  const url = "https://book.douban.com/subject/" + book.subject + "/";
  link.href = url;
  link.hidden = !book.subject;
  cover.replaceChildren(card.querySelector(".chart-cover, svg").cloneNode(true));
  element("subject-heart").replaceChildren(collection.heart(book));
  element("subject-name").textContent = book.title;
  element("subject-author").textContent = book.author;
  rating.textContent = book.rating ? "★ " + book.rating + "  豆瓣评分" : "";
  summary.textContent = "正在加载豆瓣简介…";
  comments.replaceChildren();
  const pager = element("review-pager");
  const title = element("douban-review-title");
  title.textContent = "豆瓣短评";
  pager.replaceChildren();
  element("subject-search").onclick = () => {
    subjectDialog.close();
    findBook(book.title);
  };
  subjectDialog.showModal();
  element("subject-scroll").scrollTop = 0;
  try {
    if (!book.subject) throw new Error("本书暂无豆瓣详情。");
    const data = await (await fetchChecked("/api/subject?id=" + encodeURIComponent(book.subject), {signal:request.signal})).json();
    if (request.signal.aborted) return;
    if (data.cover) {
      const img = new Image();
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onload = () => { if (!request.signal.aborted) cover.replaceChildren(img); };
      img.src = "/api/cover?url=" + encodeURIComponent(data.cover);
    }
    if (!book.rank && data.rating) {
      const score = card.querySelector("small");
      score.classList.add("has-score");
      score.textContent = "★ " + data.rating + (book.year ? " · " + book.year : "");
    }
    if (data.rating) rating.textContent = "★ " + data.rating + "  豆瓣评分" + (data.votes ? " · " + data.votes + " 人评价" : "");
    excerpt(summary, data.description || "豆瓣暂未提供内容简介。", 150);
    function renderComments(rows) {
      comments.replaceChildren();
      if (!rows.length) comments.textContent = "暂无公开短评。";
      for (const comment of rows) {
        const item = document.createElement("article");
        item.className = "comment";
        const who = document.createElement("strong");
        who.textContent = comment.author || "豆瓣读者";
        const date = document.createElement("small");
        date.textContent = comment.date;
        const content = document.createElement("p");
        excerpt(content, comment.text, 100);
        item.append(who);
        if (comment.rating) {
          const stars = document.createElement("span");
          stars.className = "review-stars";
          stars.setAttribute("role", "img");
          stars.title = "读者评分 " + comment.rating + " / 5";
          stars.setAttribute("aria-label", stars.title);
          stars.textContent = "★".repeat(comment.rating) + "☆".repeat(5 - comment.rating);
          item.append(stars);
        }
        item.append(date, content);
        comments.append(item);
      }
    }
    const batches = new Map();
    let sequence = 0;
    async function showReviews(page, initial = false) {
      const serial = ++sequence;
      const batch = Math.ceil(page / 5);
      const offset = ((page - 1) % 5) * 4;
      const old = pager.querySelector(".review-note");
      old?.remove();
      const note = document.createElement("div");
      note.className = "review-note";
      note.textContent = "正在加载短评…";
      pager.append(note);
      if (!initial) title.scrollIntoView({block:"start"});
      try {
        if (!batches.has(batch)) {
          const res = await fetchChecked("/api/short-reviews?" + new URLSearchParams({id:book.subject,page:batch}), {signal:request.signal});
          batches.set(batch, await res.json());
        }
        if (request.signal.aborted || serial !== sequence) return;
        const result = batches.get(batch);
        const rows = result.comments.slice(offset, offset + 4);
        if (!rows.length && page > 1) throw new Error("该页没有公开短评。");
        const total = result.total;
        title.textContent = "豆瓣短评" + (total ? " · " + total + " 条" : "");
        const more = offset + 4 < result.comments.length || result.next;
        const pages = total ? Math.ceil(total/4) : null;
        pager.replaceChildren();
        renderComments(rows);
        if (page > 1 || more) {
          pager.append(pageControls(page, pages, showReviews, "短评", more));
        }
        if (!initial) title.scrollIntoView({block:"start"});
      } catch (err) {
        if (request.signal.aborted || serial !== sequence) return;
        note.textContent = err.status === 403 ? "豆瓣限制了第 " + page + " 页的访问。" : "第 " + page + " 页短评暂不可用。";
        const retry = document.createElement("button");
        retry.className = "more";
        retry.textContent = "重试";
        retry.onclick = () => showReviews(page);
        const link = document.createElement("a");
        link.href = url + "comments/?start=" + (batch-1)*20;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "去豆瓣查看 ↗";
        if (err.status !== 403) note.append(retry);
        note.append(link);
      }
    }
    renderComments(data.comments.slice(0,4));
    showReviews(1, true);
  } catch (error) {
    if (request.signal.aborted) return;
    summary.textContent = error.message;
    comments.textContent = "短评暂不可用。";
  }
}

function addBookIntro(row, book, bookSource) {
  const intro = row.querySelector(".book-intro");
  const read = row.querySelector(".read-link");
  read.onclick = async () => {
    const status = row.querySelector(".book-status");
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.title = document.title;
      tab.document.body.textContent = book.title + "…";
    }
    read.disabled = true;
    read.textContent = "打开中…";
    try {
      const response = await postJSON("/api/read", { source: bookSource, token: book.token });
      const {url} = await response.json();
      if (!tab) window.location.assign(url);
      else if (!tab.closed) tab.location.replace(url);
    } catch (error) {
      tab?.close();
      showMessage(status, error.message, true);
      const link = document.createElement("a");
      link.href = new URL(book.bookPath, bookSource.origin).href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = " 查看书源页面 ↗";
      status.append(link);
    } finally {
      read.disabled = false;
      read.textContent = "在线阅读 ↗";
    }
  };
  if (book.description) {
    excerpt(intro, book.description, 90);
    return;
  }
  const load = document.createElement("button");
  load.className = "more";
  load.textContent = "查看简介";
  intro.append(load);
  load.onclick = async () => {
    load.disabled = true;
    load.textContent = "加载中…";
    try {
      const response = await postJSON("/api/details", {source: bookSource, token: book.token});
      const data = await response.json();
      excerpt(intro, data.description || "该版本暂无简介", 90);
    } catch {
      load.disabled = false;
      load.textContent = "简介加载失败，重试";
    }
  };
}

function backHome() {
  clearSearch();
  element("query").value = "";
  element("format").value = "";
  window.scrollTo(0,0);
}
element("home").onclick = backHome;
document.querySelector(".brand").onclick = backHome;
function load(key) {
  try {
    return JSON.parse(localStorage.getItem(storageKeys[key]));
  } catch {
    return null;
  }
}

function save(key, value) {
  if (value === null) {
    localStorage.removeItem(storageKeys[key]);
  } else {
    localStorage.setItem(storageKeys[key], JSON.stringify(value));
  }
}

function showMessage(target, text, problem = false) {
  target.textContent = text;
  target.hidden = !text;
  target.classList.toggle("problem", problem);
}

async function fetchChecked(url, options) {
  const response = await fetch(url, options);
  if (response.ok) return response;
  const result = await response.json().catch(() => ({}));
  const error = new Error(result.error || "请求失败，请稍后重试。");
  error.code = result.code;
  if (error.code === "download_host_required" && validFileHost(result.downloadHost)) {
    error.downloadHost = result.downloadHost;
  }
  error.status = response.status;
  error.fromBookshelf = Boolean(result.error);
  throw error;
}

function postJSON(url, body, signal) {
  return fetchChecked(url, {
    method: "POST", headers: { ...requestHeader, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal,
  });
}

function renderSettings() {
  const secure = window.isSecureContext;
  for (const id of ["login-button", "save-mail"]) element(id).disabled = !secure;
  element("logout-button").hidden = !source;
  element("source-credentials").hidden = !!source;
  for (const id of ["source-email", "source-password"]) element(id).required = !source;
  element("login-button").hidden = !!source;
  element("switch-source").hidden = !source;
  element("switch-source").disabled = !secure;
  element("file-host-settings").hidden = !source;
  element("clear-mail").hidden = !mail;
  element("need-mail").hidden = !!mail;
  updateFile();
  showMessage(element("source-state"), source ? "本浏览器已保存 Z-Library 登录会话。" : "请先登录，再试搜索书籍。");
  showMessage(element("mail-state"), mail ? "此浏览器已保存邮件设置。发送时会验证邮箱连接。" : "填写并保存后即可发送到 Kindle。");
  if (!secure) {
    showMessage(element("source-state"), "输入账号前，请用 localhost 或 HTTPS 打开页面。", true);
    showMessage(element("mail-state"), "输入邮箱授权码前，请用 localhost 或 HTTPS 打开页面。", true);
  }
  for (const button of books.querySelectorAll(".send")) {
    button.disabled = !mail || !secure || button.dataset.busy === "true" || button.dataset.sent === "true";
  }
}

function saveFile(file, filename) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function sendFile(file, name) {
  if (!mail || !window.isSecureContext) throw new Error("请先保存 Kindle 邮件设置。");
  if (file.size > maxMailBytes) {
    throw new Error("文件超过本站的邮件附件上限，请下载后使用亚马逊网页上传。");
  }
  return fetchChecked("/api/send?" + new URLSearchParams({ name }), {
    method: "POST",
    headers: { ...requestHeader, "X-Bookshelf-Mail": encodeURIComponent(JSON.stringify(mail)) },
    body: file,
  });
}

const sort = element("sort");
function orderResults() {
  const key = sort.value;
  const rows = Array.from(books.children);
  rows.sort((a,b) => Number(b.dataset[key]) - Number(a.dataset[key]) || a.dataset.index - b.dataset.index);
  // Keep existing nodes, including comments, file cache and send state.
  books.append(...rows);
}
sort.onchange = orderResults;

function renderRating(target, value) {
  if (!value) {
    target.textContent = "暂无评分";
    return;
  }
  const score = document.createElement("strong");
  score.textContent = (value * 2).toFixed(1);
  const description = `Z-Library 评分 ${value} / 5，折合 ${score.textContent} / 10`;
  target.title = description;
  const stars = document.createElement("span");
  stars.className = "stars";
  stars.setAttribute("role", "img");
  stars.setAttribute("aria-label", description);
  for (let i = 0; i < 5; i++) {
    const star = document.createElement("span");
    star.textContent = "★";
    const fill = document.createElement("span");
    fill.textContent = "★";
    fill.style.width = Math.max(0, Math.min(1, value - i)) * 100 + "%";
    star.append(fill);
    stars.append(star);
  }
  target.append(score, stars);
}

const reviewDialog = element("reviews");
const reviewBody = element("review-body");
const reviewNav = element("review-nav");
let reviewRequest;
reviewDialog.addEventListener("close", () => {
  reviewRequest?.abort();
  reviewBody.replaceChildren();
});

function reviewPage(items, page) {
  const perPage = 3;
  const count = Math.ceil(items.length / perPage);
  reviewBody.replaceChildren();
  if (!count) reviewBody.textContent = "这本书还没有评论。";
  for (const comment of items.slice(page * perPage, (page + 1) * perPage)) {
    const item = document.createElement("article");
    item.className = "comment";
    const author = document.createElement("strong");
    author.textContent = comment.author || "匿名读者";
    const date = document.createElement("small");
    date.textContent = comment.date;
    const text = document.createElement("p");
    text.textContent = comment.text;
    item.append(author, date, text);
    reviewBody.append(item);
  }
  reviewNav.hidden = count < 2;
  element("review-count").textContent = `${page + 1} / ${count}`;
  element("older").disabled = page + 1 >= count;
  element("newer").disabled = page === 0;
  element("older").onclick = () => reviewPage(items, page + 1);
  element("newer").onclick = () => reviewPage(items, page - 1);
  reviewBody.scrollTop = 0;
}

function setupReviews(button, book, bookSource) {
  let cached;
  button.onclick = async () => {
    reviewRequest?.abort();
    const request = new AbortController();
    reviewRequest = request;
    element("review-title").textContent = book.title;
    reviewNav.hidden = true;
    reviewBody.textContent = "正在加载评论…";
    reviewDialog.showModal();
    try {
      if (!cached) {
        const response = await postJSON("/api/comments", { source: bookSource, token: book.token }, request.signal);
        cached = (await response.json()).comments;
      }
      if (!request.signal.aborted) reviewPage(cached, 0);
    } catch (error) {
      if (!request.signal.aborted) reviewBody.textContent = "评论加载失败，请关闭后重试。" + error.message;
    }
  };
}

function renderBook(book, bookSource, index) {
  const row = element("book-template").content.firstElementChild.cloneNode(true);
  row.dataset.index = index;
  row.dataset.default = 0;
  row.dataset.rating = Number(book.rating) || 0;
  row.dataset.year = parseInt(book.year, 10) || 0;
  const edition = row.querySelector(".edition");
  const download = row.querySelector(".download");
  const send = row.querySelector(".send");
  const status = row.querySelector(".book-status");
  edition.classList.add(book.format);
  edition.textContent = book.format.toUpperCase();
  if (book.cover) {
    const image = new Image();
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.onload = () => edition.classList.add("loaded");
    image.onerror = () => image.remove();
    image.src = book.cover;
    edition.append(image);
  }
  const info = row.querySelector(".info");
  row.querySelector(".title").textContent = book.title;
  row.querySelector(".author").textContent = book.author;
  info.title = "展开或收起书名与作者";
  info.onclick = () => info.setAttribute("aria-expanded", String(info.getAttribute("aria-expanded") !== "true"));
  const format = document.createElement("b");
  format.textContent = book.format.toUpperCase();
  format.className = book.format;
  const language = ({Chinese:"中文", English:"英语", Japanese:"日语"})[book.language] || book.language;
  row.querySelector(".metadata").append(format, [language, book.year, book.size].filter(Boolean).join(" · "));
  renderRating(row.querySelector(".rating"), book.rating);
  send.disabled = !mail || !window.isSecureContext;
  collection.markRow(row, book, bookSource);
  addBookIntro(row, book, bookSource);
  setupReviews(row.querySelector(".comments-toggle"), book, bookSource);

  let cachedFile;
  let filename = `book.${book.format}`;
  async function act(shouldSend) {
    download.disabled = true;
    send.disabled = true;
    send.dataset.busy = "true";
    showMessage(status, shouldSend ? "正在获取书籍并发送邮件…" : "正在获取文件…");
    try {
      const selection = {
        source: { ...bookSource, fileHosts: source?.fileHosts || bookSource.fileHosts || [] },
        token: book.token,
      };
      if (shouldSend) {
        if (!mail || !window.isSecureContext) throw new Error("请先保存 Kindle 邮件设置。");
        await trackDelivery(book.title, false, () => postJSON("/api/send-book", { ...selection, mail }));
        send.textContent = "已提交";
        send.dataset.sent = "true";
        showMessage(status, "发件服务器已接收邮件，等待亚马逊转换。请在联网的 Kindle 上同步书库。");
      } else {
        if (!cachedFile) {
          const response = await postJSON("/api/file", selection);
          const encoded = response.headers.get("Content-Disposition")?.split("UTF-8''")[1];
          if (encoded) filename = decodeURIComponent(encoded);
          cachedFile = await response.blob();
        }
        saveFile(cachedFile, filename);
        showMessage(status, "已发起浏览器下载。");
      }
    } catch (error) {
      showMessage(status, error.status === 413
        ? (shouldSend ? "书源文件过大，发送上限为 18 MiB。可尝试下载后通过亚马逊网页上传。" : "文件超过 50 MB 下载上限。")
        : error.message, true);
      if (error.downloadHost) {
        offerDownloadHost(status, error.downloadHost, shouldSend, () => act(shouldSend));
      }
    } finally {
      download.disabled = false;
      send.dataset.busy = "false";
      send.disabled = !mail || !window.isSecureContext || send.dataset.sent === "true";
    }
  }

  download.addEventListener("click", () => act(false));
  send.addEventListener("click", () => act(true));
  return row;
}

async function search(query, format, page, mode = "general") {
  results.hidden = false;
  sort.hidden = true;
  element("picks").hidden = true;
  if (!source || !window.isSecureContext) {
    selectTab("source-panel");
    location.hash = "settings";
    showMessage(searchMessage, "请先在顶部“设置”中登录 Z-Library。", true);
    return;
  }
  if (searchRequest) searchRequest.abort();
  historyItems = [query, ...historyItems.filter(item => item !== query)].slice(0, 4);
  showRecent();
  window.scrollTo(0,0);
  const controller = new AbortController();
  searchRequest = controller;
  activeSearch = { query, format, page, mode };
  element("result-count").textContent = "";
  pages.hidden = true;
  books.replaceChildren();
  showMessage(searchMessage, mode === "fulltext" ? "正在全文检索…" : "正在搜索 Z-Library…");
  try {
    let response;
    const originalSource = source;
    let resultSource = originalSource;
    let lastError;
    const backups = [...(originalSource.backupOrigins || [])];
    backups.sort((a,b) => Number(knownOrigins.includes(b)) - Number(knownOrigins.includes(a)));
    const origins = [originalSource.origin, ...backups];
    for (const origin of [...new Set(origins)]) {
      if (searchRequest !== controller || source !== originalSource) return;
      const candidate = origin === originalSource.origin ? originalSource : { ...originalSource, origin };
      if (origin !== originalSource.origin) showMessage(searchMessage, `正在尝试备用书源 ${origin}（${mode === "fulltext" ? "全文检索" : "通用搜索"}）…`);
      try {
        response = await postJSON("/api/search", { source: candidate, query, format, page, mode }, controller.signal);
        resultSource = candidate;
        break;
      } catch (error) {
        if (error.name === "AbortError") throw error;
        if (origin === originalSource.origin && error.code === "source_session_invalid") {
          const credentials = load("credentials");
          if (credentials?.email && credentials?.password) {
            showMessage(searchMessage, "登录会话已失效，正在重新登录…");
            try {
              const renewed = await (await postJSON("/api/login", { origin, ...credentials }, controller.signal)).json();
              renewed.fileHosts = originalSource.fileHosts || [];
              renewed.backupOrigins = originalSource.backupOrigins || [];
              response = await postJSON("/api/search", { source: renewed, query, format, page, mode }, controller.signal);
              if (searchRequest !== controller || source !== originalSource) return;
              save("source", renewed);
              source = renewed;
              resultSource = renewed;
              break;
            } catch (retryError) {
              if (retryError.name === "AbortError") throw retryError;
              error = retryError;
            }
          }
        }
        lastError = error;
        if (error.status === 429 || error.status === 400) throw error;
      }
    }
    if (!response && mode === "general" && lastError?.status >= 500 &&
        searchRequest === controller && source === originalSource) {
      return search(query, format, page, "fulltext");
    }
    if (!response) throw lastError || new Error("没有可用书源，请检查设置。");
    const result = await response.json();
    if (searchRequest !== controller) return;
    showMessage(searchMessage, result.books.length ? "" : "当前页没有匹配的 EPUB 或 PDF。试试简化书名或更改格式。");
    books.replaceChildren(...result.books.map((book, index) => renderBook(book, resultSource, index)));
    sort.hidden = result.books.length < 2;
    orderResults();
    element("result-count").textContent = `${mode === "fulltext" ? "全文检索 · " : ""}本页 ${result.books.length} 本 · ${new URL(resultSource.origin).hostname}`;
    pages.hidden = page === 1 && !result.hasMore;
    element("page-number").textContent = `第 ${page} 页`;
    element("previous").disabled = page === 1;
    element("next").disabled = !result.hasMore || page === 999;
  } catch (error) {
    if (searchRequest === controller && error.name !== "AbortError") {
      showMessage(searchMessage, error.message, true);
      if (mode === "fulltext" && error.status >= 500) {
        showMessage(searchMessage, "通用搜索和书架内的全文检索均未成功。" + error.message, true);
        const origin = new URL(source.origin);
        if (origin.protocol === "https:" && !origin.username && !origin.password && ![".", ".."].includes(query)) {
          const link = document.createElement("a");
          const params = new URLSearchParams({type: "phrase", page: String(page)});
          if (format) params.append("extensions[]", format);
          link.href = origin.origin + "/fulltext/" + encodeURIComponent(query) + "?" + params;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "在书源网页继续全文检索";
          searchMessage.append(document.createElement("br"), link);
        }
      } else if (error.message.includes("DiamWall")) {
        if (!(source.backupOrigins || []).length) {
          searchMessage.append(document.createTextNode(" 当前没有配置备用书源。"));
          const settingsLink = document.createElement("a");
          settingsLink.href = "#settings";
          settingsLink.onclick = () => { selectTab("source-panel"); element("file-host-settings").open = true; };
          settingsLink.textContent = "前往设置备用书源";
          searchMessage.append(document.createTextNode(" "), settingsLink, document.createElement("br"));
        }
        try {
          const origin = new URL(source.origin);
          if (origin.protocol === "https:" && !origin.username && !origin.password) {
            const link = document.createElement("a");
            link.href = `${origin.origin}/s/${encodeURIComponent(query)}`;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "在书源网站搜索";
            searchMessage.append(document.createElement("br"), link,
              document.createTextNode("（下载后可用“传本地文件”发送到 Kindle）"));
          }
        } catch { /* An invalid saved address cannot be used for the link. */ }
      }
      if (page > 1) {
        pages.hidden = false;
        element("page-number").textContent = `第 ${page} 页`;
        element("previous").disabled = false;
        element("next").disabled = true;
      }
    }
  }
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = element("query").value.trim();
  if (query) search(query, element("format").value, 1);
});
element("previous").addEventListener("click", () => {
  if (activeSearch && activeSearch.page > 1) search(activeSearch.query, activeSearch.format, activeSearch.page - 1, activeSearch.mode);
});
element("next").addEventListener("click", () => {
  if (activeSearch) search(activeSearch.query, activeSearch.format, activeSearch.page + 1, activeSearch.mode);
});

element("upload-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = element("local-file").files[0];
  if (!file || !mail || !window.isSecureContext) return;
  const status = element("upload-status");
  if (!/\.(epub|pdf)$/i.test(file.name)) {
    showMessage(status, "请选择 EPUB 或 PDF 文件。", true);
    return;
  }
  fileInput.disabled = true;
  uploadButton.disabled = true;
  showMessage(status, "正在提交邮件…");
  try {
    await trackDelivery(file.name, true, () => sendFile(file, file.name));
    event.target.reset();
    showMessage(status, "发件服务器已接收邮件，等待亚马逊转换。");
  } catch (error) {
    showMessage(status, error.message, true);
  } finally {
    fileInput.disabled = false;
    updateFile(false);
  }
});

function clearSearch() {
  sort.value = "default";
  results.hidden = true;
  element("picks").hidden = false;
  if (searchRequest) searchRequest.abort();
  searchRequest = null;
  activeSearch = null;
  books.replaceChildren();
  element("result-count").textContent = "";
  pages.hidden = true;
  showMessage(searchMessage, source ? "输入书名、作者或 ISBN 开始搜索。" : "请先在顶部“设置”中登录 Z-Library。");
}

sourceForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!window.isSecureContext) return;
  const button = element("login-button");
  const status = element("source-state");
  const payload = Object.fromEntries(new FormData(sourceForm));
  payload.origin = payload.origin.trim();
  payload.email = payload.email.trim();
  button.disabled = true;
  showMessage(status, "正在登录 Z-Library…");
  try {
    const result = await (await postJSON("/api/login", payload)).json();
    if (source?.origin === result.origin) result.fileHosts = source.fileHosts;
    if (source?.backupOrigins) result.backupOrigins = source.backupOrigins;
    save("credentials", { email: payload.email, password: payload.password });
    save("source", result);
    source = result;
    element("source-origin").value = source.origin;
    element("file-hosts").value = (source.fileHosts || []).join(", ");
    element("source-password").value = "";
    clearSearch();
    renderSettings();
    showMessage(status, "已登录。现在可以试搜书籍。");
  } catch (error) {
    showMessage(status, error.name === "QuotaExceededError" || error.name === "SecurityError"
      ? "浏览器无法保存登录会话，请允许此网址使用本地存储。" : error.message, true);
  } finally {
    payload.password = "";
    button.disabled = false;
  }
});

let knownOrigins = [];
let lastDiscovery = 0;
async function refreshOrigins(manual = false) {
  const button = element("discover-sources");
  const results = element("discovery-results");
  if (button.disabled) return;
  button.disabled = true;
  results.hidden = !manual;
  results.textContent = "正在匿名检查候选服务器，不会发送账号信息…";
  try {
    const data = await (await postJSON("/api/discover", {})).json();
    knownOrigins = data.origins;
    lastDiscovery = Date.now();
    element("discovery-note").textContent = (data.remote ? "插件与内置候选" : "内置候选") + " · " + data.checked + " 个已检查，" + knownOrigins.length + " 个响应。仅向已保存的可信书源发送会话。";
    results.replaceChildren();
    if (!data.origins.length) {
      results.textContent = "未找到能返回接口响应的候选服务器，请稍后重试。";
      return;
    }
    results.append(document.createTextNode("以下地址可返回接口响应，匿名检查无法保证登录后能搜索。请核实地址后选择："));
    for (const origin of data.origins) {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "secondary";
      choice.textContent = origin;
      choice.addEventListener("click", () => {
        element("source-origin").value = origin;
        results.textContent = source ? `已选择 ${origin}，确认地址可信后点击“切换书源”。` : `已选择 ${origin}，确认地址可信后登录。`;
      });
      results.append(document.createElement("br"), choice);
      if (source && origin !== source.origin) {
        const backup = document.createElement("button");
        backup.type = "button";
        backup.className = "secondary";
        backup.textContent = "加入备用书源";
        backup.addEventListener("click", () => {
          const input = element("backup-origins");
          const entries = input.value.split(",").map((item) => item.trim()).filter(Boolean);
          if (!entries.includes(origin)) entries.push(origin);
          input.value = entries.join(", ");
          showMessage(element("source-state"), `已将 ${origin} 加入待保存列表。确认信任后请点击“保存备用书源”。`);
        });
        results.append(document.createTextNode(" "), backup);
      }
    }
  } catch (error) {
    results.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}
element("discover-sources").onclick = () => refreshOrigins(true);
function checkCatalog() {
  if (!document.hidden && !element("settings").open && Date.now() - lastDiscovery >= 1800000) refreshOrigins();
}
checkCatalog();
setInterval(checkCatalog, 1800000);
document.addEventListener("visibilitychange", checkCatalog);

element("switch-source").addEventListener("click", async () => {
  if (!source || !window.isSecureContext) return;
  const status = element("source-state");
  const button = element("switch-source");
  let origin;
  try {
    const url = new URL(element("source-origin").value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) throw new Error();
    origin = url.origin;
  } catch {
    showMessage(status, "请输入有效的 HTTPS 书源网址。", true);
    return;
  }
  if (origin === source.origin) {
    showMessage(status, "当前已使用该书源。");
    return;
  }
  button.disabled = true;
  showMessage(status, "正在验证新书源上的登录会话…");
  try {
    let next = { ...source, origin, fileHosts: [] };
    try {
      await postJSON("/api/check-session", { source: next });
    } catch (error) {
      if (!/会话|登录|401|权限|未完成请求/.test(error.message)) throw error;
      const credentials = load("credentials");
      if (!credentials?.email || !credentials?.password) throw new Error("新书源不接受现有会话。当前浏览器没有保存密码，请清除会话后重新登录一次。");
      showMessage(status, "正在使用保存的账号登录新书源…");
      next = await (await postJSON("/api/login", { origin, ...credentials })).json();
    }
    next.backupOrigins = source.backupOrigins || [];
    save("source", next);
    source = next;
    element("file-hosts").value = "";
    clearSearch();
    renderSettings();
    showMessage(status, "书源已切换，可以返回找书。");
  } catch (error) {
    element("source-origin").value = source.origin;
    showMessage(status, `切换失败：${error.message}`, true);
  } finally {
    button.disabled = false;
  }
});

element("logout-button").addEventListener("click", () => {
  collection.clearCart();
  save("source", null);
  save("credentials", null);
  historyItems = [];
  showRecent();
  source = null;
  element("source-email").value = "";
  element("backup-origins").value = "";
  element("source-password").value = "";
  element("file-hosts").value = "";
  clearSearch();
  renderSettings();
});

element("save-backup-origins").addEventListener("click", () => {
  if (!source) return;
  const status = element("source-state");
  try {
    const entries = element("backup-origins").value.split(",").map((item) => item.trim()).filter(Boolean);
    if (entries.length > 5) throw new Error("最多添加 5 个备用书源。");
    const origins = entries.map((item) => {
      const url = new URL(item);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash || !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/i.test(url.hostname)) throw new Error("请输入有效的 HTTPS 书源网址，多个地址用英文逗号分隔。");
      return url.origin;
    });
    const updated = { ...source, backupOrigins: [...new Set(origins)].filter((origin) => origin !== source.origin) };
    save("source", updated);
    source = updated;
    element("backup-origins").value = updated.backupOrigins.join(", ");
    showMessage(status, "备用书源已保存。搜索时会依次尝试，并向这些地址发送当前登录会话。");
  } catch (error) {
    showMessage(status, error instanceof TypeError ? "请输入有效的 HTTPS 书源网址。" : error.message, true);
  }
});

function validFileHost(host) {
  return typeof host === "string" && host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(host);
}

function storeFileHosts(hosts) {
  const fileHosts = [...new Set(hosts)];
  if (fileHosts.length > 8 || !fileHosts.every(validFileHost)) {
    throw new Error("最多填写 8 个下载域名，域名不用加 https://。");
  }
  const updated = { ...source, fileHosts };
  try { save("source", updated); }
  catch { throw new Error("浏览器无法保存下载域名，请允许本地存储。"); }
  source = updated;
  element("file-hosts").value = fileHosts.join(", ");
}

function offerDownloadHost(status, host, sending, retry) {
  const name = document.createElement("strong");
  name.translate = false;
  name.textContent = host;
  const action = document.createElement("button");
  action.type = "button";
  action.className = "host-action";
  const info = document.createElement("span");
  status.classList.remove("problem");
  status.replaceChildren(name, info, action);
  function ready() {
    info.textContent = "已信任此下载域名，可继续操作。";
    action.textContent = sending ? "重新发送到 Kindle" : "重新下载";
    action.onclick = () => {
      action.disabled = true;
      retry();
    };
  }
  if (source?.fileHosts?.includes(host)) return ready();
  info.textContent = "书源将从此域名下载文件。请核实后再添加，仅在此浏览器生效。";
  action.textContent = "信任并添加";
  action.onclick = () => {
    const latest = load("source");
    if (!source || !latest || latest.origin !== source.origin || latest.userKey !== source.userKey) {
      showMessage(status, "书源已变更，请重新搜索。", true);
      return;
    }
    try {
      storeFileHosts([...(latest.fileHosts || []), host]);
    } catch (error) {
      showMessage(status, error.message, true);
      const link = document.createElement("a");
      link.href = "#settings";
      link.onclick = () => { selectTab("source-panel"); element("file-host-settings").open = true; };
      link.textContent = "打开设置";
      status.append(" ",link);
      return;
    }
    ready();
  };
}

element("save-file-hosts").addEventListener("click", () => {
  if (!source) return;
  const status = element("source-state");
  try {
    storeFileHosts(element("file-hosts").value.split(",").map(host => host.trim().toLowerCase()).filter(Boolean));
    showMessage(status, "已保存下载域名。");
  } catch (error) {
    showMessage(status, error.message, true);
  }
});

const mailProviders = new Map([
  ["qq.com", ["QQ 邮箱", "qq"]],
  ["gmail.com", ["Gmail", "gmail"]],
  ["163.com", ["网易 163", "netease"]],
  ["126.com", ["网易 126", "netease"]],
]);
const fields = mailForm.elements;
const advanced = element("mail-advanced");
const guide = element("mail-guide");
function mailDomain() {
  return fields.user.value.trim().toLowerCase().split("@")[1] || "";
}
function updateHint() {
  const provider = mailProviders.get(mailDomain());
  const host = fields.host.value.trim();
  element("provider-hint").textContent = host
    ? (provider && host === "smtp." + mailDomain() ? provider[0] + " · " : "") + host
    : "QQ、Gmail、163、126 自动配置";
}
let lastUser = "", lastHost = "";
function syncProvider() {
  const domain = mailDomain();
  const user = fields.user.value.trim().toLowerCase();
  if (lastUser && user !== lastUser) {
    fields.password.value = "";
    if (mail && lastUser === mail.user.toLowerCase()) fields.sender.value = "";
  }
  lastUser = user;
  if (mailProviders.has(domain)) {
    if (!fields.host.value || lastHost !== domain) {
      fields.host.value = "smtp." + domain;
      fields.security.value = "ssl";
    }
  } else if (lastHost && mailProviders.has(lastHost)) {
    fields.host.value = "";
  }
  lastHost = domain;
  updateHint();
}
fields.user.addEventListener("input", syncProvider);
fields.user.addEventListener("change", () => {
  syncProvider();
  if (fields.user.value && !fields.host.value) advanced.open = true;
});
fields.host.addEventListener("input", updateHint);
for (const input of advanced.querySelectorAll("input")) {
  input.addEventListener("invalid", () => { advanced.open = true; });
}
element("help-key").onclick = () => {
  const provider = mailProviders.get(mailDomain());
  guide.open = true;
  for (const group of guide.querySelectorAll("details")) {
    group.open = group.id === "guide-" + (provider?.[1] || (mailDomain() ? "other" : ""));
  }
  const target = guide.querySelector("details[open] summary") || guide.querySelector("summary");
  target.focus({preventScroll:true});
  target.scrollIntoView({block:"center"});
};

mailForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!window.isSecureContext) return;
  const status = element("mail-state");
  const config = Object.fromEntries(new FormData(mailForm));
  for (const field of ["host", "user", "sender", "recipient"]) config[field] = config[field].trim();
  if (config.host === "smtp.gmail.com") config.password = config.password.replace(/\s/g, "");
  if (!config.password.trim()) {
    showMessage(status, "请输入邮箱授权码。", true);
    return;
  }
  if (!/@kindle\.com$/i.test(config.recipient)) {
    showMessage(status, "Kindle 收件地址应以 @kindle.com 结尾。", true);
    return;
  }
  if (!/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/i.test(config.host)) {
    advanced.open = true;
    showMessage(status, "SMTP 服务器请填写域名，例如 smtp.gmail.com。", true);
    return;
  }
  try {
    save("mail", config);
    mail = config;
    renderSettings();
  } catch {
    showMessage(status, "浏览器无法保存邮件设置，请允许本地存储。", true);
  }
});

element("clear-mail").addEventListener("click", () => {
  save("mail", null);
  mail = null;
  mailForm.reset();
  syncProvider();
  advanced.open = guide.open = false;
  renderSettings();
});

if (source) {
  element("source-origin").value = source.origin;
  element("file-hosts").value = (source.fileHosts || []).join(", ");
  element("backup-origins").value = (source.backupOrigins || []).join(", ");
}
if (mail) {
  for (const field of ["host", "user", "sender", "recipient", "password", "security"]) {
    mailForm.elements.namedItem(field).value = mail[field] || "";
  }
}
lastUser = fields.user.value.toLowerCase();
lastHost = mailDomain();
updateHint();
renderSettings();

// Keep the same form and reserve its original height when it floats.
const slot = element("search-slot");
// Keep the fixed layer outside the rounded, clipped hero on iOS.
const searchBar = document.createElement("div");
searchBar.id = "search-bar";
searchBar.hidden = true;
document.body.prepend(searchBar);
function pinSearch() {
  const pin = slot.getBoundingClientRect().top <= 0;
  if (pin === (searchForm.parentElement === searchBar)) return;
  const target = pin ? searchBar : slot;
  if (pin) {
    slot.style.height = searchForm.offsetHeight + "px";
    searchBar.hidden = false;
  }
  if (target.moveBefore) {
    target.moveBefore(searchForm, null);
  } else {
    const focused = document.activeElement;
    const restore = searchForm.contains(focused);
    target.append(searchForm);
    if (restore) focused.focus({ preventScroll: true });
  }
  if (!pin) {
    searchBar.hidden = true;
    slot.style.removeProperty("height");
  }
}
window.addEventListener("scroll", pinSearch, { passive: true });
window.addEventListener("resize", pinSearch);
window.addEventListener("pageshow", pinSearch);
new ResizeObserver(pinSearch).observe(document.querySelector(".hero"));

const chartTabs = element("chart-tabs");
const chartBooks = element("chart-books");
const chartLink = element("chart-link");
const chartStatus = element("chart-status");
const categories = {
  all: "豆瓣热门", literary: "文学", novel: "小说", history: "历史文化",
  social: "社会纪实", art: "艺术设计", comics: "绘本漫画", psychology: "心理学", mystery: "悬疑"
};
let chartRequest;
function chartCard(book, tag) {
  const button = document.createElement("button");
  button.className = "chart-card";
  button.title = "查看《" + book.title + "》";
  const cover = document.createElement("span");
  cover.className = "chart-cover";
  cover.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = book.title;
  cover.append(label);
  if (book.cover) {
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    img.onload = () => cover.classList.add("illustrated");
    img.src = "/api/cover?url=" + encodeURIComponent(book.cover);
    cover.append(img);
  }
  button.append(cover);
  if (book.rank) {
    const rank = document.createElement("b");
    rank.textContent = String(book.rank).padStart(2, "0");
    rank.className = book.rank <= 3 ? "podium" : "";
    button.append(rank);
  }
  const title = document.createElement("strong");
  title.textContent = book.title;
  const author = document.createElement("span");
  author.textContent = book.author;
  const rating = document.createElement("small");
  if (book.rank) {
    rating.textContent = book.rating ? "★ " + book.rating : "暂无评分";
    button.setAttribute("aria-label", "查看详情 " + book.title + (tag ? "，标签排序第 " : "，豆瓣总榜第 ") + book.rank + " 名，" + rating.textContent);
  } else {
    rating.textContent = book.year;
    button.setAttribute("aria-label", button.title);
  }
  button.append(title, author, rating);
  button.onclick = () => openSubject(book, button);
  const tile = document.createElement("div");
  tile.className = "chart-tile";
  tile.append(button, collection.heart(book));
  return tile;
}

const chartModes = element("chart-modes");
const chartDate = element("chart-date");
const chartPager = element("chart-pager");
const archives = new Map();

async function selectChart(category, mode = "hot", page = 1, date = "") {
  chartRequest?.abort();
  const request = chartRequest = new AbortController();
  const tagOnly = ["psychology", "mystery"].includes(category);
  const historical = mode === "history";
  const kind = tagOnly ? (historical ? "score" : "tag") : mode === "more" ? "tag" : "month";
  const monthly = kind === "month";
  for (const tab of chartTabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.category === category));
  chartPager.replaceChildren();
  chartBooks.replaceChildren();
  chartModes.replaceChildren();
  const modes = [["hot","热门榜"],["history",tagOnly ? "历史高分榜" : "历史榜"]];
  if (!tagOnly && category !== "all") modes.push(["more","更多推荐"]);
  for (const [key, label] of modes) {
    const button = document.createElement("button");
    button.textContent = label;
    button.setAttribute("aria-pressed", String(key === mode));
    button.onclick = () => { if (key !== mode) selectChart(category,key); };
    chartModes.append(button);
  }
  chartDate.hidden = !(historical && monthly);
  chartDate.replaceChildren();
  chartLink.hidden = true;
  chartStatus.textContent = "正在加载书目…";
  async function getData(params) {
    const response = await fetchChecked("/api/chart?" + new URLSearchParams({category,...params}), {signal:request.signal});
    return response.json();
  }
  try {
    if (!chartDate.hidden) {
      if (!archives.has(category)) archives.set(category,(await getData({})).history);
      if (request.signal.aborted) return;
      const months = archives.get(category);
      if (!months.length) { chartStatus.textContent = "暂无往期榜单。"; return; }
      date ||= months[0].date;
      for (const entry of months) chartDate.add(new Option(entry.label,entry.date));
      chartDate.value = date;
      chartDate.onchange = () => selectChart(category, mode, 1, chartDate.value);
    }
    const data = await getData({mode:kind,page,date});
    if (request.signal.aborted) return;
    if (monthly && !historical) archives.set(category,data.history);
    chartLink.hidden = false;
    chartLink.href = data.url;
    chartLink.textContent = monthly ? "豆瓣热门图书榜 ↗" : "豆瓣标签 ↗";
    const caption = monthly ? data.period + " · 豆瓣总榜名次" :
      "豆瓣标签 · " + (kind === "score" ? "按评价排序" : "综合排序");
    chartStatus.textContent = caption + " · " + page + " / " + data.pages + " 页" + (data.stale ? " · 已缓存" : "");
    chartBooks.replaceChildren(...data.books.map(book => chartCard(book,!monthly)));
    if (data.pages > 1) {
      chartPager.append(pageControls(page, data.pages, n => {
        chartTabs.scrollIntoView({block:"start"});
        selectChart(category, mode, n, date);
      }, "榜单"));
    }
  } catch {
    if (request.signal.aborted) return;
    chartStatus.textContent = "豆瓣暂时没有返回这一页。";
    const retry = document.createElement("button");
    retry.textContent = "重试";
    retry.onclick = () => selectChart(category, mode, page, date);
    chartStatus.append(retry);
    if (page > 1) {
      const back = document.createElement("button");
      back.textContent = "返回首页";
      back.onclick = () => selectChart(category,mode,1,date);
      chartStatus.append(back);
    }
  }
}
for (const [key, label] of Object.entries(categories)) {
  const tab = document.createElement("button");
  tab.textContent = label;
  tab.dataset.category = key;
  tab.onclick = () => selectChart(key);
  chartTabs.append(tab);
}
selectChart("all");

// Keep the current category, month and page mounted during a Douban lookup.
const doubanQuery = element("douban-query");
const doubanBooks = element("douban-books");
const doubanStatus = element("douban-status");
let doubanRequest;
function restoreCharts() {
  doubanRequest?.abort();
  element("douban-results").hidden = true;
  element("charts").hidden = false;
  doubanBooks.replaceChildren();
  doubanQuery.value = "";
}
element("back-charts").onclick = restoreCharts;
doubanQuery.oninput = () => { if (!doubanQuery.value.trim()) restoreCharts(); };
element("douban-form").onsubmit = async event => {
  event.preventDefault();
  const query = doubanQuery.value.trim();
  if (!query) return restoreCharts();
  doubanRequest?.abort();
  const request = doubanRequest = new AbortController();
  element("douban-results").hidden = false;
  element("charts").hidden = true;
  doubanBooks.replaceChildren();
  doubanStatus.textContent = "正在加载书目…";
  try {
    const response = await postJSON("/api/douban-search", {query}, request.signal);
    const data = await response.json();
    if (request.signal.aborted) return;
    doubanStatus.textContent = data.books.length ? "豆瓣搜索结果" : "未找到相关图书，试试更短的书名。";
    doubanBooks.replaceChildren(...data.books.map(book => chartCard(book)));
  } catch {
    if (!request.signal.aborted) doubanStatus.textContent = "豆瓣搜索暂时不可用，请稍后重试。";
  }
};
