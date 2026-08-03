import { useEffect, useMemo, useState } from 'react'
import { Clock, CloudSun, MapPin, Navigation, RefreshCw, Umbrella } from 'lucide-react'
import { directionsUrl } from './maps'
import type { DailyWeatherBrief, TripBundle, WeatherBrief } from './types'
import { getDailyWeather, getHourlyWeather, weatherLabel } from './weather'
import { FlightStatusPanel } from './FlightStatusPanel'

function countdown(startsAt: string, now: Date) {
  const minutes = Math.ceil((new Date(startsAt).getTime() - now.getTime()) / 60_000)
  if (minutes <= 0) return '곧 시작'
  if (minutes < 60) return `${minutes}분 후`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}시간 ${rest}분 후` : `${hours}시간 후`
}

function WeatherRow({ weather }: { weather: DailyWeatherBrief }) {
  const date = new Date(`${weather.date}T12:00:00`).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' })
  return <div className="weather-row"><div><strong>{date}</strong><small>{weather.location || '장소 좌표 필요'}</small></div>
    {weather.missingLocation ? <span className="weather-missing">일정에서 지도 위치를 추가해 주세요</span> : <div className="weather-values"><span>{weatherLabel(weather.weatherCode)}</span><b>{Math.round(weather.temperatureMin!)}° / {Math.round(weather.temperatureMax!)}°</b><span><Umbrella/> {Math.round(weather.precipitationProbability ?? 0)}%</span></div>}
  </div>
}

export function TodayBriefing({ bundle, onMessage }: { bundle: TripBundle; onMessage: (message: string) => void }) {
  const [now, setNow] = useState(new Date())
  const [daily, setDaily] = useState<DailyWeatherBrief[]>([])
  const [hourly, setHourly] = useState<WeatherBrief>()
  const [weatherError, setWeatherError] = useState('')
  const [loading, setLoading] = useState(false)
  const next = useMemo(() => bundle.items.find((item) => new Date(item.startsAt).getTime() >= now.getTime()), [bundle.items, now])

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const loadWeather = async () => {
    setLoading(true); setWeatherError('')
    try {
      const [days, hour] = await Promise.all([getDailyWeather(bundle.trip, bundle.items), next ? getHourlyWeather(next).catch(() => undefined) : Promise.resolve(undefined)])
      setDaily(days); setHourly(hour)
    } catch { setWeatherError('날씨를 불러오지 못했습니다.'); setDaily([]); setHourly(undefined) }
    finally { setLoading(false) }
  }

  useEffect(() => { void loadWeather() }, [bundle.trip.id, bundle.trip.updatedAt, next?.id]) // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect

  return <>
    <section className="section briefing-section"><div className="section-title"><h2>다음 일정</h2></div>
      {next ? <div className="briefing card">
        <div className="briefing-main"><span className={`kind-icon ${next.kind}`}>{next.kind === 'flight' ? '✈' : <MapPin/>}</span><div><small>{countdown(next.startsAt, now)} · {new Date(next.startsAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</small><strong>{next.title}</strong><span>{next.location || '장소 미등록'}</span></div></div>
        {hourly && <div className="hourly-weather"><CloudSun/><span>{weatherLabel(hourly.weatherCode)} · {Math.round(hourly.temperature)}°</span><small>체감 {Math.round(hourly.apparentTemperature)}° · 비 {Math.round(hourly.precipitationProbability)}%{hourly.stale ? ' · 이전 정보' : ''}</small></div>}
        {next.latitude != null && next.longitude != null && <div className="briefing-directions"><Navigation/>{(['google', 'kakao', 'naver'] as const).map((provider) => <a key={provider} target="_blank" rel="noreferrer" href={directionsUrl(provider, 'transit', next.latitude!, next.longitude!, next.title)}>{provider === 'google' ? 'Google' : provider === 'kakao' ? '카카오' : '네이버'}</a>)}</div>}
        {next.kind === 'flight' && <FlightStatusPanel item={next} tripName={bundle.trip.name} compact onMessage={onMessage}/>} 
      </div> : <p className="muted card"><Clock/> 오늘 남은 일정이 없습니다.</p>}
    </section>
    <section className="section"><div className="section-title"><h2>여행 날씨</h2><button className="text-button" disabled={loading} onClick={() => void loadWeather()}><RefreshCw/> {loading ? '확인 중' : '새로고침'}</button></div>
      {weatherError ? <div className="muted card">{weatherError}</div> : <div className="weather-list card">{daily.map((weather) => <WeatherRow key={weather.date} weather={weather}/>)}</div>}
      {daily.some((weather) => weather.stale) && <p className="weather-note">오프라인이라 최근 날씨를 표시하고 있습니다.</p>}
    </section>
  </>
}
