import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell, CalendarDays, Camera, ChevronDown, ChevronLeft, ChevronRight, Download,
  FileText, HelpCircle, Map as MapIcon, MapPin, Navigation, Plane, Plus, Settings, Share2, Trash2, Upload, X,
} from 'lucide-react'
import {
  allBundles, clearDatabase, deleteAttachment, deleteItem, deleteTrip, getTripBundle, listTrips,
  renameAttachment, replaceBundle, saveAttachment, saveItem, saveTrip,
} from './db'
import { directionsUrl, geocode, safeExternalUrl, type GeocodeResult } from './maps'
import { exportBackup, exportBundle, importBackup, importBundle } from './share'
import { exportJson, importJson } from './json-backup'
import { storageWarningFor } from './storage'
import {
  itemCategories, nowIso, newId, transportModes, type Attachment, type ItemCategory, type ItemKind,
  type TravelItem, type Trip, type TripBundle,
} from './types'
import { uploadResultMessage } from './upload-result'
import { disableFlightWatch, disableTripWatches, normalizeFlightFields } from './flight-monitor'
import { FlightStatusPanel } from './FlightStatusPanel'
import { TodayBriefing } from './TodayBriefing'
import { OverviewMap } from './OverviewMap'
import { calendarBlob } from './calendar'
import { alarmKey, dueAlarms, readFiredAlarms, writeFiredAlarms } from './alarms'
import { cityForDate, dateRange, dDayLabel, itemsForDate, localDateKey, normalizeItem, normalizeTrip, tripDuration } from './trip-utils'
import { isAttachmentType, maxAttachmentBytes, resizeImage } from './media'
import { sha256 } from './security'
import { sampleBundle } from './sample-data'
import './App.css'

type Page = 'schedule' | 'overview'
type Sheet = 'trips' | 'settings' | 'help' | null

const categoryEmoji: Record<ItemCategory, string> = { 항공: '✈️', 숙소: '🏨', 식당: '🍽️', 카페: '☕', 명소: '📍', 이동: '🚆', 쇼핑: '🛍️', 기타: '✨' }
const categoryClass: Record<ItemCategory, string> = { 항공: 'flight', 숙소: 'stay', 식당: 'food', 카페: 'cafe', 명소: 'spot', 이동: 'move', 쇼핑: 'shop', 기타: 'other' }

function blankTrip(): Trip {
  const today = localDateKey(); const id = newId(); const now = nowIso()
  return { id, name: '', destination: '', subtitle: '2인', cityByDate: { [today]: '' }, startsOn: today, endsOn: today, sourceTripId: id, revision: 1, readOnly: false, createdAt: now, updatedAt: now }
}

function blankItem(tripId: string, date: string, category: ItemCategory = '기타'): TravelItem {
  const now = nowIso(); const kind: ItemKind = category === '항공' ? 'flight' : category === '숙소' ? 'hotel' : 'schedule'
  return { id: newId(), tripId, kind, category, title: '', startsAt: `${date}T09:00`, attachmentIds: [], createdAt: now, updatedAt: now }
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function openBlob(file: Attachment) {
  const url = URL.createObjectURL(file.blob); window.open(url, '_blank', 'noopener,noreferrer'); setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function prettyDate(date: string, weekday = false) {
  return new Date(`${date}T12:00:00`).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: weekday ? 'short' : undefined })
}

function beep() {
  try {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return
    const context = new AudioContextClass(); const oscillator = context.createOscillator(); const gain = context.createGain()
    oscillator.frequency.value = 880; gain.gain.setValueAtTime(0.12, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.35)
    oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.35)
  } catch { /* 화면 알림은 유지한다. */ }
}

