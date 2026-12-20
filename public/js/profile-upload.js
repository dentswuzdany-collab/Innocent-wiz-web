
document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("profileImageForm");
  const input = document.getElementById("profileImageInput");
  const preview = document.getElementById("profilePreview");
  const placeholder = document.getElementById("profilePreviewPlaceholder");
  const status = document.getElementById("uploadStatus");
  const button = document.getElementById("uploadButton");

  if (!form || !input || !preview || !status || !button) {
    return;
  }

  const csrfInput = form.querySelector('input[name="_csrf"]');

  input.addEventListener("change", () => {
    const file = input.files[0];

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
      status.textContent = "Please choose a JPG, PNG or WEBP image.";
      input.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      status.textContent = "The image must not exceed 5 MB.";
      input.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      preview.src = reader.result;
      preview.style.display = "block";

      if (placeholder) {
        placeholder.style.display = "none";
      }
    };

    reader.readAsDataURL(file);

    status.textContent = "Photograph selected. Ready to upload.";
    status.style.color = "#16804a";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const file = input.files[0];

    if (!file) {
      status.textContent = "Please choose a photograph first.";
      return;
    }

    button.disabled = true;
    button.textContent = "Uploading...";
    status.textContent = "Uploading your photograph. Please wait.";
    status.style.color = "#7044d8";

    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: {
          "X-CSRF-Token": csrfInput.value,
          "Accept": "application/json"
        },
        body: new FormData(form)
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Image upload failed.");
      }

      preview.src = result.imageUrl;
      preview.style.display = "block";

      if (placeholder) {
        placeholder.style.display = "none";
      }

      status.textContent = result.message;
      status.style.color = "#16804a";

      input.value = "";

    } catch (error) {
      status.textContent = error.message || "Upload failed. Try again.";
      status.style.color = "#c62828";

    } finally {
      button.disabled = false;
      button.textContent = "Upload Profile Picture";
    }
  });
});
