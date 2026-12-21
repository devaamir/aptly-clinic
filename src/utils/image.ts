/** The server refuses uploads over this size (multer limit in aptly-server) */
export const MAX_IMAGE_MB = 2
const LIMIT = MAX_IMAGE_MB * 1024 * 1024
/** The server resizes to 1600px on the long side anyway, so shrinking to that size loses nothing */
const LONG_SIDE = 1600

const mbText = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1)

/** True when the file needs shrinking before upload (so the caller can show a loader) */
export const needsCompression = (file: File) => file.size > LIMIT

/**
 * Makes a picture fit the server's size limit. Files under the limit come back untouched.
 * Bigger ones are resized to LONG_SIDE and saved as JPEG, stepping quality down until they fit.
 * Returns the file to upload, or a readable error.
 */
type Prepared = { file: File; error?: undefined } | { file?: undefined; error: string }

/** Shortest time the "Compressing photo…" loader stays up, so it doesn't just flash */
const MIN_LOADER_MS = 800

export const prepareImage = async (file: File): Promise<Prepared> => {
  if (!file.type.startsWith('image/')) return { error: 'Please choose an image file (JPG or PNG).' }
  if (!needsCompression(file)) return { file }
  // Shrinking usually takes ~200ms; hold the result a moment so people see what happened
  const [result] = await Promise.all([compress(file), new Promise(r => setTimeout(r, MIN_LOADER_MS))])
  return result
}

const compress = async (file: File): Promise<Prepared> => {
  try {
    const bitmap = await createImageBitmap(file)
    let scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) { bitmap.close(); throw new Error('no canvas') }
    // Very detailed photos may still be too big at 1600px; then go smaller
    for (let pass = 0; pass < 3; pass++) {
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      ctx.fillStyle = '#fff' // PNGs with transparency become JPEG, so give them a white background
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.85, 0.75, 0.6]) {
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', quality))
        if (blob && blob.size <= LIMIT) {
          bitmap.close()
          const name = file.name.replace(/\.\w+$/, '') + '.jpg'
          return { file: new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }) }
        }
      }
      scale *= 0.7
    }
    bitmap.close()
  } catch { /* e.g. a format this browser can't open (HEIC on Chrome) */ }
  return { error: `This image is ${mbText(file.size)} MB and couldn't be made smaller. Please choose another picture.` }
}

/** A readable message when the picture can't be uploaded, else null (use after prepareImage) */
export const imageFileError = (file: File | null | undefined): string | null => {
  if (!file) return null
  if (!file.type.startsWith('image/')) return 'Please choose an image file (JPG or PNG).'
  if (file.size > LIMIT) return `This image is ${mbText(file.size)} MB. Please choose a picture under ${MAX_IMAGE_MB} MB.`
  return null
}


/** The server keeps logos at 1024px on the long side, so shrinking to that size loses nothing */
const LOGO_LONG_SIDE = 1024

/**
 * prepareImage for logos. Files under the limit (and SVGs) come back untouched. A bigger logo is
 * first resized to LOGO_LONG_SIDE as PNG so transparency is kept; only if that is still too big
 * does it fall back to prepareImage (JPEG on white).
 */
export const prepareLogo = async (file: File): Promise<Prepared> => {
  if (file.type === 'image/svg+xml' || !needsCompression(file)) return { file }
  const started = Date.now()
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, LOGO_LONG_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = ctx ? await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png')) : null
    if (blob && blob.size <= LIMIT) {
      // Same minimum loader time as photos, so the "Compressing" state doesn't just flash
      await new Promise(r => setTimeout(r, Math.max(0, MIN_LOADER_MS - (Date.now() - started))))
      const name = file.name.replace(/\.\w+$/, '') + '.png'
      return { file: new File([blob], name, { type: 'image/png', lastModified: Date.now() }) }
    }
  } catch { /* fall back below */ }
  return prepareImage(file)
}
