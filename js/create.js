import { auth, db } from "./firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  ref,
  push,
  set
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

import { fileToBase64 } from "./image-utils.js";

/* ==============================
   PAGE ELEMENTS
============================== */

const form = document.getElementById("salesForm");
const message = document.getElementById("salesMessage");
const saveButton = document.getElementById("saveSalesButton");
const productRows = document.getElementById("productRows");

/* ==============================
   AUTH PROTECTION
============================== */

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("login.html");
  }
});

/* ==============================
   HELPERS
============================== */

function showMessage(text, success = false) {
  message.textContent = text;
  message.className = success
    ? "sales-message success"
    : "sales-message";
}

function formatMoney(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/* ==============================
   WHATSAPP SHARE
   Format (partly paid):
     10/04/19
     Hd sofa 1 pcs 380,000
     Oval center table 1 pcs 180,000
     Total 560,000
     Kebd 100,000
     Keri 460,000
   Format (fully paid):
     10/04/19
     Hd sofa 1 pcs 380,000
     Total 380,000
     mulu tekefluwal
   Product pictures and the payment screenshot are attached.
============================== */

const LABEL_PAID = "Kebd";
const LABEL_UNPAID = "Keri";
const LABEL_FULLY_PAID = "mulu tekefluwal";

function formatAmount(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    maximumFractionDigits: 2
  });
}

// 10/04/2019 -> 10/04/19
function shortDate(value) {
  const parts = String(value || "")
    .trim()
    .replace(/\s*E\.C\.?$/i, "")
    .split("/");

  if (parts.length === 3 && parts[2].length === 4) {
    parts[2] = parts[2].slice(2);
  }
  return parts.join("/");
}

function buildWhatsAppText(sale) {
  const total = sale.payment.total;
  const paid = sale.payment.pricePaid + sale.payment.remainingPaid;
  const unpaid = Math.max(0, total - paid);
  const isFullyPaid = total > 0 && unpaid <= 0.001;

  const lines = [shortDate(sale.date)];

  sale.products
    .filter((product) => product.name)
    .forEach((product) => {
      const qty = product.quantity || 1;
      lines.push(
        `${product.name} ${formatAmount(qty)} pcs ${formatAmount(product.totalPrice)}`
      );
    });

  if (sale.payment.addedPrice > 0) {
    lines.push(`Added price ${formatAmount(sale.payment.addedPrice)}`);
  }

  lines.push(`Total ${formatAmount(total)}`);

  if (isFullyPaid) {
    lines.push(LABEL_FULLY_PAID);
  } else {
    lines.push(`${LABEL_PAID} ${formatAmount(paid)}`);
    lines.push(`${LABEL_UNPAID} ${formatAmount(unpaid)}`);
  }

  return lines.filter(Boolean).join("\n");
}

// Turns a saved base64 image into a real File that can be shared
async function dataUrlToFile(dataUrl, fileName) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return new File([blob], fileName, { type: blob.type || "image/jpeg" });
}

async function buildShareFiles(sale) {
  const files = [];

  // all payment screenshots first
  const screenshots = Object.keys(sale)
    .filter((key) => /^paymentScreenshot\d*$/.test(key))
    .map((key) => sale[key]);

  for (const [index, image] of screenshots.entries()) {
    files.push(await dataUrlToFile(image, `payment-screenshot-${index + 1}.jpg`));
  }


  for (const [index, product] of sale.products.entries()) {
    if (product.image) {
      const label = (product.name || "").replace(/[^\w\- ]+/g, "").trim() || "product";
      files.push(await dataUrlToFile(product.image, `${label}-${index + 1}.jpg`));
    }
  }

  return files;
}

async function showSavedWithWhatsApp(sale) {
  const text = buildWhatsAppText(sale);
  const files = await buildShareFiles(sale);

  message.textContent = "";
  message.className = "sales-message success";

  const label = document.createElement("span");
  label.textContent = "Sales record saved. ";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "whatsapp-button";
  button.textContent = files.length
    ? `Send to WhatsApp (${files.length} picture${files.length > 1 ? "s" : ""})`
    : "Send to WhatsApp group";

  const hint = document.createElement("div");
  hint.className = "whatsapp-hint";

  button.addEventListener("click", async () => {
    // Copy the text too, so it can be pasted as a caption if WhatsApp drops it
    navigator.clipboard?.writeText(text).catch(() => {});

    // Phones: share the pictures and text straight to WhatsApp
    if (files.length && navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Share error:", error);
      }
    }

    // Fallback: open WhatsApp with the text, offer the pictures as downloads
    window.open(
      "https://wa.me/?text=" + encodeURIComponent(text),
      "_blank",
      "noopener"
    );

    if (files.length) {
      hint.textContent =
        "This browser cannot attach pictures automatically. Download them and attach them in WhatsApp: ";

      files.forEach((file, index) => {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.textContent = `Picture ${index + 1}`;
        hint.append(link, " ");
      });
    }
  });

  message.append(label, button, hint);
}

/* ==============================
   ADD PRODUCT ROW
   (same markup as the rows in create.html, including the photo field)
============================== */

