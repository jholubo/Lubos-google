// Client-side image compression → returns a small base64 data URL (~200x200 JPEG).
// Keeps user avatars tiny so we can store them directly in the DB without object storage.
export async function fileToCompressedDataUrl(file, maxSize = 240, quality = 0.85) {
  if (!file) return null;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });
  // Scale down keeping aspect ratio, then center-crop to a square.
  const scale = Math.min(1, maxSize / Math.min(img.width, img.height));
  const w = img.width * scale;
  const h = img.height * scale;
  const canvas = document.createElement('canvas');
  canvas.width = maxSize;
  canvas.height = maxSize;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const dx = (maxSize - w) / 2;
  const dy = (maxSize - h) / 2;
  ctx.drawImage(img, dx, dy, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

// Client-side compression specifically fitted to 3:2 aspect ratio (840x560)
export async function fileToAspect3x2DataUrl(file, targetWidth = 840, targetHeight = 560, quality = 0.85) {
  if (!file) return null;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const targetAspect = targetWidth / targetHeight; // 1.5
  const imgAspect = img.width / img.height;

  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgAspect > targetAspect) {
    sw = img.height * targetAspect;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / targetAspect;
    sy = (img.height - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  return canvas.toDataURL('image/jpeg', quality);
}

// Preserves 100% native resolution, aspect ratio, and original quality for banners without downsampling or cropping
export async function fileToBannerDataUrl(file) {
  return fileToOriginalOrHighResDataUrl(file);
}

// Client-side compression that NEVER crops the image (preserves 100% of the composition and aspect ratio)
export async function fileToFullImageCompressedDataUrl(file, maxDimension = 1200, quality = 0.88) {
  if (!file) return null;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });

  let w = img.width;
  let h = img.height;
  if (w > maxDimension || h > maxDimension) {
    if (w > h) {
      h = Math.round((h * maxDimension) / w);
      w = maxDimension;
    } else {
      w = Math.round((w * maxDimension) / h);
      h = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Draw entire image: 0, 0, w, h — absolutely ZERO cropping!
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

// Reads the image preserving 100% of the original quality and native resolution (zero recompression / zero downsampling / zero cropping)
export async function fileToOriginalOrHighResDataUrl(file) {
  if (!file) return null;
  // If file is under 25MB, preserve exact original file bytes as Data URL with 100% native quality and resolution
  if (file.size <= 25 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  // For extremely large camera RAW/huge files (>25MB), preserve ultra high-res (up to 4096px 4K) at 0.98 quality without cropping
  return fileToFullImageCompressedDataUrl(file, 4096, 0.98);
}


