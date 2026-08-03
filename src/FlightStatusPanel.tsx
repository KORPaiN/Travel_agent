import { useEffect, useState } from 'react'
import { Bell, BellOff, RefreshCw } from 'lucide-react'
import { disableFlightWatch, enableFlightWatch, flightMonitoringConfigured, getFlightWatch, pushPermissionState, refreshFlightWatch, requiresIosInstallation } from './flight-monitor'
import type { FlightWatch, TravelItem } from './types'
import { TurnstileWidget } from './TurnstileWidget'

function time(value?: string) {
  return value ? new Date(value).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '미정'
}

export function FlightStatusPanel({ item, tripName, compact = false, onMessage }: { item: TravelItem; tripName: string; compact?: boolean; onMessage: (message: string) => void }) {
  const [watch, setWatch] = useState<FlightWatch>()
  const [loading, setLoading] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaOpen, setCaptchaOpen] = useState(false)
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim()

  useEffect(() => {
    let active = true
    void getFlightWatch(item.id).then((value) => { if (active) setWatch(value) }).catch(() => undefined)
    return () => { active = false }
  }, [item.id])

  const run = async (operation: () => Promise<FlightWatch | undefined>, success: string | (() => string)) => {
    setLoading(true)
    try { setWatch(await operation()); onMessage(typeof success === 'function' ? success() : success) }
    catch (error) { onMessage(error instanceof Error ? error.message : '항공편 상태를 처리하지 못했습니다.') }
    finally { setLoading(false) }
  }

  if (!flightMonitoringConfigured()) return <div className="flight-status muted-inline">실시간 항공편 기능이 설정되지 않았습니다.</div>
  if (!item.carrierCode || !item.flightNumber) return <div className="flight-status muted-inline">항공사 코드와 편명을 저장하면 실시간 상태를 확인할 수 있습니다.</div>

  if (!watch?.active) {
    const pushUnavailable = pushPermissionState() === 'unsupported' || requiresIosInstallation()
    return <div className={`flight-status ${compact ? 'compact' : ''}`}>
      {requiresIosInstallation() && <p>iPhone 푸시는 홈 화면에 앱을 추가한 뒤 사용할 수 있습니다.</p>}
      {turnstileSiteKey && captchaOpen && <TurnstileWidget siteKey={turnstileSiteKey} onToken={setCaptchaToken}/>} 
      {turnstileSiteKey && !captchaOpen ? <button onClick={() => setCaptchaOpen(true)}><Bell/>{pushUnavailable ? '앱 내 상태 확인 켜기' : '실시간 알림 켜기'}</button> : <button disabled={loading || Boolean(turnstileSiteKey && !captchaToken)} onClick={() => void run(() => enableFlightWatch(item, tripName, captchaToken || undefined), () => pushPermissionState() === 'granted' ? '실시간 항공편 알림을 켰습니다.' : '알림 권한 없이 앱 내 항공편 확인을 켰습니다.')}><Bell/>{loading ? '연결 중' : turnstileSiteKey ? '확인하고 켜기' : pushUnavailable ? '앱 내 상태 확인 켜기' : '실시간 알림 켜기'}</button>}
    </div>
  }

  const latest = watch.latest
  return <div className={`flight-status active ${compact ? 'compact' : ''}`}>
    <div className="flight-status-head"><strong>{latest?.status || '첫 상태 확인 대기 중'}</strong><span>{latest ? `${time(latest.checkedAt)} 확인${latest.stale ? ' · 업데이트 지연' : ''}` : '곧 확인합니다'}</span></div>
    {latest && <div className="flight-facts">
      <span>출발 {time(latest.estimatedDepartureAt || latest.scheduledDepartureAt)}</span>
      <span>도착 {time(latest.estimatedArrivalAt || latest.scheduledArrivalAt)}</span>
      {(latest.departureTerminal || latest.departureGate) && <span>출발 {latest.departureTerminal ? `${latest.departureTerminal} 터미널` : ''} {latest.departureGate ? `${latest.departureGate} 게이트` : ''}</span>}
    </div>}
    <div className="flight-actions">
      <button disabled={loading} onClick={() => void run(() => refreshFlightWatch(item.id), '항공편 상태를 새로 확인했습니다.')}><RefreshCw/>새로고침</button>
      <button disabled={loading} onClick={() => void run(() => disableFlightWatch(item.id), '실시간 항공편 확인을 껐습니다.')}><BellOff/>끄기</button>
    </div>
    <small>운항 정보는 참고용입니다. 공항과 항공사의 공식 안내도 확인하세요.</small>
  </div>
}
