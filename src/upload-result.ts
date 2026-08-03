export function uploadResultMessage(savedCount: number, errors: string[]): string {
  if (!savedCount) return errors.join(' ')
  const success = `${savedCount}개 문서를 저장했습니다.`
  return errors.length ? `${success} ${errors.join(' ')}` : success
}