function useCoverUrl(bundle?: TripBundle) {
  const file = bundle?.attachments.find((attachment) => attachment.id === bundle.trip.coverAttachmentId)
  const url = useMemo(() => file ? URL.createObjectURL(file.blob) : '', [file])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

export default function App() {
  const [page, setPage] = useState<Page>('schedule')
  const [trips, setTrips] = useState<Trip[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [bundle, setBundle] = useState<TripBundle>()
  const [selectedDate, setSelectedDate] = useState('')
  const [tripDraft, setTripDraft] = useState<Trip | null>(null)
  const [itemDraft, setItemDraft] = useState<TravelItem | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [shareSelection, setShareSelection] = useState<string[] | null>(null)
  const [message, setMessage] = useState('')
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const [highlightedItemId, setHighlightedItemId] = useState(() => new URLSearchParams(location.search).get('item') || '')
  const firedAlarms = useRef(readFiredAlarms(typeof localStorage === 'undefined' ? undefined : localStorage))
  const coverUrl = useCoverUrl(bundle)

  const show = useCallback((text: string) => {
    setMessage(text); window.setTimeout(() => setMessage((current) => current === text ? '' : current), 3400)
  }, [])

  const load = useCallback(async (preferred?: string) => {
    const nextTrips = await listTrips()
    const preferredExists = preferred && nextTrips.some((trip) => trip.id === preferred)
    const selectedExists = selectedId && nextTrips.some((trip) => trip.id === selectedId)
    const id = preferredExists ? preferred! : selectedExists ? selectedId : nextTrips[0]?.id ?? ''
    setTrips(nextTrips); setSelectedId(id); setBundle(id ? await getTripBundle(id) : undefined)
  }, [selectedId])

  useEffect(() => {
    let active = true
    void (async () => {
      let nextTrips = await listTrips(); let seeded = false
      try { seeded = localStorage.getItem('jplanner-initialized') === '1' } catch { /* 계속 */ }
      if (!nextTrips.length && !seeded) {
        const sample = sampleBundle(); await replaceBundle(sample); nextTrips = [sample.trip]
        try { localStorage.setItem('jplanner-initialized', '1') } catch { /* IndexedDB 시드는 저장됐다. */ }
      }
      if (!active) return
      const queryId = new URLSearchParams(location.search).get('trip')
      const id = queryId && nextTrips.some((trip) => trip.id === queryId) ? queryId : nextTrips[0]?.id ?? ''
      setTrips(nextTrips); setSelectedId(id); setBundle(id ? await getTripBundle(id) : undefined)
    })()
    return () => { active = false }
  }, [])

  const modalOpen = Boolean(sheet || tripDraft || itemDraft || shareSelection)
  useEffect(() => {
    if (!modalOpen) return
    const previous = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [modalOpen])

  const checkStorage = useCallback(async () => {
    try { const estimate = await navigator.storage?.estimate(); if (estimate) setStorageWarning(storageWarningFor(estimate)) } catch { /* 지원하지 않는 브라우저 */ }
  }, [])
  useEffect(() => { void checkStorage() }, [checkStorage]) // eslint-disable-line react-hooks/set-state-in-effect

  useEffect(() => {
    const check = () => {
      const due = dueAlarms(bundle?.items ?? [], firedAlarms.current)
      for (const item of due) {
        firedAlarms.current.add(alarmKey(item)); writeFiredAlarms(firedAlarms.current, localStorage); beep(); show(`⏰ ${item.title} · ${item.alarm}`)
        if ('Notification' in window && Notification.permission === 'granted') void new Notification('여행플래너 일정 알림', { body: `${item.alarm} · ${item.title}`, icon: `${import.meta.env.BASE_URL}icon.svg`, tag: `schedule-${alarmKey(item)}` })
      }
    }
    check(); const timer = window.setInterval(check, 15_000); return () => window.clearInterval(timer)
  }, [bundle?.items, show])

  async function submitTrip(event: React.FormEvent) {
    event.preventDefault(); if (!tripDraft) return
    if (!tripDraft.name.trim() || !tripDraft.destination.trim()) return show('여행 이름과 대표 도시를 입력해 주세요.')
    if (tripDraft.endsOn < tripDraft.startsOn) return show('종료일은 시작일보다 빠를 수 없습니다.')
    const existing = trips.some((trip) => trip.id === tripDraft.id)
    const normalized = normalizeTrip({ ...tripDraft, revision: existing ? tripDraft.revision + 1 : tripDraft.revision, updatedAt: nowIso() })
    await saveTrip(normalized); setTripDraft(null); await load(normalized.id); show('여행을 저장했습니다.')
  }

  async function makeAttachment(file: File, tripId: string, role: 'document' | 'cover' = 'document') {
    if (!isAttachmentType(file.type)) throw new Error(`${file.name}: 지원하지 않는 형식입니다.`)
    if (file.size > maxAttachmentBytes) throw new Error(`${file.name}: 15MB를 넘습니다.`)
    const blob = file.type.startsWith('image/') ? await resizeImage(file, role === 'cover' ? 1800 : 1500) : file
    return { id: newId(), tripId, name: file.name, type: blob.type, size: blob.size, blob, checksum: await sha256(blob), role } satisfies Attachment
  }

  async function submitItem(event: React.FormEvent, files: File[]) {
    event.preventDefault(); if (!itemDraft || !itemDraft.title.trim()) return show('일정 이름을 입력해 주세요.')
    let normalized = normalizeItem(itemDraft)
    if (normalized.kind === 'flight' && (normalized.carrierCode || normalized.flightNumber)) {
      try { normalized = { ...normalized, ...normalizeFlightFields(normalized) } }
      catch (error) { return show(error instanceof Error ? error.message : '항공편 정보를 확인해 주세요.') }
    }
    if (normalized.kind === 'flight') normalized = { ...normalized, departureAirportCode: normalized.departureAirportCode?.trim().toUpperCase() || undefined, arrivalAirportCode: normalized.arrivalAirportCode?.trim().toUpperCase() || undefined }
    let geocodeFailed = false
    if (normalized.latitude == null && normalized.longitude == null && normalized.location?.trim()) {
      try { const result = (await geocode(normalized.location))[0]; if (result) normalized = { ...normalized, latitude: Number(result.lat), longitude: Number(result.lon) } }
      catch { geocodeFailed = true }
    }
    const errors: string[] = []; const ids = [...normalized.attachmentIds]
    for (const file of files) {
      try { const attachment = await makeAttachment(file, normalized.tripId); await saveAttachment(attachment); ids.push(attachment.id) }
      catch (error) { errors.push(error instanceof Error ? error.message : `${file.name}: 저장 실패`) }
    }
    await saveItem({ ...normalized, attachmentIds: ids, updatedAt: nowIso() })
    if (bundle && !bundle.trip.readOnly) await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
    setItemDraft(null); await load(normalized.tripId); await checkStorage()
    show([`${normalized.category} 일정을 저장했습니다.`, geocodeFailed ? '좌표는 찾지 못했습니다.' : '', errors.join(' ')].filter(Boolean).join(' '))
  }

  async function removeItem(item: TravelItem) {
    if (!window.confirm(`“${item.title}” 일정을 삭제할까요?`)) return
    if (item.kind === 'flight') try { await disableFlightWatch(item.id) } catch { /* 로컬 삭제 우선 */ }
    await deleteItem(item.id); await load(item.tripId); show('일정을 삭제했습니다.')
  }

  async function uploadDocuments(files: FileList | null, ownerId: string) {
    if (!files || !bundle || bundle.trip.readOnly || !ownerId) return
    const owner = bundle.items.find((item) => item.id === ownerId); if (!owner) return show('문서를 연결할 일정을 선택해 주세요.')
    const errors: string[] = []; const ids = [...owner.attachmentIds]; let savedCount = 0
    for (const file of Array.from(files)) {
      try { const attachment = await makeAttachment(file, bundle.trip.id); await saveAttachment(attachment); ids.push(attachment.id); savedCount += 1 }
      catch (error) { errors.push(error instanceof Error ? error.message : `${file.name}: 저장 실패`) }
    }
    if (savedCount) {
      await saveItem({ ...owner, attachmentIds: ids, updatedAt: nowIso() }); await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
      await load(bundle.trip.id); await checkStorage()
    }
    show(uploadResultMessage(savedCount, errors))
  }

  async function uploadCover(file?: File) {
    if (!file || !bundle || bundle.trip.readOnly) return
    try {
      const attachment = await makeAttachment(file, bundle.trip.id, 'cover'); await saveAttachment(attachment); const previous = bundle.trip.coverAttachmentId
      await saveTrip({ ...bundle.trip, coverAttachmentId: attachment.id, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
      if (previous) await deleteAttachment(bundle.trip.id, previous)
      await load(bundle.trip.id); show('배경 사진을 바꿨습니다.')
    } catch (error) { show(error instanceof Error ? error.message : '배경 사진을 저장하지 못했습니다.') }
  }

  async function renameFile(file: Attachment) {
    if (!bundle || bundle.trip.readOnly) return
    const name = window.prompt('표시할 문서 이름을 입력하세요.', file.name)?.trim(); if (!name || name === file.name) return
    if (!await renameAttachment(bundle.trip.id, file.id, name)) return show('현재 여행의 문서를 찾지 못했습니다.')
    await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() }); await load(bundle.trip.id); show('문서 이름을 바꿨습니다.')
  }

  async function removeFile(file: Attachment) {
    if (!bundle || bundle.trip.readOnly || !window.confirm(`“${file.name}” 문서를 삭제할까요?`)) return
    if (!await deleteAttachment(bundle.trip.id, file.id)) return show('현재 여행의 문서를 찾지 못했습니다.')
    await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() }); await load(bundle.trip.id); show('문서를 삭제했습니다.')
  }

  async function removeTrip(target: Trip) {
    if (trips.length <= 1) return
    try { await disableTripWatches(target.id) } catch { /* 로컬 삭제 우선 */ }
    await deleteTrip(target.id); await load(target.id === selectedId ? undefined : selectedId); show('여행을 삭제했습니다.')
  }

  async function shareTrip(selectedIds: string[]) {
    if (!bundle) return
    const password = window.prompt('공유 파일 암호를 입력하세요. 암호는 파일과 따로 전달하세요.'); if (!password) return
    setShareSelection(null)
    const blob = await exportBundle(bundle, password, selectedIds); const file = new File([blob], `${bundle.trip.name}.travelagent`, { type: blob.type })
    if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ title: bundle.trip.name, files: [file] })
    else saveBlob(blob, `${bundle.trip.name}.travelagent`)
    show('암호화된 여행 파일을 만들었습니다.')
  }

  async function handleImport(file?: File) {
    if (!file) return
    try {
      if (file.name.endsWith('.json')) {
        const bundles = await importJson(file); for (const incoming of bundles) await replaceBundle(incoming)
        await load(bundles[0]?.trip.id); return show(`${bundles.length}개 여행을 JSON에서 가져왔습니다.`)
      }
      const password = window.prompt('파일 암호를 입력하세요.'); if (!password) return
      if (file.name.endsWith('.zip')) {
        const bundles = await importBackup(file, password); for (const incoming of bundles) await replaceBundle(incoming)
        await load(bundles[0]?.trip.id); await checkStorage(); return show(`${bundles.length}개 여행을 복원했습니다.`)
      }
      const incoming = await importBundle(file, password); const existing = trips.find((trip) => trip.sourceTripId === incoming.trip.sourceTripId)
      if (existing && existing.revision >= incoming.trip.revision) return show('같거나 더 최신인 여행이 이미 있습니다.')
      if (existing && !window.confirm(`더 최신인 공유본입니다. “${existing.name}”을 교체할까요?`)) return
      await replaceBundle(incoming, existing?.id); await load(incoming.trip.id); await checkStorage(); show('읽기 전용 공유본을 가져왔습니다.')
    } catch (error) { show(error instanceof Error ? error.message : '파일을 가져오지 못했습니다.') }
  }

  async function cloneShared() {
    if (!bundle) return
    const id = newId(); const now = nowIso(); const attachmentIds = new Map(bundle.attachments.map((file) => [file.id, newId()]))
    const clone: TripBundle = {
      trip: { ...bundle.trip, id, name: `${bundle.trip.name} 내 사본`, coverAttachmentId: bundle.trip.coverAttachmentId ? attachmentIds.get(bundle.trip.coverAttachmentId) : undefined, readOnly: false, sharedAt: undefined, createdAt: now, updatedAt: now },
      items: bundle.items.map((item) => ({ ...item, id: newId(), tripId: id, attachmentIds: item.attachmentIds.flatMap((fileId) => { const mapped = attachmentIds.get(fileId); return mapped ? [mapped] : [] }), createdAt: now, updatedAt: now })),
      attachments: bundle.attachments.map((file) => ({ ...file, id: attachmentIds.get(file.id)!, tripId: id })),
    }
    await replaceBundle(clone); await load(id); setSheet(null); show('편집할 수 있는 내 사본을 만들었습니다.')
  }

  async function backup() {
    const password = window.prompt('전체 백업 암호를 입력하세요.'); if (!password) return
    saveBlob(await exportBackup(await allBundles(), password), `여행플래너-백업-${localDateKey()}.zip`)
  }

  async function jsonBackup() { saveBlob(await exportJson(await allBundles()), `여행플래너-${localDateKey()}.json`) }

  async function resetAll() {
    for (const trip of trips) try { await disableTripWatches(trip.id) } catch { /* 로컬 초기화 우선 */ }
    await clearDatabase(); try { localStorage.setItem('jplanner-initialized', '1') } catch { /* 계속 */ }
    setTrips([]); setSelectedId(''); setBundle(undefined); setSheet(null); show('모든 로컬 데이터를 초기화했습니다.')
  }

  async function requestNotifications() {
    if (!('Notification' in window)) return show('이 브라우저는 알림을 지원하지 않습니다.')
    const permission = await Notification.requestPermission(); show(permission === 'granted' ? '일정 알림 권한을 허용했습니다.' : '알림 권한이 허용되지 않았습니다.')
  }

  function openItemFromMap(item: TravelItem) {
    setPage('schedule'); setSelectedDate(item.startsAt.slice(0, 10)); setHighlightedItemId(item.id)
    window.setTimeout(() => document.getElementById(`item-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
    window.setTimeout(() => setHighlightedItemId(''), 2200)
  }

  const tripDates = bundle ? dateRange(bundle.trip.startsOn, bundle.trip.endsOn) : []
  const today = localDateKey()
  const activeDate = tripDates.includes(selectedDate) ? selectedDate : tripDates.includes(today) ? today : tripDates[0] ?? ''
  const duration = bundle ? tripDuration(bundle.trip) : { nights: 0, days: 0 }

  return <div className="app-shell">
    <header className="topbar"><button className="brand" onClick={() => setPage('schedule')} aria-label="여행플래너 일정으로 이동"><span>여</span><strong>행플래너</strong></button><div className="topbar-actions"><button className="icon-button" aria-label="사용법" onClick={() => setSheet('help')}><HelpCircle/></button><button className="trip-trigger" onClick={() => setSheet('trips')}>{bundle?.trip.name || '여행 선택'}<ChevronDown/></button><button className="icon-button add" aria-label="새 여행 만들기" onClick={() => setTripDraft(blankTrip())}><Plus/></button></div></header>
    {message && <div className="toast" role="status">{message}</div>}{storageWarning && <div className="storage-warning" role="alert">{storageWarning}</div>}
    {!bundle ? <main><EmptyState onAdd={() => setTripDraft(blankTrip())}/></main> : <>
      <section className={`trip-hero ${coverUrl ? 'has-cover' : ''}`} style={coverUrl ? { backgroundImage: `linear-gradient(90deg, rgba(11,35,61,.82), rgba(11,35,61,.38)), url(${coverUrl})` } : undefined}><div><span className="hero-label">{cityForDate(bundle.trip, activeDate || bundle.trip.startsOn)} · {bundle.trip.startsOn.slice(0, 4)}</span><h1>{bundle.trip.name}</h1><p>{prettyDate(bundle.trip.startsOn, true)} – {prettyDate(bundle.trip.endsOn, true)} · {duration.nights}박 {duration.days}일{bundle.trip.subtitle ? ` · ${bundle.trip.subtitle}` : ''}</p></div><span className="dday">{dDayLabel(bundle.trip)}</span>{!bundle.trip.readOnly && <label className="camera-button" aria-label="배경 사진 변경"><Camera/><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { void uploadCover(event.target.files?.[0]); event.target.value = '' }}/></label>}</section>
      {bundle.trip.readOnly && <div className="readonly">공유받은 읽기 전용 여행입니다. 여행 목록에서 내 사본을 만들 수 있어요.</div>}
      <div className="page-tabs" role="tablist"><button role="tab" aria-selected={page === 'schedule'} className={page === 'schedule' ? 'active' : ''} onClick={() => setPage('schedule')}>일정</button><button role="tab" aria-selected={page === 'overview'} className={page === 'overview' ? 'active' : ''} onClick={() => setPage('overview')}>오버뷰</button></div>
      <DateTabs dates={tripDates} trip={bundle.trip} selected={activeDate} onSelect={(date) => { const first = itemsForDate(bundle.items, date)[0]; setSelectedDate(date); setHighlightedItemId(first?.id ?? ''); window.setTimeout(() => document.getElementById(first ? `item-${first.id}` : 'day-content')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80); window.setTimeout(() => setHighlightedItemId(''), 2200) }}/>
      <main id="day-content">{page === 'schedule' ? <SchedulePage key={activeDate} bundle={bundle} date={activeDate} highlightedItemId={highlightedItemId} onAdd={(category) => setItemDraft(blankItem(bundle.trip.id, activeDate, category))} onEdit={setItemDraft} onDelete={(item) => void removeItem(item)} onUpload={uploadDocuments} onRename={(file) => void renameFile(file)} onDeleteFile={(file) => void removeFile(file)} onMessage={show}/> : <OverviewPage key={activeDate} bundle={bundle} date={activeDate} onOpenItem={openItemFromMap}/>}</main>
      <nav className="action-bar" aria-label="일정 작업">{!bundle.trip.readOnly && <button className="primary-action" onClick={() => setItemDraft(blankItem(bundle.trip.id, activeDate))}><Plus/>일정 추가</button>}<button onClick={() => setSheet('settings')}><Settings/>설정</button></nav>
    </>}
    {sheet === 'trips' && <TripsSheet trips={trips} selectedId={selectedId} onClose={() => setSheet(null)} onSelect={(id) => { void load(id); setSheet(null) }} onAdd={() => { setSheet(null); setTripDraft(blankTrip()) }} onEdit={(trip) => { setSheet(null); setTripDraft(trip) }} onDelete={(trip) => void removeTrip(trip)} onClone={() => void cloneShared()}/>}
    {sheet === 'settings' && bundle && <SettingsSheet bundle={bundle} onClose={() => setSheet(null)} onEdit={() => { setSheet(null); setTripDraft(bundle.trip) }} onCover={uploadCover} onNotify={() => void requestNotifications()} onCalendar={() => saveBlob(calendarBlob(bundle.items, bundle.trip.name), `${bundle.trip.name}.ics`)} onJson={() => void jsonBackup()} onBackup={() => void backup()} onImport={handleImport} onShare={() => { setSheet(null); setShareSelection([]) }} onReset={() => void resetAll()} onHelp={() => setSheet('help')}/>}
    {sheet === 'help' && <HelpSheet onClose={() => setSheet(null)}/>}
    {tripDraft && <TripForm draft={tripDraft} onChange={setTripDraft} onSubmit={submitTrip} onClose={() => setTripDraft(null)}/>}
    {itemDraft && <ItemForm draft={itemDraft} trip={bundle?.trip} onChange={setItemDraft} onSubmit={submitItem} onClose={() => setItemDraft(null)}/>}
    {bundle && shareSelection && <ShareForm attachments={bundle.attachments} selectedIds={shareSelection} onChange={setShareSelection} onSubmit={() => void shareTrip(shareSelection)} onClose={() => setShareSelection(null)}/>}
  </div>
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return <section className="empty card"><div className="illustration"><Plane/></div><h2>첫 여행을 준비해 볼까요?</h2><p>날짜별 일정과 예약 문서, 이동 경로를 기기 안에 안전하게 보관하세요.</p><button className="primary" onClick={onAdd}><Plus/>여행 만들기</button></section>
}

function DateTabs({ dates, trip, selected, onSelect }: { dates: string[]; trip: Trip; selected: string; onSelect: (date: string) => void }) {
  return <div className="date-tabs" aria-label="여행 날짜">{dates.map((date) => { const parsed = new Date(`${date}T12:00:00`); return <button key={date} className={selected === date ? 'active' : ''} onClick={() => onSelect(date)}><small>{parsed.toLocaleDateString('ko-KR', { weekday: 'short' })}</small><strong>{parsed.getMonth() + 1}.{parsed.getDate()}</strong><span>{cityForDate(trip, date)}</span></button> })}</div>
}

function SchedulePage({ bundle, date, highlightedItemId, onAdd, onEdit, onDelete, onUpload, onRename, onDeleteFile, onMessage }: {
  bundle: TripBundle; date: string; highlightedItemId: string; onAdd: (category: ItemCategory) => void; onEdit: (item: TravelItem) => void; onDelete: (item: TravelItem) => void;
  onUpload: (files: FileList | null, ownerId: string) => void; onRename: (file: Attachment) => void; onDeleteFile: (file: Attachment) => void; onMessage: (message: string) => void
}) {
  const dayItems = itemsForDate(bundle.items, date); const flights = dayItems.filter((item) => item.kind === 'flight' || item.category === '항공'); const others = dayItems.filter((item) => !flights.includes(item))
  const [documentOwnerId, setDocumentOwnerId] = useState(dayItems[0]?.id ?? bundle.items[0]?.id ?? '')
  const attachTo = (item: TravelItem) => { setDocumentOwnerId(item.id); document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return <><section className="day-heading"><div><span>{prettyDate(date, true)}</span><h2>{cityForDate(bundle.trip, date)} 일정</h2></div>{!bundle.trip.readOnly && <button onClick={() => onAdd('기타')}><Plus/>추가</button>}</section><details className="briefing-panel"><summary>오늘 브리핑 · 다음 일정과 날씨</summary><TodayBriefing bundle={bundle} onMessage={onMessage}/></details>{flights.length > 0 && <section className="section"><div className="section-title"><h2>항공편</h2>{!bundle.trip.readOnly && <button className="text-button" onClick={() => onAdd('항공')}><Plus/>추가</button>}</div>{flights.map((item) => <FlightCard key={item.id} item={item} bundle={bundle} highlighted={highlightedItemId === item.id} onAttach={attachTo} onEdit={onEdit} onDelete={onDelete} onMessage={onMessage}/>)}</section>}<DocumentsSection bundle={bundle} ownerId={documentOwnerId} onOwnerChange={setDocumentOwnerId} onUpload={onUpload} onRename={onRename} onDelete={onDeleteFile}/><section className="section"><div className="section-title"><h2>시간별 일정</h2>{!bundle.trip.readOnly && <div className="category-add">{(['식당', '카페', '명소'] as ItemCategory[]).map((category) => <button key={category} onClick={() => onAdd(category)}>{categoryEmoji[category]}</button>)}</div>}</div>{others.length ? <div className="schedule-list">{others.map((item) => <ScheduleCard key={item.id} item={item} bundle={bundle} highlighted={highlightedItemId === item.id} onAttach={attachTo} onEdit={onEdit} onDelete={onDelete}/>)}</div> : <div className="empty-day card"><span>🗓️</span><strong>아직 일정이 없어요</strong><p>가고 싶은 장소와 시간을 추가해 보세요.</p></div>}</section></>
}

function FlightCard({ item, bundle, highlighted, onAttach, onEdit, onDelete, onMessage }: { item: TravelItem; bundle: TripBundle; highlighted: boolean; onAttach: (item: TravelItem) => void; onEdit: (item: TravelItem) => void; onDelete: (item: TravelItem) => void; onMessage: (message: string) => void }) {
  return <article id={`item-${item.id}`} className={`flight-card ${highlighted ? 'highlighted' : ''}`}><div className="flight-route"><div><small>{item.departureCity || '출발'}</small><strong>{item.departureAirportCode || 'DEP'}</strong><span>{item.startsAt.slice(11, 16)}</span></div><div className="plane-line"><span/><Plane/><span/></div><div><small>{item.arrivalCity || '도착'}</small><strong>{item.arrivalAirportCode || 'ARR'}</strong><span>{item.endsAt?.slice(11, 16) || '미정'}</span></div></div><div className="flight-title"><strong>{item.title}</strong>{item.carrierCode && item.flightNumber && <span>{item.carrierCode}{item.flightNumber}</span>}</div>{!bundle.trip.readOnly && <CardActions item={item} bundle={bundle} onAttach={onAttach} onEdit={onEdit} onDelete={onDelete}/>}<FlightStatusPanel item={item} tripName={bundle.trip.name} onMessage={onMessage}/></article>
}

function ScheduleCard({ item, bundle, highlighted, onAttach, onEdit, onDelete }: { item: TravelItem; bundle: TripBundle; highlighted: boolean; onAttach: (item: TravelItem) => void; onEdit: (item: TravelItem) => void; onDelete: (item: TravelItem) => void }) {
  const category = item.category ?? '기타'
  return <article id={`item-${item.id}`} className={`schedule-card ${highlighted ? 'highlighted' : ''}`}><div className={`category-icon ${categoryClass[category]}`}>{categoryEmoji[category]}</div><div className="schedule-copy"><div className="schedule-time"><strong>{item.startsAt.slice(11, 16)}</strong>{item.alarm && <span><Bell/> {item.alarm}</span>}</div><h3>{item.title}</h3><div className="badges"><span>{category}</span>{item.transport && <span>{item.transport}</span>}</div>{item.location && <p><MapPin/> {item.location}</p>}{item.notes && <p className="memo">{item.notes}</p>}<CardActions item={item} bundle={bundle} onAttach={onAttach} onEdit={onEdit} onDelete={onDelete}/></div></article>
}

function CardActions({ item, bundle, onAttach, onEdit, onDelete }: { item: TravelItem; bundle: TripBundle; onAttach: (item: TravelItem) => void; onEdit: (item: TravelItem) => void; onDelete: (item: TravelItem) => void }) {
  const query = encodeURIComponent(item.location || item.title)
  const mapHref = safeExternalUrl(item.mapUrl) || (item.latitude != null && item.longitude != null ? `https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}` : `https://www.google.com/maps/search/?api=1&query=${query}`)
  const mode = item.transport === '택시' ? 'drive' : 'transit'
  const directions = item.latitude != null && item.longitude != null
    ? (['google', 'kakao', 'naver'] as const).map((provider) => ({ provider, href: directionsUrl(provider, mode, item.latitude!, item.longitude!, item.title) }))
    : [{ provider: 'google' as const, href: `https://www.google.com/maps/dir/?api=1&destination=${query}` }]
  const providerLabel = { google: 'Google', kakao: '카카오', naver: '네이버' }
  return <div className="card-actions">{directions.map(({ provider, href }) => <a key={provider} href={href} target="_blank" rel="noreferrer"><Navigation/>{providerLabel[provider]}</a>)}<a href={mapHref} target="_blank" rel="noreferrer"><MapIcon/>지도</a><button onClick={() => saveBlob(calendarBlob([item], bundle.trip.name), `${item.title}.ics`)}><CalendarDays/>캘린더</button><button onClick={() => onAttach(item)}><FileText/>첨부 {item.attachmentIds.length || ''}</button>{!bundle.trip.readOnly && <><button onClick={() => onEdit(item)}>편집</button><button className="danger" onClick={() => onDelete(item)}><Trash2/>삭제</button></>}</div>
}

function DocumentsSection({ bundle, ownerId, onOwnerChange, onUpload, onRename, onDelete }: { bundle: TripBundle; ownerId: string; onOwnerChange: (itemId: string) => void; onUpload: (files: FileList | null, ownerId: string) => void; onRename: (file: Attachment) => void; onDelete: (file: Attachment) => void }) {
  const documents = bundle.attachments.filter((file) => file.role !== 'cover')
  const activeOwnerId = bundle.items.some((item) => item.id === ownerId) ? ownerId : bundle.items[0]?.id ?? ''
  return <section className="section" id="documents"><div className="section-title"><div><h2>예약 서류함</h2><small>{documents.length}개 문서</small></div></div>{!bundle.trip.readOnly && (bundle.items.length ? <div className="document-upload card"><select aria-label="문서를 연결할 일정" value={activeOwnerId} onChange={(event) => onOwnerChange(event.target.value)}>{bundle.items.map((item) => <option key={item.id} value={item.id}>{prettyDate(item.startsAt.slice(0, 10))} · {item.title}</option>)}</select><label><Upload/>파일 추가<input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => { onUpload(event.target.files, activeOwnerId); event.target.value = '' }}/></label></div> : <p className="muted card">문서를 연결할 일정을 먼저 추가해 주세요.</p>)}<div className="document-list">{documents.map((file) => { const owner = bundle.items.find((item) => item.attachmentIds.includes(file.id)); return <div className="document-row" key={file.id}><button className="document" onClick={() => openBlob(file)}><FileText/><span><strong>{file.name}</strong><small>{owner ? `${prettyDate(owner.startsAt.slice(0, 10))} · ${owner.title}` : '연결된 일정 없음'}</small></span></button>{!bundle.trip.readOnly && <div className="document-actions"><button onClick={() => onRename(file)}>이름 변경</button><button className="danger" aria-label={`${file.name} 삭제`} onClick={() => onDelete(file)}><Trash2/></button></div>}</div>})}</div>{!documents.length && <p className="muted card">보관 중인 예약 문서가 없습니다.</p>}</section>
}

