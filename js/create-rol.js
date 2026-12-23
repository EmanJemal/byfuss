import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, push, set } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { fileToBase64 } from "./image-utils.js";

const $ = (id) => document.getElementById(id);
const form = $("salesForm");
const message = $("salesMessage");
const saveButton = $("saveSalesButton");
const productRows = $("productRows");
const num = (value) => Number(value) || 0;
const money = (value) => num(value).toLocaleString("en-US", { maximumFractionDigits: 2 });

onAuthStateChanged(auth, (user) => {
  if (!user) window.location.replace("login.html");
});

function addRow() {
  const row = document.createElement("div");
  row.className = "product-row";
  row.innerHTML = `
    <span class="row-number">${productRows.children.length + 1}</span>
    <input type="text" name="productName" placeholder="የዕቃ ስም">
    <input type="text" name="productCode" placeholder="ኮድ">
    <input type="number" name="quantity" placeholder="ብዛት" min="0" step="any">
    <input type="number" name="unitPrice" placeholder="የአንዱ ዋጋ" min="0" step="0.01">
    <input type="number" name="totalPrice" placeholder="ጠቅላላ ዋጋ" readonly>
    <div class="product-photo-field">
      <label class="photo-upload-button">
        <span class="photo-upload-text">📷 ፎቶ ጨምር</span>
        <input type="file" name="productImage" class="product-image-input" accept="image/*">
      </label>
      <img class="product-image-preview" alt="የዕቃ ፎቶ" hidden>
      <small class="image-upload-status" aria-live="polite">ፎቶ አልተመረጠም</small>
    </div>`;
  productRows.appendChild(row);
}

function calculateTotals() {
  let productTotal = 0;
  productRows.querySelectorAll(".product-row").forEach((row) => {
    const price = num(row.querySelector('[name="unitPrice"]').value);
    const qty = num(row.querySelector('[name="quantity"]').value);
    const lineTotal = price * qty;
    row.querySelector('[name="totalPrice"]').value = price && qty ? lineTotal.toFixed(2) : "";
    productTotal += lineTotal;
  });
  const total = productTotal + num($("addedPrice").value);
  const unpaid = total - num($("pricePaid").value) - num($("remainingPaid").value);
  $("grandTotal").textContent = total.toFixed(2);
  $("priceUnpaid").value = Math.max(0, unpaid).toFixed(2);
}

function showPreview(img, file) {
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  if (file) img.src = URL.createObjectURL(file);
  else img.removeAttribute("src");
  img.hidden = !file;
}

form.addEventListener("change", (event) => {
  const input = event.target;
  if (input.type !== "file") return;
  const file = input.files[0];
  if (input.id === "paymentScreenshot") {
    showPreview($("paymentScreenshotPreview"), file);
    $("screenshotStatus").textContent = file ? `ተመርጧል፦ ${file.name}` : "ፎቶ አልተመረጠም";
    return;
  }
  const field = input.closest(".product-photo-field");
  showPreview(field.querySelector(".product-image-preview"), file);
  field.classList.toggle("has-image", Boolean(file));
  field.querySelector(".photo-upload-text").textContent = file ? "📷 ፎቶ ቀይር" : "📷 ፎቶ ጨምር";
  field.querySelector(".image-upload-status").textContent = file ? "ፎቶ ተመርጧል" : "ፎቶ አልተመረጠም";
});

function buildText(sale) {
  const { total, pricePaid, remainingPaid, addedPrice } = sale.payment;
  const paid = pricePaid + remainingPaid;
  const unpaid = Math.max(0, total - paid);
  const date = sale.date.replace(/\s*(E\.C\.?|ዓ\.ም\.?)$/i, "").replace(/\/\d\d(\d\d)$/, "/$1");
  const lines = [date];
  sale.products.filter((p) => p.name).forEach((p) => {
    lines.push(`${p.name} ${money(p.quantity || 1)} ፍሬ ${money(p.totalPrice)}`);
  });
  if (addedPrice > 0) lines.push(`ተጨማሪ ዋጋ ${money(addedPrice)}`);
  lines.push(`ጠቅላላ ${money(total)}`);
  if (total > 0 && unpaid <= 0.001) lines.push("ሙሉ ተከፍሏል");
  else lines.push(`ቀብድ ${money(paid)}`, `ቀሪ ${money(unpaid)}`);
  return lines.filter(Boolean).join("\n");
}

