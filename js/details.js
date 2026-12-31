import { auth, db } from "./firebase.js";
import { saveCache, readCache, clearCache } from "./cache.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, update, push, set, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ===== PAGE ELEMENTS ===== */
const params = new URLSearchParams(window.location.search);
const recordId = params.get("id");
const ownerParam = params.get("owner"); // added by the admin's dashboard links
const node = params.get("type") === "rol" ? "rol" : "sales";

const $ = (id) => document.getElementById(id);
const detailsContent = $("detailsContent");
const detailsStatus = $("detailsStatus");
const detailsDate = $("detailsDate");
const paymentForm = $("paymentUpdateForm");
const paymentRows = $("paymentRows");
const paymentMessage = $("paymentMessage");
const updateButton = $("updatePaymentButton");

let currentSale = null;
let salePath = "";
let cacheKey = "";
let ownerUid = "";
let isAdmin = false;
const ADMIN_EMAILS = ["arafatmohdev@gmail.com"]; // same as dashboard.js

/* ===== HELPERS ===== */
function money(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function paymentValues(sale) {
  const payment = sale.payment || {};
  const total = Number(payment.total) || 0;
  const pricePaid = Number(payment.pricePaid) || 0;
  const remainingPaid = Number(payment.remainingPaid) || 0;
  const outstanding = Math.max(0, total - pricePaid - remainingPaid);
  return { total, pricePaid, remainingPaid, outstanding, isPaid: outstanding <= 0.001 };
}

function getInstallments(payment = {}) {
  if (payment.installments) return Object.values(payment.installments);
  // Older records only have one saved remaining amount
  const amount = Number(payment.remainingPaid) || 0;
  return amount > 0 ? [{ date: payment.paymentDate || "", amount }] : [];
}

function showMessage(text, success = false) {
  paymentMessage.textContent = text;
  paymentMessage.className = success ? "sales-message success" : "sales-message";
}

/* ===== IMAGES ===== */
function safeImage(src) {
  return typeof src === "string" && src.startsWith("data:image/") ? src : "";
}

function openLightbox(src) {
  const overlay = document.createElement("div");
  overlay.className = "lightbox";
  const img = document.createElement("img");
  img.src = src;
  img.alt = "Full size image";
  overlay.appendChild(img);

  const onKey = (event) => { if (event.key === "Escape") close(); };
  function close() {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  }
  overlay.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
}

detailsContent.addEventListener("click", (event) => {
  const img = event.target.closest("[data-full]");
  if (img) openLightbox(img.src);
});
/* ===== PRODUCT COLORS (admin and rol: no product photos) ===== */
const COLORS = ["orange", "red", "green"];
const usesColors = () => node === "rol" || isAdmin;

function colorPicker(product, index) {
  return `<div class="color-picker">${COLORS.map((color) => `
    <button type="button" class="color-dot ${color} ${product.color === color ? "selected" : ""}"
      data-color="${color}" data-index="${index}" aria-label="${color}"></button>`).join("")}</div>`;
}

function paintColors() {
  detailsContent.querySelectorAll(".color-dot").forEach((dot) => {
    const saved = currentSale.products?.[dot.dataset.index]?.color;
    dot.classList.toggle("selected", saved === dot.dataset.color);
  });
}

async function saveColor(dot) {
  const { index, color } = dot.dataset;
  try {
    await set(ref(db, `${salePath}/products/${index}/color`), color);
    currentSale.products[index].color = color;
    paintColors();
    await refreshCache(currentSale);
  } catch (error) {
    alert("Unable to save color: " + error.message);
  }
}

detailsContent.addEventListener("click", (event) => {
  const dot = event.target.closest(".color-dot");
  if (dot) saveColor(dot);
});
/* ===== RENDER ===== */
function section(number, title, body) {
  return `
    <section class="form-section">
      <div class="section-title"><span>${number}</span><h2>${title}</h2></div>
      ${body}
    </section>`;
}

/* ===== PAYMENT SCREENSHOTS (up to 4) ===== */
const MAX_SHOTS = 10;

function screenshotSlots(sale) {
  const pay = sale.payment || {};
  // older records may keep the first screenshot inside payment
  const firstPath = sale.paymentScreenshot ? "paymentScreenshot"
    : pay.screenshot ? "payment.screenshot"
    : pay.paymentScreenshot ? "payment.paymentScreenshot"
    : "paymentScreenshot";

  return [
    { path: firstPath, src: safeImage(sale.paymentScreenshot || pay.screenshot || pay.paymentScreenshot) },
    ...Array.from({ length: MAX_SHOTS - 1 }, (_, i) => {
      const path = `paymentScreenshot${i + 2}`;
      return { path, src: safeImage(sale[path]) };
    })
  ];
}

function screenshotUpload(sale) {
  const free = screenshotSlots(sale).filter((slot) => !slot.src).length;
  if (!free) return `<p class="details-note">All ${MAX_SHOTS} screenshots have been added.</p>`;
  return `
    <div class="field shot-upload">
      <label>Add screenshot (${free} left)</label>
      <input type="file" id="addScreenshot" accept="image/*" multiple>
    </div>
    <p id="screenshotMessage" class="sales-message"></p>`;
}

async function addScreenshots(input) {
  const files = [...input.files];
  if (!files.length) return;
  if (!confirm(`Upload ${files.length} screenshot(s)? Sales users cannot replace them later.`)) {
    input.value = "";
    return;
  }

  input.disabled = true;
  let added = 0;
  let message;
  try {
    let fresh = (await get(ref(db, salePath))).val();
    if (!fresh) throw new Error("This record no longer exists.");

    for (const file of files) {
      const image = await shrink(file);
      let saved = false;
      // try each empty slot; never write over a filled one
      for (const slot of screenshotSlots(fresh).filter((s) => !s.src)) {
        const path = `${salePath}/${slot.path.replace(".", "/")}`;
        const result = await runTransaction(ref(db, path), (old) => (old ? undefined : image));
        fresh = (await get(ref(db, salePath))).val();
        if (result.committed) { saved = true; break; }
      }
      if (!saved) break;
      added++;
    }

    currentSale = fresh;
    message = added === files.length
      ? `${added} screenshot(s) added.`
      : `Only ${added} added. The limit is 4.`;
  } catch (error) {
    message = "Unable to add screenshot: " + error.message;
  }

  showSale(currentSale);
  const box = $("screenshotMessage");
  if (box) box.textContent = message;
  else showMessage(message);
  await refreshCache(currentSale);
}

detailsContent.addEventListener("change", (event) => {
  if (event.target.id === "addScreenshot") addScreenshots(event.target);
});
function renderSale(sale) {
  const payment = paymentValues(sale);
  const customer = sale.customer || {};
  const products = Array.isArray(sale.products) ? sale.products : [];
  const screenshots = screenshotSlots(sale).filter((slot) => slot.src);
  const status = payment.isPaid ? "paid" : "unpaid";

  detailsDate.textContent = sale.date || "No sales date";
  detailsStatus.textContent = payment.isPaid ? "FULLY PAID" : "UNPAID";
  detailsStatus.className = `payment-badge ${status}`;

  const productRows = products.length
    ? products.map((product, index) => {
        const img = safeImage(product.image || product.imageBase64 || product.photo);
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${escapeHTML(product.name)}</td>
            <td>${escapeHTML(product.code)}</td>
            <td>${escapeHTML(product.quantity)}</td>
            <td>${money(product.totalPrice)}</td>
            <td>${img
              ? `<img class="details-thumb" src="${escapeHTML(img)}" alt="Product ${index + 1} photo" data-full>`
              : `<span class="no-photo">No photo</span>`}</td>
            ${usesColors() ? `<td>${colorPicker(product, index)}</td>` : ""}
          </tr>`;
      }).join("")
    : `<tr><td colspan="7">No products recorded.</td></tr>`;
  const summary = [
    ["Total sales", payment.total],
    ["Added price", sale.payment?.addedPrice],
    ["Original amount paid", payment.pricePaid],
    ["Remaining amount paid", payment.remainingPaid]
  ].map(([label, value]) =>
    `<div><span>${label}</span><strong>${money(value)} Birr</strong></div>`
  ).join("");

  detailsContent.innerHTML = `
    <section class="details-customer">
      <p class="eyebrow">CUSTOMER</p>
      <h2>${escapeHTML(customer.name || "Unnamed customer")}</h2>
      <p>${escapeHTML(customer.phone || "No phone number")}</p>
      <p>Reference: ${escapeHTML(sale.referenceNumber || "—")}</p>
    </section>

    ${section("01", "Products sold", `
      <div class="details-table-wrap">
        <table class="details-table">
          <thead><tr><th>#</th><th>Product</th><th>Code</th><th>Quantity</th><th>Total price</th><th>Photo</th></tr><th>${usesColors() ? "Color" : "Photo"}</th></thead>
          <tbody>${productRows}</tbody>
        </table>
      </div>`)}

    ${section("02", "Payment summary", `
      <div class="details-summary">
        ${summary}
        <div class="details-outstanding ${status}">
          <span>Outstanding balance</span>
          <strong>${money(payment.outstanding)} Birr</strong>
        </div>
      </div>`)}

    ${section("03", "Payment screenshots", (screenshots.length
      ? `<div class="shot-gallery">${screenshots.map((slot, i) =>
          `<img class="details-screenshot" src="${escapeHTML(slot.src)}" alt="Payment screenshot ${i + 1}" data-full>`).join("")}</div>`
      : `<p class="details-note">No payment screenshot was uploaded.</p>`) + screenshotUpload(sale))}

    ${section("04", "Notes", `
      <div id="notesList">${notesHTML(sale)}</div>
      <textarea id="newNote" placeholder="Add a note" maxlength="1000"></textarea>
      <div class="paper-actions"><button type="button" id="addNote" class="save-button">Add note</button></div>
      <p id="noteMessage" class="sales-message"></p>`)}
  `;

  renderPayments(sale);
}

// Saved payments are locked; empty rows stay while money is still owed
function renderPayments(sale) {
  const saved = getInstallments(sale.payment);
  const open = !paymentValues(sale).isPaid;
  const empty = open ? Math.max(1, 2 - saved.length) : 0;

  paymentRows.innerHTML = [...saved, ...Array(empty).fill(null)]
    .map((item, i) => `
      <div class="payment-grid ${item ? "" : "new-payment"}" style="margin-bottom:16px">
        <div class="field">
          <label>ቀሪ የተከፈለበት ቀን ${i + 1}</label>
          <input type="text" class="pay-date" placeholder="DD/MM/YYYY"
            pattern="[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}"
            value="${escapeHTML(item?.date)}" ${item ? "readonly" : ""}>
        </div>
        <div class="field">
          <label>ቀሪ የተከፈለበት ዋጋ ${i + 1}</label>
          <input type="number" class="pay-amount" min="0" step="0.01"
            value="${escapeHTML(item?.amount)}" ${item ? "readonly" : ""}>
        </div>
      </div>`)
    .join("");

  updateButton.hidden = !open;
}

/* ===== NOTES: add only, old ones stay ===== */
function notesHTML(sale) {
  const notes = [sale.note && { text: sale.note }, ...Object.values(sale.notes || {})].filter(Boolean);
  if (!notes.length) return `<p class="details-note">No notes yet.</p>`;
  return notes.map((n) => `<p class="details-note" style="margin-bottom:8px">${escapeHTML(n.text)}${
    n.by ? `<br><small>${escapeHTML(n.by)}, ${new Date(n.at).toLocaleString("en-GB")}</small>` : ""}</p>`).join("");
}

async function addNote(button) {
  const text = $("newNote").value.trim();
  if (!text) return;
  button.disabled = true;
  try {
    const noteRef = push(ref(db, `${salePath}/notes`));
    const note = { text, by: auth.currentUser.displayName || auth.currentUser.email, at: Date.now() };
    await set(noteRef, note);
    currentSale.notes = { ...currentSale.notes, [noteRef.key]: note };
    $("notesList").innerHTML = notesHTML(currentSale);
    $("newNote").value = "";
    $("noteMessage").textContent = "Note added.";
    await refreshCache(currentSale);
  } catch (error) {
    $("noteMessage").textContent = "Unable to add note: " + error.message;
  } finally {
    button.disabled = false;
  }
}

/* ===== ADMIN EDIT ===== */
const editButton = document.createElement("button");
editButton.type = "button";
editButton.className = "save-button";
editButton.textContent = "Edit record";
editButton.style.marginTop = "20px";
editButton.hidden = true;
detailsContent.before(editButton);
const paymentSection = document.querySelector(".payment-section");

function field(label, path, value, type = "text") {
  const body = type === "area"
    ? `<textarea data-path="${path}">${escapeHTML(value)}</textarea>`
    : `<input type="${type}" data-path="${path}" value="${escapeHTML(value)}" ${type === "number" ? 'min="0" step="any"' : ""}>`;
  return `<div class="field"><label>${label}</label>${body}</div>`;
}

const photoField = (label, path) => `<div class="field"><label>${label}</label>
  <input type="file" accept="image/*" data-image="${path}"></div>`;

const grid = (body) => `<div class="payment-grid" style="margin-bottom:24px">${body}</div>`;

function renderEditor(sale) {
  const pay = sale.payment || {};
  const products = sale.products || [];


  detailsContent.innerHTML = `<form id="editForm" style="display:block;margin-top:20px">
    ${grid(field("Sales date", "date", sale.date) + field("Reference", "referenceNumber", sale.referenceNumber) +
      field("Customer", "customer.name", sale.customer?.name) + field("Phone", "customer.phone", sale.customer?.phone))}
    ${products.map((p, i) => section(i + 1, "Product", grid(
      field("Name", `products.${i}.name`, p.name) + field("Code", `products.${i}.code`, p.code) +
      field("Quantity", `products.${i}.quantity`, p.quantity, "number") +
      field("Total price", `products.${i}.totalPrice`, p.totalPrice, "number") +
      photoField("New photo", `products.${i}.${p.imageBase64 ? "imageBase64" : p.photo ? "photo" : "image"}`)))).join("")}
    ${section("", "Payment", grid(
      field("Total sales", "payment.total", pay.total, "number") +
      field("Added price", "payment.addedPrice", pay.addedPrice, "number") +
      field("Original amount paid", "payment.pricePaid", pay.pricePaid, "number") +
      getInstallments(pay).map((item, i) =>
        field(`Payment ${i + 1} date`, `payment.installments.${i}.date`, item.date) +
        field(`Payment ${i + 1} amount`, `payment.installments.${i}.amount`, item.amount, "number")).join(""))) }
    ${section("", "Payment screenshots", grid(screenshotSlots(sale).map((slot, i) => `
      <div>
        ${slot.src ? `<img class="details-thumb" src="${escapeHTML(slot.src)}" alt="Screenshot ${i + 1}" data-full>` : ""}
        ${photoField(slot.src ? `Replace screenshot ${i + 1}` : `Add screenshot ${i + 1}`, slot.path)}
      </div>`).join("")))}
    ${section("", "Notes", field("First note", "note", sale.note, "area") +
      Object.entries(sale.notes || {}).map(([key, n]) => field("Added note", `notes.${key}.text`, n.text, "area")).join(""))}
    <div class="paper-actions">
      <button type="button" id="cancelEdit" class="header-logout">Cancel</button>
      <button type="submit" class="save-button">Save changes</button>
    </div>
    <p id="editMessage" class="sales-message"></p>
  </form>`;
}

// shrink photos before saving them in the database
async function shrink(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}

function setPath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  keys.reduce((obj, key) => (obj[key] ??= {}), target)[last] = value;
}

async function saveEdit(form) {
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  try {
    const draft = (await get(ref(db, salePath))).val();
    if (!draft) throw new Error("This record no longer exists.");
    draft.payment = { ...draft.payment };
    const installments = getInstallments(draft.payment);
    if (installments.length) draft.payment.installments = installments;

    // only fields that were changed are written over
    form.querySelectorAll("[data-path]").forEach((input) => {
      if (input.value === input.defaultValue) return;
      setPath(draft, input.dataset.path, input.type === "number" ? Number(input.value) || 0 : input.value.trim());
    });
    for (const input of form.querySelectorAll("[data-image]")) {
      if (input.files[0]) setPath(draft, input.dataset.image, await shrink(input.files[0]));
    }

    if (draft.payment.installments) {
      const list = Object.values(draft.payment.installments).filter((i) => i.date || Number(i.amount));
      draft.payment.installments = list;
      draft.payment.remainingPaid = Math.round(list.reduce((sum, i) => sum + (Number(i.amount) || 0), 0) * 100) / 100;
      draft.payment.paymentDate = list.at(-1)?.date || "";
    }
    const { total, pricePaid, remainingPaid } = paymentValues(draft);
    if (pricePaid + remainingPaid > total + 0.001) throw new Error("Paid amount is more than total sales.");

    await update(ref(db, salePath), draft);
    currentSale = draft;
    closeEditor();
    showMessage("Changes saved.", true);
    await refreshCache(draft);
  } catch (error) {
    $("editMessage").textContent = "Unable to save: " + error.message;
    button.disabled = false;
  }
}

function closeEditor() {
  renderSale(currentSale);
  paymentSection.hidden = false;
  editButton.hidden = false;
}

editButton.addEventListener("click", async () => {
  editButton.disabled = true;
  try {
    const fresh = (await get(ref(db, salePath))).val();
    if (!fresh) return showMessage("This record no longer exists.");
    currentSale = fresh;
    renderEditor(fresh);
    paymentSection.hidden = true;
    editButton.hidden = true;
  } catch (error) {
    showMessage("Unable to open editor: " + error.message);
  } finally {
    editButton.disabled = false;
  }
});

detailsContent.addEventListener("click", (event) => {
  if (event.target.id === "addNote") addNote(event.target);
  if (event.target.id === "cancelEdit") closeEditor();
});
detailsContent.addEventListener("submit", (event) => {
  event.preventDefault();
  saveEdit(event.target);
});

/* ===== LOAD: saved copy first ===== */
function fail(text) {
  detailsContent.textContent = text;
  paymentForm.hidden = true;
}

const isThisRecord = (r) => r.id === recordId && r.ownerUid === ownerUid;

// keep the dashboard's saved copy in step with what we just got
async function refreshCache(sale) {
  const list = await readCache(cacheKey);
  const record = list?.find(isThisRecord);
  if (!record) return;
  record.sale = sale;
  await saveCache(cacheKey, list);
}

// redraw without wiping what the user has started typing
function showSale(sale) {
  const note = $("newNote")?.value || "";
  const typed = [...paymentRows.querySelectorAll(".new-payment input")].map((input) => input.value);

  renderSale(sale);
  editButton.hidden = !isAdmin;

  if (note) $("newNote").value = note;
  paymentRows.querySelectorAll(".new-payment input").forEach((input, i) => {
    input.value = typed[i] || "";
  });
}

async function refreshSale() {
  let before, fresh;

  // if the user saved something while we were fetching, fetch again
  do {
    before = JSON.stringify(currentSale);
    fresh = (await get(ref(db, salePath))).val();
  } while (JSON.stringify(currentSale) !== before);

  if ($("editForm")) return; // don't overwrite an open editor

  if (!fresh) { // deleted since it was cached
    currentSale = null;
    editButton.hidden = true;
    fail("Sales record not found.");
    const list = await readCache(cacheKey);
    if (list) await saveCache(cacheKey, list.filter((r) => !isThisRecord(r)));
    return;
  }

  if (JSON.stringify(fresh) === before) return; // nothing changed

  currentSale = fresh;
  showSale(fresh);
  await refreshCache(fresh);
}

async function loadSale(user) {
  if (!recordId) return fail("No sales record was selected.");
  ownerUid = ownerParam || user.uid;
  salePath = `${node}/${ownerUid}/${recordId}`;
  cacheKey = `${node}:${user.uid}`;

  // 1. show the saved copy right away
  try {
    const saved = (await readCache(cacheKey))?.find(isThisRecord);
    if (saved) {
      currentSale = saved.sale;
      showSale(currentSale);
    }
  } catch (error) {
    console.warn("Cache read failed:", error);
  }

  // 2. then get the latest from Firebase
  try {
    await refreshSale();
  } catch (error) {
    console.error("Loading details error:", error);
    if (currentSale) showMessage("Showing saved copy. Unable to get the latest data.");
    else fail("Unable to load this sales record: " + error.message);
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    await clearCache();
    window.location.replace("login.html");
    return;
  }
  isAdmin = ADMIN_EMAILS.includes((user.email || "").toLowerCase());
  loadSale(user);
});

/* ===== UPDATE PAYMENT (always checks Firebase) ===== */
paymentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentSale) return showMessage("Sales record is not ready.");

  const added = [...paymentRows.querySelectorAll(".new-payment")]
    .map((row) => ({
      date: row.querySelector(".pay-date").value.trim(),
      amount: Number(row.querySelector(".pay-amount").value) || 0
    }))
    .filter((item) => item.date || item.amount);

  if (!added.length || added.some((item) => !item.date || item.amount <= 0)) {
    return showMessage("Enter both a date and an amount.");
  }

  updateButton.disabled = true;
  updateButton.textContent = "Updating...";

  try {
    const fresh = (await get(ref(db, salePath))).val(); // latest saved payments
    if (!fresh) return showMessage("This record no longer exists.");
    const newTotal = added.reduce((sum, item) => sum + item.amount, 0);

    if (newTotal > paymentValues(fresh).outstanding + 0.001) {
      currentSale = fresh;
      renderSale(fresh); // the saved copy was old, show the real balance
      await refreshCache(fresh);
      showMessage("Payment is more than the outstanding balance.");
      return;
    }

    const installments = [...getInstallments(fresh.payment), ...added];
    const changes = {
      installments,
      remainingPaid: Math.round(
        installments.reduce((sum, item) => sum + Number(item.amount), 0) * 100) / 100,
      paymentDate: added[added.length - 1].date
    };

    await update(ref(db, `${salePath}/payment`), changes);
    currentSale = { ...fresh, payment: { ...fresh.payment, ...changes } };
    renderSale(currentSale);
    await refreshCache(currentSale);
    showMessage("Payment saved.", true);
  } catch (error) {
    console.error("Payment update error:", error);
    showMessage("Unable to update payment: " + error.message);
  } finally {
    updateButton.disabled = false;
    updateButton.textContent = "Update payment →";
  }
});