function OverviewPage({ bundle, date, onOpenItem }: { bundle: TripBundle; date: string; onOpenItem: (item: TravelItem) => void }) {
  const located = useMemo(() => itemsForDate(bundle.items, date).filter((item) => item.latitude != null && item.longitude != null), [bundle.items, date]); const [current, setCurrent] = useState(0)
  const nowIndex = () => { const now = new Date(); if (localDateKey(now) !== date) return setCurrent(0); let index = -1; located.forEach((entry, itemIndex) => { if (new Date(entry.startsAt).getTime() <= now.getTime()) index = itemIndex }); setCurrent(Math.max(0, index)) }
  if (!located.length) return <section className="overview-empty card"><MapIcon/><h2>지도에 표시할 장소가 없어요</h2><p>일정 편집에서 장소를 검색하거나 좌표를 입력해 주세요.</p></section>
  const activeCurrent = Math.min(current, located.length - 1); const item = located[activeCurrent]
  return <section className="overview-page"><OverviewMap items={located} currentIndex={activeCurrent} onSelect={(index) => onOpenItem(located[index])}/><div className="journey-panel card"><div className="journey-copy"><small>오늘의 여정 {activeCurrent + 1}/{located.length}</small><strong>{item.startsAt.slice(11, 16)} · {item.title}</strong><span>{item.location}</span></div><div className="progress"><span style={{ width: `${((activeCurrent + 1) / located.length) * 100}%` }}/></div><div className="journey-controls"><button disabled={activeCurrent === 0} onClick={() => setCurrent((value) => Math.max(0, value - 1))}><ChevronLeft/>이전</button><button onClick={nowIndex}>지금</button><button disabled={activeCurrent === located.length - 1} onClick={() => setCurrent((value) => Math.min(located.length - 1, value + 1))}>다음<ChevronRight/></button></div></div></section>
}