async function toFile(dataUrl, name) {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}

async function showSaved(sale) {
  const text = buildText(sale);
  const images = sale.products.map((p) => p.image).concat(sale.paymentScreenshot).filter(Boolean);
  const files = await Promise.all(images.map((url, i) => toFile(url, `picture-${i + 1}.jpg`)));

  const button = document.createElement("button");
  button.type = "button";
  button.className = "whatsapp-button";
  button.textContent = files.length ? `ወደ WhatsApp ላክ (${files.length} ፎቶ)` : "ወደ WhatsApp ላክ";
  const hint = document.createElement("div");
  hint.className = "whatsapp-hint";

  button.addEventListener("click", async () => {
    navigator.clipboard?.writeText(text).catch(() => {});
    if (files.length && navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    if (!files.length) return;
    hint.textContent = "ፎቶዎቹን አውርደው በ WhatsApp ያያይዙ፦ ";
    files.forEach((file, i) => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.textContent = `ፎቶ ${i + 1}`;
      hint.append(link, " ");
    });
  });

  message.className = "sales-message success";
  message.replaceChildren("የሽያጭ መዝገቡ ተቀምጧል። ", button, hint);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const user = auth.currentUser;
  message.className = "sales-message";
  if (!user) {
    message.textContent = "አልገቡም። እባክዎ እንደገና ይግቡ።";
    return;
  }
  saveButton.disabled = true;
  saveButton.textContent = "በማስቀመጥ ላይ...";
  message.textContent = "";

  try {
    const rows = [...productRows.querySelectorAll(".product-row")];
    const products = (await Promise.all(rows.map(async (row) => {
      const get = (name) => row.querySelector(`[name="${name}"]`).value.trim();
      return {
        name: get("productName"),
        code: get("productCode"),
        quantity: num(get("quantity")),
        unitPrice: num(get("unitPrice")),
        totalPrice: num(get("totalPrice")),
        image: await fileToBase64(row.querySelector(".product-image-input").files[0])
      };
    }))).filter((p) => p.name || p.code || p.image);

    const addedPrice = num($("addedPrice").value);
    const sale = {
      createdBy: { uid: user.uid, name: user.displayName || user.email.split("@")[0], email: user.email },
      createdAt: Date.now(),
      date: $("salesDate").value.trim(),
      referenceNumber: $("referenceNumber").value.trim(),
      customer: { name: $("customerName").value.trim(), phone: $("customerPhone").value.trim() },
      products,
      payment: {
        total: products.reduce((sum, p) => sum + p.totalPrice, addedPrice),
        addedPrice,
        pricePaid: num($("pricePaid").value),
        paymentDate: $("paymentDate").value.trim(),
        remainingPaid: num($("remainingPaid").value)
      },
      paymentScreenshot: await fileToBase64($("paymentScreenshot").files[0], 1400, 0.75),
      note: $("salesNote").value.trim()
    };

    await set(push(ref(db, `rol/${user.uid}`)), sale);
    await showSaved(sale);

    form.reset();
    productRows.querySelectorAll(".product-photo-field").forEach((field) => {
      field.classList.remove("has-image", "has-error");
      showPreview(field.querySelector("img"), null);
      field.querySelector(".photo-upload-text").textContent = "📷 ፎቶ ጨምር";
      field.querySelector(".image-upload-status").textContent = "ፎቶ አልተመረጠም";
    });
    showPreview($("paymentScreenshotPreview"), null);
    $("screenshotStatus").textContent = "የደንበኛውን ደረሰኝ ወይም ስክሪንሾት ያስገቡ።";
    calculateTotals();
  } catch (error) {
    console.error("Save error:", error);
    message.textContent = /permission.denied/i.test(error.message)
      ? "ማስቀመጥ አልተቻለም፦ ፈቃድ የለዎትም።"
      : "ማስቀመጥ አልተቻለም፦ " + error.message;
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "መዝገቡን አስቀምጥ";
  }
});

$("addProductRow").addEventListener("click", addRow);
form.addEventListener("input", calculateTotals);
addRow();
addRow();
calculateTotals();