import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Download, FileText, Home, Map as MapIcon, MapPin, MoreHorizontal, Navigation, Plane, Plus, Share2, Trash2, Upload } from 'lucide-react'
import { allBundles, deleteAttachment, deleteItem, deleteTrip, getTripBundle, listTrips, renameAttachment, replaceBundle, saveAttachment, saveItem, saveTrip } from './db'
import { directionsUrl, geocode, type GeocodeResult, type MapProvider, type TravelMode } from './maps'
import { exportBackup, exportBundle, importBackup, importBundle } from './share'
import { storageWarningFor } from './storage'
import { nowIso, newId, type Attachment, type ItemKind, type TravelItem, type Trip, type TripBundle } from './types'
import { uploadResultMessage } from './upload-result'
import { LocationMap } from './LocationMap'
import { disableFlightWatch, disableTripWatches, normalizeFlightFields } from './flight-monitor'
import { FlightStatusPanel } from './FlightStatusPanel'
import { TodayBriefing } from './TodayBriefing'
import './App.css'

type Tab = 'today' | 'schedule' | 'documents' | 'trips'
const kindLabel: Record<ItemKind, string> = { flight: '항공', hotel: '호텔', schedule: '일정' }
const tabItems: { id: Tab; label: string; icon: typeof Home }[] = [
  { id: 'today', label: '오늘', icon: Home }, { id: 'schedule', label: '일정', icon: CalendarDays },
  { id: 'documents', label: '문서', icon: FileText }, { id: 'trips', label: '여행', icon: MapIcon },
]

function blankTrip(): Trip {
  const today = new Date().toISOString().slice(0, 10); const id = newId(); const now = nowIso()
  return { id, name: '', destination: '', startsOn: today, endsOn: today, sourceTripId: id, revision: 1, readOnly: false, createdAt: now, updatedAt: now }
}