document.getElementById("addProductRow").addEventListener("click", () => {
  const number = productRows.children.length + 1;

  const row = document.createElement("div");
  row.className = "product-row";

  row.innerHTML = `
    <span class="row-number">${number}</span>

    <input type="text" name="productName" placeholder="Product name">
    <input type="text" name="productCode" placeholder="Code">
    <input type="number" name="quantity" placeholder="0" min="0" step="any">
    <input type="number" name="totalPrice" placeholder="0.00" min="0" step="0.01">

    <div class="product-photo-field">
      <label class="photo-upload-button">
        <span class="photo-upload-text">📷 Add photo</span>
        <input
          type="file"
          name="productImage"
          class="product-image-input"
          accept="image/*"
        >
      </label>

      <img class="product-image-preview" alt="Product preview" hidden>

      <small class="image-upload-status" aria-live="polite">No image selected</small>
    </div>
  `;

  productRows.appendChild(row);
});

/* ==============================
   TOTALS
============================== */

function calculateTotals() {
  const productTotal = [...document.querySelectorAll('[name="totalPrice"]')]
    .reduce((sum, input) => sum + (Number(input.value) || 0), 0);

  const addedPrice = Number(document.getElementById("addedPrice").value) || 0;
  const remainingPaid = Number(document.getElementById("remainingPaid").value) || 0;
  const paidInput = document.getElementById("pricePaid");
  const fullPaid = document.getElementById("fullPaid").checked;
  const total = productTotal + addedPrice;

  paidInput.readOnly = fullPaid;
  if (fullPaid) {
    paidInput.value = Math.max(0, total - remainingPaid).toFixed(2);
  }

  const unpaid = total - (Number(paidInput.value) || 0) - remainingPaid;

  document.getElementById("grandTotal").textContent = total.toFixed(2);
  document.getElementById("priceUnpaid").value = Math.max(0, unpaid).toFixed(2);

  return { total, unpaid };
}

form.addEventListener("input", calculateTotals);

document.getElementById("fullPaid").addEventListener("change", (event) => {
  if (!event.target.checked) document.getElementById("pricePaid").value = 0;
  calculateTotals();
});


/* ==============================
   SAVE SALES RECORD
   Structure: createdAt, createdBy, customer, date, note,
   payment, products, referenceNumber
   (plus paymentScreenshot and a photo in each product)
============================== */

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const user = auth.currentUser;

  if (!user) {
    showMessage("You are not signed in. Please log in again.");
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";
  showMessage("");

  try {
    const rows = [...productRows.querySelectorAll(".product-row")];

    const products = await Promise.all(rows.map(async (row) => {
      const file = row.querySelector(".product-image-input")?.files[0];

      return {
        name: row.querySelector('[name="productName"]').value.trim(),
        code: row.querySelector('[name="productCode"]').value.trim(),
        quantity: Number(row.querySelector('[name="quantity"]').value) || 0,
        totalPrice: Number(row.querySelector('[name="totalPrice"]').value) || 0,
        image: await fileToBase64(file)
      };
    }));

    const filledProducts = products.filter(
      (product) => product.name || product.code || product.image
    );

    const shotInput = form.querySelector('input[type="file"]:not([name="productImage"])');

    const shotFiles = window.paymentScreenshots?.length
      ? window.paymentScreenshots
      : [...(shotInput?.files || [])];

    const images = await Promise.all(
      shotFiles.map((file) => fileToBase64(file, 1400, 0.75))
    );
    const screenshots = Object.fromEntries(
      images.map((image, i) => [`paymentScreenshot${i ? i + 1 : ""}`, image])
    );

    const addedPrice = Number(document.getElementById("addedPrice").value) || 0;

    const productsTotal = filledProducts.reduce(
      (sum, product) => sum + product.totalPrice,
      0
    );

    const sale = {
        createdBy: {
          uid: user.uid,
          name: user.email?.toLowerCase() === "semhalberihun090909@gmail.com"
            ? "samhar"
            : (user.displayName || user.email?.split("@")[0] || "Unknown"),
          email: user.email
        },
        createdAt: Date.now(),


      date: document.getElementById("salesDate").value.trim(),
      referenceNumber: document.getElementById("referenceNumber").value.trim(),

      customer: {
        name: document.getElementById("customerName").value.trim(),
        phone: document.getElementById("customerPhone").value.trim()
      },

      
        products: filledProducts,
        notTaken: document.getElementById("notTaken").checked,

      payment: {
        total: productsTotal + addedPrice,
        addedPrice,
        pricePaid: Number(document.getElementById("pricePaid").value) || 0,
        paymentDate: document.getElementById("paymentDate").value.trim(),
        remainingPaid: Number(document.getElementById("remainingPaid").value) || 0
      },

      ...screenshots,
      note: document.getElementById("salesNote").value.trim()
    };

    const newRef = push(ref(db, `sales/${user.uid}`));
    await set(newRef, sale);

    // Show "Saved" + the WhatsApp button (built before the form is cleared)
    await showSavedWithWhatsApp(sale);

    // Clear the form and the photo previews for the next record
    form.reset();
    window.paymentScreenshots?.splice(0);
    document.querySelectorAll(".product-image-preview, .payment-screenshot-preview")
      .forEach((img) => {
        img.hidden = true;
        img.removeAttribute("src");
      });

    document.querySelectorAll(".image-upload-status")
      .forEach((status) => { status.textContent = "No image selected"; });

    document.querySelectorAll(".product-photo-field")
      .forEach((field) => field.classList.remove("has-image", "has-error"));

    document.querySelectorAll(".photo-upload-text")
      .forEach((text) => { text.textContent = "📷 Add photo"; });

    calculateTotals();

  } catch (error) {
    console.error("Save error:", error);
    showMessage("Could not save: " + error.message);
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Save Sales Record";
  }
});

calculateTotals();