function TripsSheet({ trips, selectedId, onClose, onSelect, onAdd, onEdit, onDelete, onClone }: { trips: Trip[]; selectedId: string; onClose: () => void; onSelect: (id: string) => void; onAdd: () => void; onEdit: (trip: Trip) => void; onDelete: (trip: Trip) => void; onClone: () => void }) {
  const [armed, setArmed] = useState(''); const arm = (trip: Trip) => { if (armed === trip.id) { onDelete(trip); setArmed(''); return } setArmed(trip.id); window.setTimeout(() => setArmed((value) => value === trip.id ? '' : value), 3000) }
  return <SheetFrame title="내 여행 목록" onClose={onClose}><div className="trip-list">{trips.map((trip) => <div className={`trip-row ${trip.id === selectedId ? 'selected' : ''}`} key={trip.id}><button className="trip-main" onClick={() => onSelect(trip.id)}><span>{trip.destination.slice(0, 1)}</span><span><strong>{trip.name}</strong><small>{trip.startsOn} – {trip.endsOn} · {trip.readOnly ? '읽기 전용' : '내 여행'}</small></span>{trip.id === selectedId && <b>✓</b>}</button><div className="trip-row-actions">{!trip.readOnly && <button onClick={() => onEdit(trip)}>편집</button>}{trips.length > 1 && <button className="danger" onClick={() => arm(trip)}>{armed === trip.id ? '한 번 더' : '삭제'}</button>}</div></div>)}</div><button className="primary" onClick={onAdd}><Plus/>새 여행 만들기</button>{trips.find((trip) => trip.id === selectedId)?.readOnly && <button className="secondary" onClick={onClone}><Plus/>편집 가능한 내 사본 만들기</button>}</SheetFrame>
}