function blankItem(tripId: string, kind: ItemKind): TravelItem {
  const now = nowIso()
  return { id: newId(), tripId, kind, title: '', startsAt: now.slice(0, 16), attachmentIds: [], createdAt: now, updatedAt: now }
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App() {
  const [tab, setTab] = useState<Tab>(() => new URLSearchParams(location.search).get('trip') ? 'schedule' : 'today')
  const [trips, setTrips] = useState<Trip[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [bundle, setBundle] = useState<TripBundle>()
  const [tripDraft, setTripDraft] = useState<Trip | null>(null)
  const [itemDraft, setItemDraft] = useState<TravelItem | null>(null)
  const [message, setMessage] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [shareSelection, setShareSelection] = useState<string[] | null>(null)
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const [highlightedItemId] = useState(() => new URLSearchParams(location.search).get('item') || '')

  const refresh = useCallback(async (preferred?: string) => {
    const nextTrips = await listTrips(); setTrips(nextTrips)
    const id = preferred || selectedId || nextTrips[0]?.id || ''
    setSelectedId(id); setBundle(id ? await getTripBundle(id) : undefined)
  }, [selectedId])
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const tripId = params.get('trip') || undefined
    void refresh(tripId) // eslint-disable-line react-hooks/set-state-in-effect
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const checkStorage = useCallback(async () => {
    try {
      const estimate = await navigator.storage?.estimate()
      if (estimate) setStorageWarning(storageWarningFor(estimate))
    } catch {
      return
    }
  }, [])
  useEffect(() => { void checkStorage() }, [checkStorage]) // eslint-disable-line react-hooks/set-state-in-effect

  const today = new Date().toISOString().slice(0, 10)
  const todayItems = useMemo(() => bundle?.items.filter((item) => item.startsAt.slice(0, 10) === today) ?? [], [bundle, today])
  const show = (text: string) => { setMessage(text); setTimeout(() => setMessage(''), 3200) }

  async function submitTrip(event: React.FormEvent) {
    event.preventDefault(); if (!tripDraft) return
    if (!tripDraft.name.trim() || !tripDraft.destination.trim()) return show('여행 이름과 목적지를 입력해 주세요.')
    if (tripDraft.endsOn < tripDraft.startsOn) return show('종료일은 시작일보다 빠를 수 없습니다.')
    const existing = trips.some((trip) => trip.id === tripDraft.id)
    await saveTrip({ ...tripDraft, revision: existing ? tripDraft.revision + 1 : tripDraft.revision, updatedAt: nowIso() }); setTripDraft(null); await refresh(tripDraft.id); show('여행을 저장했습니다.')
  }

  async function submitItem(event: React.FormEvent) {
    event.preventDefault(); if (!itemDraft || !itemDraft.title.trim()) return show('제목을 입력해 주세요.')
    let normalized = itemDraft
    if (itemDraft.kind === 'flight' && (itemDraft.carrierCode || itemDraft.flightNumber || itemDraft.departureAirportCode || itemDraft.operationalSuffix)) {
      try { normalized = { ...itemDraft, ...normalizeFlightFields(itemDraft) } }
      catch (error) { return show(error instanceof Error ? error.message : '항공편 정보를 확인해 주세요.') }
    }
    await saveItem({ ...normalized, updatedAt: nowIso() })
    if (bundle && !bundle.trip.readOnly) await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
    setItemDraft(null); await refresh(itemDraft.tripId); show(`${kindLabel[itemDraft.kind]}을 저장했습니다.`)
  }

  async function removeCurrentTrip() {
    if (!bundle || !confirm(`“${bundle.trip.name}” 여행을 삭제할까요?`)) return
    try { await disableTripWatches(bundle.trip.id) } catch { /* 온라인 복구 시 서버 만료 정책이 정리한다. */ }
    await deleteTrip(bundle.trip.id); setSelectedId(''); await refresh(); show('여행을 삭제했습니다.')
  }

  async function removeItem(item: TravelItem) {
    if (!confirm(`“${item.title}”을 삭제할까요?`)) return
    if (item.kind === 'flight') try { await disableFlightWatch(item.id) } catch { /* 로컬 삭제를 막지 않는다. */ }
    await deleteItem(item.id); await refresh(item.tripId)
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || !bundle || bundle.trip.readOnly) return
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
    const errors: string[] = []
    let savedCount = 0
    let owner = bundle.items[0] ?? blankItem(bundle.trip.id, 'schedule')
    for (const file of Array.from(files)) {
      if (!allowed.includes(file.type)) { errors.push(`${file.name}: 지원하지 않는 형식입니다.`); continue }
      if (file.size > 15 * 1024 * 1024) { errors.push(`${file.name}: 15MB를 넘습니다.`); continue }
      const checksum = await (await import('./security')).sha256(file)
      const attachment: Attachment = { id: newId(), tripId: bundle.trip.id, name: file.name, type: file.type, size: file.size, blob: file, checksum }
      await saveAttachment(attachment)
      owner = { ...owner, title: owner.title || '여행 문서', attachmentIds: [...owner.attachmentIds, attachment.id], updatedAt: nowIso() }
      await saveItem(owner)
      savedCount += 1
    }
    if (!savedCount) return show(uploadResultMessage(savedCount, errors))
    await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
    await refresh(bundle.trip.id); await checkStorage(); show(uploadResultMessage(savedCount, errors))
  }

  async function renameFile(file: Attachment) {
    if (!bundle || bundle.trip.readOnly) return
    const name = prompt('표시할 문서 이름을 입력하세요.', file.name)?.trim()
    if (!name || name === file.name) return
    if (!await renameAttachment(bundle.trip.id, file.id, name)) return show('현재 여행의 문서를 찾지 못했습니다.')
    await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
    await refresh(bundle.trip.id); show('문서 이름을 바꿨습니다.')
  }

  async function removeFile(file: Attachment) {
    if (!bundle || bundle.trip.readOnly || !confirm(`“${file.name}” 문서를 삭제할까요?`)) return
    if (!await deleteAttachment(bundle.trip.id, file.id)) return show('현재 여행의 문서를 찾지 못했습니다.')
    await saveTrip({ ...bundle.trip, revision: bundle.trip.revision + 1, updatedAt: nowIso() })
    await refresh(bundle.trip.id); show('문서를 삭제했습니다.')
  }

  async function shareTrip(selectedIds: string[]) {
    if (!bundle) return
    const password = prompt('공유 파일 암호를 입력하세요. 암호는 파일과 따로 전달하세요.')
    if (!password) return
    setShareSelection(null)
    const blob = await exportBundle(bundle, password, selectedIds)
    const file = new File([blob], `${bundle.trip.name}.travelagent`, { type: blob.type })
    if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ title: bundle.trip.name, files: [file] })
    else saveBlob(blob, `${bundle.trip.name}.travelagent`)
    show('암호화된 여행 파일을 만들었습니다.')
  }

  async function handleImport(file?: File) {
    if (!file) return
    const password = prompt('파일 암호를 입력하세요.'); if (!password) return
    try {
      if (file.name.endsWith('.zip')) {
        const bundles = await importBackup(file, password)
        for (const incoming of bundles) await replaceBundle(incoming)
        await refresh(); await checkStorage(); return show(`${bundles.length}개 여행을 복원했습니다.`)
      }
      const incoming = await importBundle(file, password)
      const existing = trips.find((trip) => trip.sourceTripId === incoming.trip.sourceTripId)
      if (existing && existing.revision >= incoming.trip.revision) return show('같거나 더 최신인 여행이 이미 있습니다.')
      if (existing && !confirm(`더 최신인 공유본입니다. “${existing.name}”을 교체할까요?`)) return
      await replaceBundle(incoming, existing?.id); await refresh(incoming.trip.id); await checkStorage(); show('읽기 전용 공유본을 가져왔습니다.')
    } catch (error) { show(error instanceof Error ? error.message : '파일을 가져오지 못했습니다.') }
  }

  async function cloneShared() {
    if (!bundle) return
    const id = newId(); const now = nowIso()
    const attachmentIds = new Map<string, string>(bundle.attachments.map((file) => [file.id, newId()]))
    const clone: TripBundle = {
      trip: { ...bundle.trip, id, name: `${bundle.trip.name} 내 사본`, sourceTripId: bundle.trip.sourceTripId, readOnly: false, sharedAt: undefined, createdAt: now, updatedAt: now },
      items: bundle.items.map((item) => ({ ...item, id: newId(), tripId: id, attachmentIds: item.attachmentIds.map((fileId) => attachmentIds.get(fileId)).filter((fileId): fileId is string => Boolean(fileId)), createdAt: now, updatedAt: now })),
      attachments: bundle.attachments.map((file) => ({ ...file, id: attachmentIds.get(file.id)!, tripId: id })),
    }
    await replaceBundle(clone); await refresh(id); show('편집할 수 있는 내 사본을 만들었습니다.')
  }

  async function backup() {
    const password = prompt('전체 백업 암호를 입력하세요.'); if (!password) return
    saveBlob(await exportBackup(await allBundles(), password), `여행에이전트-백업-${today}.zip`)
  }

  return <div className="app-shell">
    <header className="topbar">
      <div><span className="eyebrow">TRAVEL AGENT</span><h1>{bundle?.trip.name || '나의 여행'}</h1></div>
      <button className="icon-button" aria-label="더보기" onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal /></button>
      {menuOpen && <div className="popover">
        <button onClick={() => { void backup(); setMenuOpen(false) }}><Download size={17}/> 전체 백업</button>
        <label><Upload size={17}/> 백업/여행 가져오기<input type="file" accept=".travelagent,.zip" onChange={(e) => { void handleImport(e.target.files?.[0]); setMenuOpen(false) }}/></label>
      </div>}
    </header>
    {trips.length > 1 && <div className="trip-switcher"><select aria-label="현재 여행" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); void refresh(e.target.value) }}>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.name}</option>)}</select></div>}
    {message && <div className="toast" role="status">{message}</div>}
    {storageWarning && <div className="storage-warning" role="alert">{storageWarning}</div>}

    <main>
      {!bundle && <EmptyState onAdd={() => setTripDraft(blankTrip())}/>} 
      {bundle && tab === 'today' && <TodayView bundle={bundle} items={todayItems} onAdd={(kind) => setItemDraft(blankItem(bundle.trip.id, kind))} onEdit={(item) => { if (!bundle.trip.readOnly) setItemDraft(item) }} onMessage={show} />}
      {bundle && tab === 'schedule' && <ScheduleView bundle={bundle} highlightedItemId={highlightedItemId} onAdd={(kind) => setItemDraft(blankItem(bundle.trip.id, kind))} onEdit={(item) => { if (!bundle.trip.readOnly) setItemDraft(item) }} onDelete={(item) => void removeItem(item)} onMessage={show} />}
      {bundle && tab === 'documents' && <DocumentsView bundle={bundle} onUpload={uploadFiles} onRename={(file) => void renameFile(file)} onDelete={(file) => void removeFile(file)} />}
      {tab === 'trips' && <TripsView trips={trips} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); void refresh(id) }} onAdd={() => setTripDraft(blankTrip())} onEdit={() => bundle && setTripDraft(bundle.trip)} onDelete={() => void removeCurrentTrip()} onShare={() => setShareSelection([])} onClone={() => void cloneShared()} />}
    </main>

    <nav className="bottom-nav" aria-label="주요 메뉴">{tabItems.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon/><span>{label}</span></button>)}</nav>
    {tripDraft && <TripForm draft={tripDraft} onChange={setTripDraft} onSubmit={submitTrip} onClose={() => setTripDraft(null)} />}
    {itemDraft && <ItemForm draft={itemDraft} onChange={setItemDraft} onSubmit={submitItem} onClose={() => setItemDraft(null)} />}
    {bundle && shareSelection && <ShareForm attachments={bundle.attachments} selectedIds={shareSelection} onChange={setShareSelection} onSubmit={() => void shareTrip(shareSelection)} onClose={() => setShareSelection(null)} />}
  </div>
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return <section className="empty card"><div className="illustration"><Plane/></div><h2>첫 여행을 준비해 볼까요?</h2><p>일정, 예약 정보, 여행 문서를 한곳에 담아 오프라인에서도 확인하세요.</p><button className="primary" onClick={onAdd}><Plus/> 여행 만들기</button></section>
}

