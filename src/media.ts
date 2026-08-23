export const attachmentTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const
export const maxAttachmentBytes = 15 * 1024 * 1024

export function isAttachmentType(value: string): value is typeof attachmentTypes[number] {
  return attachmentTypes.some((type) => type === value)
}

export async function resizeImage(file: Blob, maxDimension = 1600, quality = 0.84): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'))
      element.src = url
    })
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('이미지를 처리하지 못했습니다.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('이미지를 저장하지 못했습니다.')), 'image/jpeg', quality))
  } finally {
    URL.revokeObjectURL(url)
  }
}