function SettingsSheet({ bundle, onClose, onEdit, onCover, onNotify, onCalendar, onJson, onBackup, onImport, onShare, onReset, onHelp }: { bundle: TripBundle; onClose: () => void; onEdit: () => void; onCover: (file?: File) => void; onNotify: () => void; onCalendar: () => void; onJson: () => void; onBackup: () => void; onImport: (file?: File) => void; onShare: () => void; onReset: () => void; onHelp: () => void }) {
  const [resetArmed, setResetArmed] = useState(false); const reset = () => { if (resetArmed) return onReset(); setResetArmed(true); window.setTimeout(() => setResetArmed(false), 3000) }
  return <SheetFrame title="설정" onClose={onClose}><div className="settings-list">{!bundle.trip.readOnly && <button onClick={onEdit}>여행 정보와 날짜별 도시 편집<ChevronRight/></button>}{!bundle.trip.readOnly && <label>배경 사진 변경<Camera/><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { onCover(event.target.files?.[0]); event.target.value = '' }}/></label>}<button onClick={onNotify}>일정 알림 권한 요청<Bell/></button><button onClick={onCalendar}>전체 일정 캘린더 내보내기<CalendarDays/></button><button onClick={onShare}>암호화 여행 공유<Share2/></button><button onClick={onJson}>JSON 내보내기<Download/></button><button onClick={onBackup}>암호화 전체 백업<Download/></button><label>백업·여행·JSON 가져오기<Upload/><input type="file" accept=".travelagent,.zip,.json" onChange={(event) => { onImport(event.target.files?.[0]); event.target.value = '' }}/></label><button onClick={onHelp}>사용법과 개인정보 안내<HelpCircle/></button><button className="danger" onClick={reset}>{resetArmed ? '정말 초기화하려면 한 번 더 누르세요' : '전체 로컬 데이터 초기화'}<Trash2/></button></div><p className="settings-note">일정 알람은 여행플래너가 열려 있을 때만 동작합니다. 중요한 일정은 캘린더에도 내보내세요.</p></SheetFrame>
}