function TodayView({ bundle, items, onAdd, onEdit, onMessage }: { bundle: TripBundle; items: TravelItem[]; onAdd: (kind: ItemKind) => void; onEdit: (item: TravelItem) => void; onMessage: (message: string) => void }) {
  const date = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())
  return <><section className="hero"><p>{date}</p><h2>{items.length ? '오늘의 여정이에요' : '오늘은 여유로운 날이에요'}</h2><span>{bundle.trip.destination}</span></section>
    {bundle.trip.readOnly && <ReadOnlyBanner/>}<TodayBriefing bundle={bundle} onMessage={onMessage}/>
    <section className="section"><div className="section-title"><h2>오늘 일정</h2>{!bundle.trip.readOnly && <button className="text-button" onClick={() => onAdd('schedule')}><Plus/> 추가</button>}</div>
      {items.length ? <div className="timeline">{items.map((item) => <ItemCard key={item.id} item={item} onClick={() => onEdit(item)}/>)}</div> : <p className="muted card">오늘 등록된 일정이 없습니다.</p>}
    </section><LocationTools items={items}/></>
}

function ScheduleView({ bundle, highlightedItemId, onAdd, onEdit, onDelete, onMessage }: { bundle: TripBundle; highlightedItemId: string; onAdd: (kind: ItemKind) => void; onEdit: (item: TravelItem) => void; onDelete: (item: TravelItem) => void; onMessage: (message: string) => void }) {
  return <><section className="page-heading"><span className="eyebrow">ITINERARY</span><h2>전체 일정</h2><p>{bundle.trip.startsOn} — {bundle.trip.endsOn}</p></section>{bundle.trip.readOnly && <ReadOnlyBanner/>}
    {!bundle.trip.readOnly && <div className="quick-actions"><button onClick={() => onAdd('flight')}><Plane/>항공</button><button onClick={() => onAdd('hotel')}><Home/>호텔</button><button onClick={() => onAdd('schedule')}><CalendarDays/>일정</button></div>}
    <div className="item-list">{bundle.items.map((item) => <div key={item.id} className={`schedule-entry ${item.id === highlightedItemId ? 'highlighted' : ''}`}><div className="item-row"><ItemCard item={item} onClick={() => onEdit(item)}/>{!bundle.trip.readOnly && <button className="delete-small" aria-label={`${item.title} 삭제`} onClick={() => onDelete(item)}><Trash2/></button>}</div>{item.kind === 'flight' && <FlightStatusPanel item={item} tripName={bundle.trip.name} onMessage={onMessage}/>}</div>)}</div>
    {!bundle.items.length && <p className="muted card">아직 일정이 없습니다. 항공, 호텔 또는 일정을 추가하세요.</p>}
  </>
}

