const STORAGE_WARNING = '기기 저장 공간이 부족합니다. 전체 백업 후 불필요한 문서를 정리해 주세요.'
const MIN_FREE_BYTES = 50 * 1024 * 1024

export function storageWarningFor({ usage = 0, quota = 0 }: StorageEstimate): string | null {
  if (!quota) return null
  return usage / quota >= 0.8 || quota - usage < MIN_FREE_BYTES ? STORAGE_WARNING : null
}