function HelpSheet({ onClose }: { onClose: () => void }) {
  return <SheetFrame title="여행플래너 사용법" onClose={onClose}><div className="help-intro"><span>여</span><div><h3>여행의 시간과 동선을 한눈에</h3><p>일정, 지도, 예약 문서를 기기 안에 보관하는 오프라인 여행 플래너입니다.</p></div></div><div className="help-cards"><article><strong>1. 여행 만들기</strong><p>기간과 날짜별 도시를 입력하면 날짜 탭이 자동으로 생성됩니다.</p></article><article><strong>2. 일정과 문서 저장</strong><p>장소를 검색하고 예약 PDF나 이미지를 일정에 연결하세요.</p></article><article><strong>3. 오버뷰로 이동 확인</strong><p>번호 핀과 도로 경로를 따라 하루의 여정을 확인하세요.</p></article><article><strong>4. 꼭 백업하기</strong><p>브라우저 데이터가 지워지면 여행도 사라집니다. 정기적으로 암호화 백업을 내려받으세요.</p></article></div><p className="privacy-note">여권번호·예약번호·사진은 기기에 저장됩니다. 공유 파일에는 꼭 필요한 문서만 직접 선택하세요. 지도와 장소 검색, 날씨는 인터넷 연결이 필요합니다.</p></SheetFrame>
}