function ItemCard({ item, onClick }: { item: TravelItem; onClick: () => void }) {
  const Icon = item.kind === 'flight' ? Plane : item.kind === 'hotel' ? Home : MapPin
  const flightCode = item.kind === 'flight' && item.carrierCode && item.flightNumber ? `${item.carrierCode}${item.flightNumber}` : ''
  return <button className="item-card" onClick={onClick}><span className={`kind-icon ${item.kind}`}><Icon/></span><span className="item-copy"><small>{kindLabel[item.kind]} · {new Date(item.startsAt).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small><strong>{item.title}{flightCode && item.title !== flightCode ? ` · ${flightCode}` : ''}</strong><em>{item.location || item.confirmation || '세부 정보를 확인하세요'}</em></span></button>
}

function DocumentsView({ bundle, onUpload, onRename, onDelete }: { bundle: TripBundle; onUpload: (files: FileList | null) => void; onRename: (file: Attachment) => void; onDelete: (file: Attachment) => void }) {
  return <><section className="page-heading"><span className="eyebrow">DOCUMENTS</span><h2>여행 문서</h2><p>기기 안에 안전하게 저장됩니다.</p></section>
    {!bundle.trip.readOnly && <label className="upload-box"><Upload/><strong>문서 추가</strong><span>PDF, JPEG, PNG, WebP · 파일당 최대 15MB</span><input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => onUpload(e.target.files)}/></label>}
    <div className="document-list">{bundle.attachments.map((file) => <div key={file.id} className="document-row"><button className="document" onClick={() => { const url = URL.createObjectURL(file.blob); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60_000) }}><FileText/><span><strong>{file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(1)}MB</small></span></button>{!bundle.trip.readOnly && <div className="document-actions"><button onClick={() => onRename(file)}>이름 변경</button><button className="danger" aria-label={`${file.name} 삭제`} onClick={() => onDelete(file)}><Trash2/></button></div>}</div>)}</div>
    {!bundle.attachments.length && <p className="muted card">보관 중인 문서가 없습니다.</p>}
  </>
}

