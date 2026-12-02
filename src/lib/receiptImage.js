// Browser-side image clean-up before OCR. Two strategies, because no single one
// wins on every photo: a plain contrast stretch (best on clean, evenly lit receipts)
// and an adaptive threshold (best on shadows and curled paper).

export async function loadImage(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file)
    } catch {
      /* fall through (e.g. HEIC in some browsers) */
    }
  }
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that image'))
    img.src = URL.createObjectURL(file)
  })
}

/**
 * Draw the image scaled so its short side is about `target` px, within a pixel
 * budget. Sizing by the short side keeps the text big enough on long, narrow
 * receipts (sizing by the long side shrank a 3-foot Costco receipt to 600px wide).
 * `rotate` turns it by 90, 180 or 270 degrees (for photos taken sideways).
 */
export function toCanvas(img, { target = 1600, maxPixels = 4.5e6, rotate = 0 } = {}) {
  const scale = Math.min(2, target / Math.min(img.width, img.height), Math.sqrt(maxPixels / (img.width * img.height)))
  const w = Math.round(img.width * scale)
  const h = Math.round(img.height * scale)
  const turned = rotate % 180 !== 0
  const canvas = document.createElement('canvas')
  canvas.width = turned ? h : w
  canvas.height = turned ? w : h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotate * Math.PI) / 180)
  ctx.drawImage(img, -w / 2, -h / 2, w, h)
  return canvas
}

function grayscale(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const px = data.data
  const gray = new Float32Array(canvas.width * canvas.height)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) gray[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
  return { ctx, data, px, gray }
}

/** Grayscale + stretch the darkest pixel to black and the lightest to white. */
export function stretchContrast(canvas) {
  const { ctx, data, px, gray } = grayscale(canvas)
  let min = 255
  let max = 0
  for (const g of gray) {
    if (g < min) min = g
    if (g > max) max = g
  }
  const range = Math.max(1, max - min)
  for (let j = 0; j < gray.length; j++) {
    const v = ((gray[j] - min) / range) * 255
    px[j * 4] = px[j * 4 + 1] = px[j * 4 + 2] = v
  }
  ctx.putImageData(data, 0, 0)
  return canvas
}

/**
 * Bradley adaptive threshold: each pixel is compared with the average of its
 * neighbourhood, so shadows and uneven light don't swallow the text.
 */
export function adaptiveThreshold(canvas, { sensitivity = 0.15, window = 1 / 16 } = {}) {
  const w = canvas.width
  const h = canvas.height
  const { ctx, data, px, gray } = grayscale(canvas)
  const W = w + 1
  const integral = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x]
      integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + row
    }
  }
  const half = Math.max(8, Math.round(Math.max(w, h) * window)) >> 1
  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - half)
    const y2 = Math.min(h - 1, y + half)
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - half)
      const x2 = Math.min(w - 1, x + half)
      const count = (x2 - x1 + 1) * (y2 - y1 + 1)
      const sum = integral[(y2 + 1) * W + x2 + 1] - integral[y1 * W + x2 + 1] - integral[(y2 + 1) * W + x1] + integral[y1 * W + x1]
      const v = gray[y * w + x] * count <= sum * (1 - sensitivity) ? 0 : 255
      const k = (y * w + x) * 4
      px[k] = px[k + 1] = px[k + 2] = v
    }
  }
  ctx.putImageData(data, 0, 0)
  return canvas
}
