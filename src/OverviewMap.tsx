import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { routeSegments, type RouteSegment } from './routes'
import type { TransportMode, TravelItem } from './types'

function vehicle(mode?: TransportMode) {
  if (mode === '택시') return '🚕'
  if (mode === '기차' || mode === '지하철') return '🚆'
  if (mode === '트램') return '🚋'
  if (mode === '버스') return '🚌'
  if (mode === '항공') return '✈️'
  if (mode === '자전거') return '🚲'
  return '🚶'
}

function characterIcon(mode?: TransportMode) {
  return L.divIcon({
    className: `journey-character ${mode === '도보' || !mode ? 'walking' : ''}`,
    html: `<span>${vehicle(mode)}</span>`, iconSize: [42, 42], iconAnchor: [21, 28],
  })
}

function distance(path: [number, number][]) {
  let total = 0
  for (let index = 1; index < path.length; index += 1) total += L.latLng(path[index - 1]).distanceTo(L.latLng(path[index]))
  return total
}

export function OverviewMap({ items, currentIndex, onSelect }: { items: TravelItem[]; currentIndex: number; onSelect: (index: number) => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pinLayerRef = useRef<L.LayerGroup | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const characterRef = useRef<L.Marker | null>(null)
  const previousIndexRef = useRef(currentIndex)
  const animationRef = useRef<number | null>(null)
  const onSelectRef = useRef(onSelect)
  const routeKey = items.map((item) => `${item.id}:${item.latitude}:${item.longitude}`).join('|')
  const [routeState, setRouteState] = useState<{ key: string; segments: RouteSegment[] }>({ key: '', segments: [] })
  const segments = useMemo(() => routeState.key === routeKey ? routeState.segments : [], [routeKey, routeState])
  const loading = items.length > 1 && routeState.key !== routeKey

  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])

  useEffect(() => {
    let active = true
    void routeSegments(items).then((result) => { if (active) setRouteState({ key: routeKey, segments: result }) })
    return () => { active = false }
  }, [items, routeKey])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, { zoomControl: false }).setView([37.5665, 126.978], 13)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap 기여자', maxZoom: 19 }).addTo(map)
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    mapRef.current = map
    pinLayerRef.current = L.layerGroup().addTo(map)
    routeLayerRef.current = L.layerGroup().addTo(map)
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
      map.remove(); mapRef.current = null; pinLayerRef.current = null; routeLayerRef.current = null; characterRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current; const layer = pinLayerRef.current
    if (!map || !layer || !items.length) return
    layer.clearLayers()
    items.forEach((item, index) => {
      const icon = L.divIcon({ className: 'number-pin', html: `<span><b>${index + 1}</b></span>`, iconSize: [32, 38], iconAnchor: [16, 35] })
      const marker = L.marker([item.latitude!, item.longitude!], {
        icon,
        title: `일정 ${index + 1}: ${item.title}`,
        alt: `일정 ${index + 1}: ${item.title}`,
      }).addTo(layer)
      marker.getElement()?.setAttribute('aria-label', `일정 ${index + 1}: ${item.title}`)
      const label = document.createElement('span')
      label.textContent = `${item.startsAt.slice(11, 16)} · ${item.title}`
      marker.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -28], className: 'schedule-map-label' })
      marker.on('click', () => onSelectRef.current(index))
    })
    const bounds = L.latLngBounds(items.map((item) => [item.latitude!, item.longitude!] as [number, number]))
    map.fitBounds(bounds, { padding: [42, 58], maxZoom: 15 })
  }, [items])

  useEffect(() => {
    const layer = routeLayerRef.current
    if (!layer) return
    layer.clearLayers()
    segments.forEach((segment, index) => L.polyline(segment.coordinates, {
      color: index < currentIndex ? '#1b4b7a' : '#9aa6b2', weight: index < currentIndex ? 5 : 4,
      opacity: index < currentIndex ? 0.95 : 0.78, dashArray: index < currentIndex ? undefined : '7 10',
    }).addTo(layer))
  }, [currentIndex, segments])

  useEffect(() => {
    const map = mapRef.current
    const target = items[currentIndex]
    if (!map || !target) return
    const targetPoint: [number, number] = [target.latitude!, target.longitude!]
    const previous = previousIndexRef.current
    const adjacent = Math.abs(previous - currentIndex) === 1
    const segmentIndex = Math.min(previous, currentIndex)
    const sourcePath = adjacent ? segments[segmentIndex]?.coordinates : undefined
    const path = currentIndex < previous && sourcePath ? [...sourcePath].reverse() : sourcePath
    if (!characterRef.current) characterRef.current = L.marker(targetPoint, {
      icon: characterIcon(target.transport),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(map)
    characterRef.current.setIcon(characterIcon(target.transport))
    if (animationRef.current) cancelAnimationFrame(animationRef.current)
    if (!path?.length) {
      characterRef.current.setLatLng(targetPoint); map.panTo(targetPoint); previousIndexRef.current = currentIndex; return
    }
    const cumulative = [0]
    for (let index = 1; index < path.length; index += 1) cumulative.push(cumulative[index - 1] + L.latLng(path[index - 1]).distanceTo(L.latLng(path[index])))
    const total = distance(path) || 1
    const duration = Math.min(4000, Math.max(1600, total / 350))
    const started = performance.now()
    const tick = (time: number) => {
      const progress = Math.min(1, (time - started) / duration)
      const travelled = total * progress
      let index = cumulative.findIndex((value) => value >= travelled)
      if (index < 1) index = 1
      const before = cumulative[index - 1]; const after = cumulative[index] ?? total
      const local = after === before ? 1 : (travelled - before) / (after - before)
      const from = path[index - 1]; const to = path[index] ?? path.at(-1)!
      const point: [number, number] = [from[0] + (to[0] - from[0]) * local, from[1] + (to[1] - from[1]) * local]
      characterRef.current?.setLatLng(point)
      if (!map.getBounds().pad(-0.18).contains(point)) map.panTo(point, { animate: true, duration: 0.3 })
      if (progress < 1) animationRef.current = requestAnimationFrame(tick)
      else previousIndexRef.current = currentIndex
    }
    animationRef.current = requestAnimationFrame(tick)
  }, [currentIndex, items, segments])

  const fallback = segments.some((segment) => segment.fallback)
  return <div className="overview-map-wrap"><div ref={containerRef} className="overview-map" aria-label="선택한 날짜의 여정 지도"/>{loading && <span className="map-status">도로 경로를 불러오는 중…</span>}{!loading && fallback && <span className="map-status">일부 구간은 직선으로 표시합니다.</span>}</div>
}