function ShareForm({ attachments, selectedIds, onChange, onSubmit, onClose }: { attachments: Attachment[]; selectedIds: string[]; onChange: (ids: string[]) => void; onSubmit: () => void; onClose: () => void }) {
  const selected = new Set(selectedIds)
  return <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="share-title"><div className="modal-head"><h2 id="share-title">공유할 문서 선택</h2><button type="button" onClick={onClose}>닫기</button></div><p className="privacy-note">첨부에는 예약번호·여권 등 개인정보가 있을 수 있습니다. 필요한 문서만 직접 선택해 주세요. 기본값은 미선택입니다.</p>{attachments.length ? <div className="attachment-choices">{attachments.map((file) => <label key={file.id}><input type="checkbox" checked={selected.has(file.id)} onChange={(event) => onChange(event.target.checked ? [...selectedIds, file.id] : selectedIds.filter((id) => id !== file.id))}/><span><strong>{file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(1)}MB</small></span></label>)}</div> : <p className="muted card">첨부 없이 일정만 공유합니다.</p>}<button className="primary" type="button" onClick={onSubmit}>{selectedIds.length ? `선택한 문서 ${selectedIds.length}개와 공유` : '첨부 없이 공유'}</button></div></div>
}

function TripsView({ trips, selectedId, onSelect, onAdd, onEdit, onDelete, onShare, onClone }: { trips: Trip[]; selectedId: string; onSelect: (id: string) => void; onAdd: () => void; onEdit: () => void; onDelete: () => void; onShare: () => void; onClone: () => void }) {
  const selected = trips.find((trip) => trip.id === selectedId)
  return <><section className="page-heading split"><div><span className="eyebrow">MY JOURNEYS</span><h2>나의 여행</h2></div><button className="round-add" onClick={onAdd}><Plus/><span className="sr-only">여행 추가</span></button></section>
    <div className="trip-list">{trips.map((trip) => <button key={trip.id} onClick={() => onSelect(trip.id)} className={`trip-card ${trip.id === selectedId ? 'selected' : ''}`}><span className="trip-monogram">{trip.destination.slice(0, 1)}</span><span><strong>{trip.name}</strong><small>{trip.destination} · {trip.startsOn}</small>{trip.readOnly && <em>공유본 · 읽기 전용</em>}</span></button>)}</div>
    {selected && <div className="management card"><button onClick={onShare}><Share2/> 암호화 공유</button>{selected.readOnly ? <button onClick={onClone}><Plus/> 내 사본 만들기</button> : <button onClick={onEdit}>여행 정보 수정</button>}<button className="danger" onClick={onDelete}><Trash2/> 여행 삭제</button></div>}
  </>
}

