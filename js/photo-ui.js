document.addEventListener('change', (event) => {
  const input = event.target;
  if (!input.matches?.('.product-image-input')) return;

  const field   = input.closest('.product-photo-field');
  const status  = field.querySelector('.image-upload-status');
  const preview = field.querySelector('.product-image-preview');
  const text    = field.querySelector('.photo-upload-text');
  const file    = input.files[0];

  if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);

  if (!file || !file.type.startsWith('image/')) {
    input.value = '';
    preview.hidden = true;
    preview.removeAttribute('src');
    delete preview.dataset.url;
    status.textContent = file ? 'Please choose an image' : 'No image selected';
    field.classList.remove('has-image');
    field.classList.toggle('has-error', Boolean(file));
    text.textContent = '📷 Add photo';
    return;
  }

  const url = URL.createObjectURL(file);
  preview.src = url;
  preview.dataset.url = url;
  preview.hidden = false;

  status.textContent = file.name;
  status.title = file.name;
  text.textContent = '🔄 Change photo';
  field.classList.remove('has-error');
  field.classList.add('has-image');
});

const paymentInput = document.getElementById('paymentScreenshot');
const paymentPreview = document.getElementById('paymentScreenshotPreview');

paymentInput?.addEventListener('change', () => {
  const file = paymentInput.files[0];

  if (paymentPreview.dataset.url) URL.revokeObjectURL(paymentPreview.dataset.url);

  if (!file || !file.type.startsWith('image/')) {
    paymentInput.value = '';
    paymentPreview.hidden = true;
    paymentPreview.removeAttribute('src');
    delete paymentPreview.dataset.url;
    return;
  }

  const url = URL.createObjectURL(file);
  paymentPreview.src = url;
  paymentPreview.dataset.url = url;
  paymentPreview.hidden = false;
});

