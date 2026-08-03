import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export function LocationMap({ latitude, longitude, label }: { latitude: number; longitude: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const map = L.map(ref.current, { zoomControl: false }).setView([latitude, longitude], 14)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap 기여자', maxZoom: 19 }).addTo(map)
    L.circleMarker([latitude, longitude], { radius: 9, color: '#FFFDF8', weight: 3, fillColor: '#E76F51', fillOpacity: 1 }).addTo(map).bindPopup(label)
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    return () => { map.remove() }
  }, [latitude, longitude, label])
  return <div className="map" ref={ref} aria-label={`${label} 지도`}/>
}