function ReadOnlyBanner() { return <div className="readonly">공유받은 읽기 전용 여행입니다. 여행 탭에서 내 사본을 만들 수 있어요.</div> }

function LocationTools({ items }: { items: TravelItem[] }) {
  const located = items.find((item) => item.latitude != null && item.longitude != null)
  const [current, setCurrent] = useState<[number, number]>()
  if (!located && !current) return <section className="section"><div className="section-title"><h2>이동</h2></div><button className="location-consent card" onClick={() => navigator.geolocation.getCurrentPosition((p) => setCurrent([p.coords.latitude, p.coords.longitude]))}><Navigation/> 내 위치를 지도에 표시</button></section>
  return <section className="section"><div className="section-title"><h2>지도와 이동</h2></div><LocationMap latitude={located?.latitude ?? current?.[0] ?? 37.5665} longitude={located?.longitude ?? current?.[1] ?? 126.978} label={located?.title ?? '내 위치'}/>{located && <DirectionLinks item={located}/>}</section>
}

function DirectionLinks({ item }: { item: TravelItem }) {
  const [mode, setMode] = useState<TravelMode>('transit')
  return <div className="directions"><div className="segmented"><button className={mode === 'transit' ? 'active' : ''} onClick={() => setMode('transit')}>대중교통</button><button className={mode === 'drive' ? 'active' : ''} onClick={() => setMode('drive')}>차량</button></div>{(['google', 'kakao', 'naver'] as MapProvider[]).map((provider) => <a key={provider} target="_blank" rel="noreferrer" href={directionsUrl(provider, mode, item.latitude!, item.longitude!, item.title)}>{provider === 'google' ? 'Google' : provider === 'kakao' ? '카카오' : '네이버'}</a>)}</div>
}

function TripForm({ draft, onChange, onSubmit, onClose }: { draft: Trip; onChange: (trip: Trip) => void; onSubmit: (event: React.FormEvent) => void; onClose: () => void }) {
  return <div className="modal-backdrop"><form className="modal" onSubmit={onSubmit}><div className="modal-head"><h2>여행 정보</h2><button type="button" onClick={onClose}>닫기</button></div><label>여행 이름<input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} placeholder="예: 봄날의 교토" autoFocus/></label><label>목적지<input value={draft.destination} onChange={(e) => onChange({ ...draft, destination: e.target.value })} placeholder="도시 또는 나라"/></label><div className="form-grid"><label>시작일<input type="date" value={draft.startsOn} onChange={(e) => onChange({ ...draft, startsOn: e.target.value })}/></label><label>종료일<input type="date" value={draft.endsOn} onChange={(e) => onChange({ ...draft, endsOn: e.target.value })}/></label></div><button className="primary" type="submit">저장하기</button></form></div>
}

