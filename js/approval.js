import { auth, db } from "./firebase.js";
import { stockConfig } from "./stock-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { onAuthStateChanged, getAuth, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, onValue, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const ADMIN_EMAILS = ["arafatmohdev@gmail.com"];
const WINDOW_MS = 4 * 60 * 60 * 1000; // sales newer than this need approval

let sales = null, approvals = null, products = null, currentKey = null, sending = false;
let unsubscribers = [], timer = null;
const notified = new Set();

// second Firebase project: stock
const stockApp = initializeApp(stockConfig, "stock");
const stockDb = getDatabase(stockApp);
const stockAuth = getAuth(stockApp);
let stopStock = null;

const overlay = document.createElement("div");
overlay.id = "approvalOverlay";
overlay.hidden = true;
overlay.innerHTML = `
  <div class="approval-box" role="alertdialog" aria-modal="true" aria-labelledby="approvalTitle">
    <p class="eyebrow">NEW SALE</p>
    <h2 id="approvalTitle">ተሽጧል!</h2>
    <p id="approvalInfo" class="subtitle"></p>
    <fieldset><legend>Products to ship</legend><div id="approvalItems"></div></fieldset>
    <div id="stockLogin" hidden>
      <p class="subtitle">Sign in to the stock database to see where products are.</p>
      <input type="email" id="stockEmail" placeholder="Stock account email" autocomplete="username">
      <input type="password" id="stockPassword" placeholder="Password" autocomplete="current-password">
      <button type="button" id="stockConnect" class="search-button">Connect stock</button>
    </div>
    <p id="approvalError" role="alert"></p>
    <button type="button" id="approvalSend" class="search-button">Send approval</button>
    <button type="button" id="approvalNotify" class="search-button" hidden>Turn on notifications</button>
  </div>`;
document.body.appendChild(overlay);

const bar = overlay.querySelector("#approvalNotify");
const sendButton = overlay.querySelector("#approvalSend");
const itemsBox = overlay.querySelector("#approvalItems");
const errorText = overlay.querySelector("#approvalError");

// The "turn on" button also sits on the page, so it works before any sale
const pageNotify = document.createElement("button");
pageNotify.type = "button";
pageNotify.className = "notify-floating search-button";
pageNotify.textContent = "Turn on notifications";
pageNotify.hidden = true;
document.body.appendChild(pageNotify);

const stockLogin = overlay.querySelector("#stockLogin");

function watchStock() {
  stopStock?.();
  stopStock = onValue(ref(stockDb, "products"), (snapshot) => {
    if (!Object.keys(products || {}).length) currentKey = null; // rebuild the rows
    products = snapshot.val() || {};
    stockLogin.hidden = true;
    refresh();
  }, (error) => {
    console.error("Stock error:", error);
    products = {}; // don't block the pop-up
    stockLogin.hidden = false;
    refresh();
  });
}

overlay.querySelector("#stockConnect").onclick = async () => {
  try {
    await signInWithEmailAndPassword(stockAuth,
      overlay.querySelector("#stockEmail").value.trim(),
      overlay.querySelector("#stockPassword").value);
    errorText.textContent = "";
    watchStock();
  } catch (error) {
    errorText.textContent = "Stock sign-in failed: " + error.message;
  }
};

function updateNotifyButtons() {
  const ask = "Notification" in window && Notification.permission === "default";
  bar.hidden = pageNotify.hidden = !ask;
}
async function askPermission() {
  await Notification.requestPermission();
  updateNotifyButtons();
}
bar.onclick = pageNotify.onclick = askPermission;

async function notify(entry) {
  if (notified.has(entry.key)) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  notified.add(entry.key);
  const title = "ተሽጧል! Product sold";
  const options = {
    body: `${entry.sale.customer?.name || "Customer"}: waiting for your shipping approval`,
    tag: entry.key
  };
  try {
    const registration = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    await registration.showNotification(title, options);
  } catch (error) {
    console.error("Notification error:", error);
  }
}

/* STOCK MATCHING */
const clean = (text) => String(text || "").toLowerCase()
  .replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