function TripForm({ draft, onChange, onSubmit, onClose }: { draft: Trip; onChange: (trip: Trip) => void; onSubmit: (event: React.FormEvent) => void; onClose: () => void }) {
  const dates = dateRange(draft.startsOn, draft.endsOn); const update = (next: Trip) => { const cityByDate = { ...(next.cityByDate ?? {}) }; for (const date of dateRange(next.startsOn, next.endsOn)) cityByDate[date] ||= next.destination; onChange({ ...next, cityByDate }) }
  return <div className="modal-backdrop"><form className="sheet form-sheet" role="dialog" aria-modal="true" aria-label="여행 정보" onSubmit={onSubmit}><div className="sheet-head"><h2>여행 정보</h2><button type="button" onClick={onClose} aria-label="닫기"><X/></button></div><label>여행 제목<input value={draft.name} onChange={(event) => update({ ...draft, name: event.target.value })} placeholder="예: 도쿄, 처음 만나는 여름" autoFocus/></label><label>대표 도시<input value={draft.destination} onChange={(event) => update({ ...draft, destination: event.target.value })} placeholder="예: 도쿄"/></label><label>부제<input value={draft.subtitle ?? ''} onChange={(event) => update({ ...draft, subtitle: event.target.value })} placeholder="예: 2인"/></label><div className="form-grid"><label>시작일<input type="date" value={draft.startsOn} onChange={(event) => update({ ...draft, startsOn: event.target.value })}/></label><label>종료일<input type="date" value={draft.endsOn} min={draft.startsOn} onChange={(event) => update({ ...draft, endsOn: event.target.value })}/></label></div>{dates.length > 0 && <fieldset className="city-dates"><legend>날짜별 도시</legend>{dates.map((date) => <label key={date}><span>{prettyDate(date, true)}</span><input value={draft.cityByDate?.[date] ?? draft.destination} onChange={(event) => onChange({ ...draft, cityByDate: { ...draft.cityByDate, [date]: event.target.value } })}/></label>)}</fieldset>}<button className="primary" type="submit">저장하기</button></form></div>
}