function ItemForm({ draft, onChange, onSubmit, onClose }: { draft: TravelItem; onChange: (item: TravelItem) => void; onSubmit: (event: React.FormEvent) => void; onClose: () => void }) {
  const [results, setResults] = useState<GeocodeResult[]>([]); const [searching, setSearching] = useState(false)
  const search = async () => { if (!draft.location) return; setSearching(true); try { setResults(await geocode(draft.location)) } finally { setSearching(false) } }
  return <div className="modal-backdrop"><form className="modal" onSubmit={onSubmit}><div className="modal-head"><h2>{kindLabel[draft.kind]} 정보</h2><button type="button" onClick={onClose}>닫기</button></div><label>제목<input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value })} autoFocus placeholder={draft.kind === 'hotel' ? '호텔 이름' : draft.kind === 'flight' ? '편명 또는 항공편' : '할 일'}/></label><label>시간<input type="datetime-local" value={draft.startsAt.slice(0, 16)} onChange={(e) => onChange({ ...draft, startsAt: e.target.value })}/></label>{draft.kind === 'flight' && <><div className="form-grid"><label>항공사 IATA 코드<input maxLength={3} value={draft.carrierCode ?? ''} onChange={(e) => onChange({ ...draft, carrierCode: e.target.value.toUpperCase() })} placeholder="예: KE"/></label><label>편명 숫자<input inputMode="numeric" maxLength={4} value={draft.flightNumber ?? ''} onChange={(e) => onChange({ ...draft, flightNumber: e.target.value.replace(/\D/g, '') })} placeholder="예: 123"/></label></div><div className="form-grid"><label>출발 공항 코드 (선택)<input maxLength={3} value={draft.departureAirportCode ?? ''} onChange={(e) => onChange({ ...draft, departureAirportCode: e.target.value.toUpperCase() })} placeholder="예: ICN"/></label><label>운항 접미사 (선택)<input maxLength={1} value={draft.operationalSuffix ?? ''} onChange={(e) => onChange({ ...draft, operationalSuffix: e.target.value.toUpperCase() })} placeholder="예: A"/></label></div><p className="form-help">실시간 운항 상태를 사용하려면 항공사 코드와 편명 숫자를 모두 입력하세요.</p></>}<label>장소<div className="search-row"><input value={draft.location ?? ''} onChange={(e) => onChange({ ...draft, location: e.target.value })} placeholder="장소 이름"/><button type="button" onClick={() => void search()}>{searching ? '검색 중' : '지도 검색'}</button></div></label>{results.length > 0 && <div className="search-results">{results.map((result) => <button type="button" key={`${result.lat}-${result.lon}`} onClick={() => { onChange({ ...draft, location: result.display_name, latitude: Number(result.lat), longitude: Number(result.lon) }); setResults([]) }}>{result.display_name}</button>)}</div>}<div className="form-grid"><label>위도<input type="number" step="any" value={draft.latitude ?? ''} onChange={(e) => onChange({ ...draft, latitude: e.target.value ? Number(e.target.value) : undefined })}/></label><label>경도<input type="number" step="any" value={draft.longitude ?? ''} onChange={(e) => onChange({ ...draft, longitude: e.target.value ? Number(e.target.value) : undefined })}/></label></div><label>예약 번호<input value={draft.confirmation ?? ''} onChange={(e) => onChange({ ...draft, confirmation: e.target.value })}/></label><label>메모<textarea value={draft.notes ?? ''} onChange={(e) => onChange({ ...draft, notes: e.target.value })}/></label><button className="primary" type="submit">저장하기</button></form></div>
}