const numbers = (text) => clean(text).match(/\d+(\.\d+)?/g) || [];
const pairs = (text) => {
  const t = clean(text).replace(/ /g, "");
  return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2));
};

// 0 to 1: how alike two names are
function similarity(a, b) {
  if (clean(a) === clean(b)) return 1;
  const x = pairs(a), y = pairs(b), left = [...y];
  let same = 0;
  for (const pair of x) {
    const i = left.indexOf(pair);
    if (i >= 0) { same++; left.splice(i, 1); }
  }
  let score = (2 * same) / (x.length + y.length || 1);
  // different sizes (2.2m vs 1.8m) are different products
  const n = numbers(a), m = numbers(b);
  if (n.length && m.length && !n.some((v) => m.includes(v))) score *= 0.4;
  return score;
}

function rankProducts(item) {
  return Object.entries(products || {})
    .map(([id, product]) => ({
      id, product,
      score: item.code && String(item.code) === String(product.code)
        ? 2 : similarity(item.name, product.name)
    }))
    .sort((a, b) => b.score - a.score);
}

function showStock(row) {
  const product = products?.[row.querySelector("select").value];
  const box = row.querySelector(".stock");
  const picked = box.querySelector("input:checked")?.value; // keep her choice
  box.innerHTML = "";
  if (!product) {
    box.textContent = "Choose the matching product to see stock.";
    return;
  }
  const places = Object.entries(product)
    .filter(([key]) => key.startsWith("amount_"))
    .map(([key, value]) => [key, key.slice(7).replace(/_/g, " "), Number(value) || 0]);
  const available = places.filter(([, , amount]) => amount > 0);
  if (!available.length) {
    box.textContent = "Out of stock in every location.";
    return;
  }
  const title = document.createElement("p");
  title.textContent = "Pick from:";
  box.appendChild(title);
  const needed = Number(row.dataset.quantity);
  const group = `from-${row.dataset.index}`;
  available.forEach(([key, place, amount]) => {
    const chip = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = group;
    radio.value = key;
    radio.dataset.place = place;
    radio.checked = key === picked;
    radio.onchange = () => { row.querySelector('input[type="checkbox"]').checked = true; };
    const text = document.createElement("span");
    text.textContent = `${place}: ${amount}` + (amount < needed ? " (not enough)" : "");
    chip.append(radio, text);
    box.appendChild(chip);
  });
}

function buildRow(item, index) {
  const row = document.createElement("div");
  row.className = "approval-item";
  row.dataset.index = index;
  row.dataset.quantity = item.quantity;
  row.innerHTML = `<label class="product-name"><input type="checkbox" value="${index}"> <span></span></label>
    <select aria-label="Matching stock product"></select><div class="stock"></div>`;
  row.querySelector("span").textContent = `${item.name} × ${item.quantity}`;

  const ranked = rankProducts(item);
  const select = row.querySelector("select");
  select.add(new Option("Not matched, choose product", ""));
  ranked.forEach(({ id, product }) => select.add(new Option(
    `${product.name || "Unnamed"}${product.code ? ` (${product.code})` : ""}`, id)));
  select.value = ranked[0]?.score >= 0.45 ? ranked[0].id : "";
  select.onchange = () => showStock(row);
  showStock(row);
  return row;
}

// Adjust the field names here to match what create.html saves
function getItems(sale) {
  const raw = sale.items || sale.products || (sale.product ? [sale.product] : []);
  return Object.values(raw).map((item) => typeof item === "string"
    ? { name: item, quantity: 1 }
    : {
        code: item.code || item.productCode || "",
        image: item.image || item.imageUrl || item.imageURL || item.photo || item.photoUrl || "",
        name: item.name || item.productName || item.product || item.type || "Unnamed product",
        quantity: Number(item.quantity || item.qty) || 1
      });
}

function pendingSales() {
  const list = [];
  for (const [ownerUid, records] of Object.entries(sales || {})) {
    for (const [id, sale] of Object.entries(records || {})) {
      const created = Number(sale.createdAt) || Date.parse(sale.createdAt);
      if (Date.now() - created <= WINDOW_MS && !approvals?.[ownerUid]?.[id]) {
        list.push({ ownerUid, id, sale, created, key: `${ownerUid}/${id}` });
      }
    }
  }
  return list.sort((a, b) => a.created - b.created); // oldest first
}