function ItemForm({ draft, trip, onChange, onSubmit, onClose }: { draft: TravelItem; trip?: Trip; onChange: (item: TravelItem) => void; onSubmit: (event: React.FormEvent, files: File[]) => void; onClose: () => void }) {
  const [results, setResults] = useState<GeocodeResult[]>([]); const [searching, setSearching] = useState(false); const [files, setFiles] = useState<File[]>([])
  const search = async () => { if (!draft.location) return; setSearching(true); try { setResults(await geocode(draft.location)) } catch { setResults([]) } finally { setSearching(false) } }; const selectCategory = (category: ItemCategory) => onChange({ ...draft, category, kind: category === '항공' ? 'flight' : category === '숙소' ? 'hotel' : 'schedule' })
  return <div className="modal-backdrop"><form className="sheet form-sheet" role="dialog" aria-modal="true" aria-label={`일정 ${draft.title ? '편집' : '추가'}`} onSubmit={(event) => onSubmit(event, files)}><div className="sheet-head"><h2>일정 {draft.title ? '편집' : '추가'}</h2><button type="button" onClick={onClose} aria-label="닫기"><X/></button></div><fieldset className="chip-field"><legend>카테고리</legend><div className="chips">{itemCategories.map((category) => <button type="button" key={category} className={draft.category === category ? 'active' : ''} onClick={() => selectCategory(category)}>{categoryEmoji[category]} {category}</button>)}</div></fieldset><label>일정 이름<input value={draft.title} onChange={(event) => onChange({ ...draft, title: event.target.value })} autoFocus placeholder="예: 센소지 산책"/></label><div className="form-grid"><label>날짜·시간<input type="datetime-local" min={trip ? `${trip.startsOn}T00:00` : undefined} max={trip ? `${trip.endsOn}T23:59` : undefined} value={draft.startsAt.slice(0, 16)} onChange={(event) => onChange({ ...draft, startsAt: event.target.value })}/></label><label>종료 시각<input type="datetime-local" value={draft.endsAt?.slice(0, 16) ?? ''} onChange={(event) => onChange({ ...draft, endsAt: event.target.value || undefined })}/></label></div>{draft.kind === 'flight' && <><div className="form-grid"><label>항공사 코드<input maxLength={3} value={draft.carrierCode ?? ''} onChange={(event) => onChange({ ...draft, carrierCode: event.target.value.toUpperCase() })} placeholder="KE"/></label><label>편명 숫자<input inputMode="numeric" maxLength={4} value={draft.flightNumber ?? ''} onChange={(event) => onChange({ ...draft, flightNumber: event.target.value.replace(/\D/g, '') })} placeholder="703"/></label></div><div className="airport-grid"><label>출발 도시<input value={draft.departureCity ?? ''} onChange={(event) => onChange({ ...draft, departureCity: event.target.value })}/></label><label>출발 공항<input maxLength={3} value={draft.departureAirportCode ?? ''} onChange={(event) => onChange({ ...draft, departureAirportCode: event.target.value.toUpperCase() })}/></label><label>도착 도시<input value={draft.arrivalCity ?? ''} onChange={(event) => onChange({ ...draft, arrivalCity: event.target.value })}/></label><label>도착 공항<input maxLength={3} value={draft.arrivalAirportCode ?? ''} onChange={(event) => onChange({ ...draft, arrivalAirportCode: event.target.value.toUpperCase() })}/></label></div></>}<label>장소<div className="search-row"><input value={draft.location ?? ''} onChange={(event) => onChange({ ...draft, location: event.target.value })} placeholder="장소명 또는 주소"/><button type="button" onClick={() => void search()}>{searching ? '검색 중' : '지도 검색'}</button></div></label>{results.length > 0 && <div className="search-results">{results.map((result) => <button type="button" key={`${result.lat}-${result.lon}`} onClick={() => { onChange({ ...draft, location: result.display_name, latitude: Number(result.lat), longitude: Number(result.lon) }); setResults([]) }}>{result.display_name}</button>)}</div>}<label>구글맵 링크<input type="url" value={draft.mapUrl ?? ''} onChange={(event) => onChange({ ...draft, mapUrl: event.target.value })} placeholder="https://maps.google.com/…"/></label><fieldset className="chip-field"><legend>이동 방법</legend><div className="chips">{transportModes.map((mode) => <button type="button" key={mode} className={draft.transport === mode ? 'active' : ''} onClick={() => onChange({ ...draft, transport: draft.transport === mode ? undefined : mode })}>{mode}</button>)}</div></fieldset><div className="form-grid"><label>알람 시각<input type="time" value={draft.alarm ?? ''} onChange={(event) => onChange({ ...draft, alarm: event.target.value || undefined })}/></label><label>예약 번호<input value={draft.confirmation ?? ''} onChange={(event) => onChange({ ...draft, confirmation: event.target.value })}/></label></div><label>메모<textarea value={draft.notes ?? ''} onChange={(event) => onChange({ ...draft, notes: event.target.value })}/></label><label className="file-picker"><Upload/>PDF·사진 첨부<input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setFiles(Array.from(event.target.files ?? []))}/><span>{files.length ? `${files.length}개 선택됨` : '파일당 최대 15MB'}</span></label><button className="primary" type="submit">저장하기</button></form></div>
}

function ShareForm({ attachments, selectedIds, onChange, onSubmit, onClose }: { attachments: Attachment[]; selectedIds: string[]; onChange: (ids: string[]) => void; onSubmit: () => void; onClose: () => void }) {
  const selected = new Set(selectedIds)
  return <div className="modal-backdrop"><div className="sheet" role="dialog" aria-modal="true" aria-label="공유할 사진과 문서 선택"><div className="sheet-head"><h2>공유할 사진·문서 선택</h2><button type="button" onClick={onClose} aria-label="닫기"><X/></button></div><p className="privacy-note">첨부에는 예약번호·여권·개인 사진이 있을 수 있습니다. 기본값은 미선택입니다.</p>{attachments.length ? <div className="attachment-choices">{attachments.map((file) => <label key={file.id}><input type="checkbox" checked={selected.has(file.id)} onChange={(event) => onChange(event.target.checked ? [...selectedIds, file.id] : selectedIds.filter((id) => id !== file.id))}/><span><strong>{file.role === 'cover' ? `배경 사진 · ${file.name}` : file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(1)}MB</small></span></label>)}</div> : <p className="muted card">첨부 없이 일정만 공유합니다.</p>}<button className="primary" type="button" onClick={onSubmit}>{selectedIds.length ? `선택한 파일 ${selectedIds.length}개와 공유` : '첨부 없이 공유'}</button></div></div>
}

function SheetFrame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop"><section className="sheet" role="dialog" aria-modal="true" aria-label={title}><div className="sheet-head"><h2>{title}</h2><button onClick={onClose} aria-label="닫기"><X/></button></div>{children}</section></div>
}
