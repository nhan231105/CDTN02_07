import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { reverseGeocode, searchPlaces } from '../utils/geo'

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const VIETNAM = [16.2, 106.3]
const DETAIL_ZOOM = 15

const pin = L.divIcon({
  className: 'map-pin',
  html: '<span></span>',
  iconSize: [34, 34],
  iconAnchor: [17, 34],
})

const hasPoint = (value) =>
  Number.isFinite(value?.lat) && Number.isFinite(value?.lng)

export default function MapPicker({ value, onChange, height = 320 }) {
  const box = useRef(null)
  const map = useRef(null)
  const marker = useRef(null)
  const change = useRef(onChange)
  const pending = useRef(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [selected, setSelected] = useState(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    change.current = onChange
  }, [onChange])

  const begin = useCallback((message, searching = false) => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setResults([])
    setBusy(searching)
    setStatus(message)
    return controller.signal
  }, [])

  const place = useCallback((lat, lng) => {
    if (!map.current) return
    if (marker.current) {
      marker.current.setLatLng([lat, lng])
    } else {
      marker.current = L.marker([lat, lng], { icon: pin, draggable: true })
      marker.current.addTo(map.current)
    }
  }, [])

  const apply = useCallback((point) => {
    place(point.lat, point.lng)
    setSelected(point)
    change.current(point)
  }, [place])

  const reverse = useCallback(async (lat, lng, signal) => {
    const coordinates = lat.toFixed(5) + ', ' + lng.toFixed(5)
    apply({ lat, lng, label: coordinates, name: coordinates })
    try {
      const { label, full } = await reverseGeocode(lat, lng, signal)
      if (signal.aborted) return
      if (label || full) {
        apply({ lat, lng, label: label || full, name: full || label })
        setStatus('')
      } else {
        setStatus('Đã ghim vị trí. Không tìm thấy tên địa chỉ.')
      }
    } catch {
      if (!signal.aborted) {
        setStatus('Đã ghim vị trí nhưng chưa tra được tên địa chỉ.')
      }
    }
  }, [apply])

  useEffect(() => {
    const instance = L.map(box.current, {
      center: VIETNAM,
      zoom: 5,
      zoomControl: false,
    })
    map.current = instance
    L.control.zoom({ position: 'bottomright' }).addTo(instance)
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance)

    const pick = ({ lat, lng }) => reverse(lat, lng, begin('Đang tra địa chỉ…'))
    instance.on('click', (event) => pick(event.latlng))
    // Attach the drag handler to each marker as it is added.
    const handleDrag = (event) => pick(event.target.getLatLng())
    const watchMarker = (event) => {
      if (event.layer === marker.current) event.layer.on('dragend', handleDrag)
    }
    instance.on('layeradd', watchMarker)
    return () => {
      pending.current?.abort()
      instance.remove()
      map.current = null
      marker.current = null
    }
  }, [begin, reverse])

  const lat = value?.lat
  const lng = value?.lng
  useEffect(() => {
    const instance = map.current
    if (!instance) return
    if (!hasPoint({ lat, lng })) {
      if (marker.current) {
        marker.current.remove()
        marker.current = null
        instance.setView(VIETNAM, 5)
      }
      return
    }
    const current = marker.current?.getLatLng()
    if (current?.lat === lat && current.lng === lng) return
    place(lat, lng)
    instance.setView([lat, lng], DETAIL_ZOOM)
  }, [lat, lng, place])

  const showResult = (result) => {
    apply(result)
    if (result.bounds) {
      map.current?.fitBounds(result.bounds, { padding: [20, 20], maxZoom: 17 })
    } else {
      map.current?.setView([result.lat, result.lng], DETAIL_ZOOM)
    }
  }

  const search = async () => {
    const text = query.trim()
    if (!text) {
      setStatus('Nhập địa chỉ hoặc khu vực cần tìm.')
      return
    }
    const signal = begin('Đang tìm địa điểm…', true)
    try {
      const list = await searchPlaces(text, signal)
      if (signal.aborted) return
      if (!list.length) {
        setStatus('Không tìm thấy địa điểm. Thử tên ngắn hơn hoặc thêm tỉnh, thành phố.')
        return
      }
      showResult(list[0])
      setResults(list.length > 1 ? list : [])
      setStatus(list.length > 1 ? 'Đã ghim kết quả đầu tiên. Chọn một địa điểm khác nếu cần.' : '')
    } catch (error) {
      if (!signal.aborted) setStatus(error.message)
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  const locate = () => {
    if (!navigator.geolocation) {
      setStatus('Trình duyệt không hỗ trợ định vị.')
      return
    }
    const signal = begin('Đang xác định vị trí…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (signal.aborted) return
        const { latitude, longitude } = coords
        map.current?.setView([latitude, longitude], DETAIL_ZOOM)
        setStatus('Đang tra địa chỉ…')
        reverse(latitude, longitude, signal)
      },
      () => {
        if (!signal.aborted) {
          setStatus('Không lấy được vị trí. Hãy kiểm tra quyền định vị hoặc chấm trên bản đồ.')
        }
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const selectedLabel = hasPoint(value)
    ? selected?.lat === lat && selected?.lng === lng
      ? selected.name
      : value.label || lat.toFixed(5) + ', ' + lng.toFixed(5)
    : ''

  return (
    <div className="map-picker">
      <div className="map-search" role="search" aria-label="Tìm vị trí trên bản đồ" aria-busy={busy}>
        <input
          aria-label="Tìm địa chỉ"
          placeholder="Tìm địa chỉ, trường học, khu vực…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (!busy) search()
          }}
        />
        <button type="button" className="btn secondary" disabled={busy} onClick={search}>
          {busy ? 'Đang tìm…' : 'Tìm'}
        </button>
        <button type="button" className="btn secondary" onClick={locate}>
          Vị trí của tôi
        </button>
        {results.length > 0 && (
          <ul className="map-results" aria-label="Kết quả tìm địa chỉ">
            {results.map((result) => (
              <li key={result.id}>
                <button type="button" onClick={() => {
                  begin('')
                  setQuery(result.name)
                  showResult(result)
                }}>
                  {result.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div ref={box} className="map-canvas" style={{ height }} />
      <div className="map-note" role="status">
        {selectedLabel && <div>{selectedLabel}</div>}
        {status || (!selectedLabel && 'Bấm vào bản đồ để chấm vị trí của bạn.')}
      </div>
    </div>
  )
}