function close() {
  overlay.hidden = true;
  currentKey = null;
  document.body.style.overflow = "";
  document.querySelector("main").inert = false;
}

function refresh() {
  if (!sales || !approvals || !products || sending) return; // wait for all three
  const pending = pendingSales();
  pending.forEach(notify);
  if (!pending.length) return close();

  const entry = pending.find((p) => p.key === currentKey) || pending[0];
  const waiting = pending.length > 1 ? ` · ${pending.length - 1} more waiting` : "";
  overlay.querySelector("#approvalInfo").textContent =
    `${entry.sale.customer?.name || "Unnamed customer"}, ${entry.sale.date || "no date"}, ` +
    `sold by ${entry.sale.createdBy?.name || entry.sale.createdByName || "unknown"}` +
    (entry.sale.notTaken ? " (አልተወሰደም)" : "") + waiting;

  if (entry.key === currentKey) { // keep her ticks, update stock
    itemsBox.querySelectorAll(".approval-item").forEach(showStock);
    return;
  }
  currentKey = entry.key;
  errorText.textContent = "";
  itemsBox.innerHTML = "";

  let items = getItems(entry.sale);
  if (!items.length) items = [{ name: "Whole sale (no product list found)", quantity: 1 }];
  items.forEach((item, index) => itemsBox.appendChild(buildRow(item, index)));
  sendButton.onclick = () => send(entry, items);

  overlay.hidden = false;
  document.body.style.overflow = "hidden";
  document.querySelector("main").inert = true;
}

async function send(entry, items) {
  let missingPlace = false;
  const chosen = [...itemsBox.querySelectorAll('input[type="checkbox"]:checked')].map((box) => {
    const row = box.closest(".approval-item");
    const productId = row.querySelector("select").value;
    const radio = row.querySelector(".stock input:checked");
    if (!radio && row.querySelector(".stock input")) missingPlace = true;
    return {
      ...items[box.value],
      productId,
      productName: products[productId]?.name || "",
      pickFrom: radio?.value || "",
      pickFromName: radio?.dataset.place || ""
    };
  });
  if (!chosen.length) {
    errorText.textContent = "Choose at least one product.";
    return;
  }
  if (missingPlace) {
    errorText.textContent = "Choose where to pick each ticked product from.";
    return;
  }
  sending = true;
  sendButton.disabled = true;
  sendButton.textContent = "Sending…";
  errorText.textContent = "";
  let failed = null;
  try {
    await set(ref(db, `shipApprovals/${entry.key}`), {
      items: chosen,
      customer: entry.sale.customer?.name || "",
      date: entry.sale.date || "",
      approvedBy: auth.currentUser.email,
      approvedAt: serverTimestamp()
    });
  } catch (error) {
    console.error("Approval error:", error);
    failed = error;
  }
  sending = false;
  sendButton.disabled = false;
  sendButton.textContent = "Send approval";
  refresh();
  if (failed) errorText.textContent = "Not sent: " + failed.message;
}

onAuthStateChanged(auth, (user) => {
  unsubscribers.forEach((stop) => stop());
  unsubscribers = [];
  stopStock?.();
  clearInterval(timer);
  sales = approvals = products = null;
  close();
  pageNotify.hidden = true;
  if (!user || !ADMIN_EMAILS.includes((user.email || "").toLowerCase())) return;

  updateNotifyButtons();
  const background = getComputedStyle(document.body).backgroundColor;
  if (background !== "rgba(0, 0, 0, 0)") overlay.style.backgroundColor = background;
  const failed = (error) => console.error("Approval listener error:", error);
  unsubscribers = [
    onValue(ref(db, "sales"), (s) => { sales = s.val() || {}; refresh(); }, failed),
    onValue(ref(db, "shipApprovals"), (s) => { approvals = s.val() || {}; refresh(); }, failed)
  ];
  stockAuth.authStateReady().then(watchStock);
  timer = setInterval(refresh, 60000); // drop sales that pass 4 hours
});