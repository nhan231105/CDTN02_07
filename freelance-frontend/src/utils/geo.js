const API = 'https://nominatim.openstreetmap.org'

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

export const kmText = (km) =>
  km < 1
    ? Math.round(km * 1000) + ' m'
    : km.toFixed(1).replace('.', ',') + ' km'

// Keep the area label short for student profiles and the full address for jobs.
function shortLabel(address = {}, fallback = '') {
  const city = address.city || address.state || address.province
  const area = address.city_district || address.county || address.suburb ||
    address.municipality || address.town || address.village || address.quarter
  const label = [...new Set([area, city].filter(Boolean))].join(', ')
  return (label || fallback).slice(0, 100)
}

async function geocode(path, params, signal) {
  const url = new URL(path, API)
  url.search = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'vi', ...params })
  let response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Không kết nối được dịch vụ bản đồ. Hãy kiểm tra mạng và thử lại.')
  }
  if (!response.ok) {
    throw new Error('Dịch vụ bản đồ tạm thời không phản hồi. Hãy thử lại sau.')
  }
  try {
    return await response.json()
  } catch {
    throw new Error('Dịch vụ bản đồ trả dữ liệu không hợp lệ.')
  }
}

export async function reverseGeocode(lat, lng, signal) {
  const data = await geocode('/reverse', { lat, lon: lng, zoom: 18 }, signal)
  const full = data.display_name || ''
  return { label: shortLabel(data.address, full), full }
}

export async function searchPlaces(query, signal) {
  const places = await geocode('/search', {
    q: query, countrycodes: 'vn', addressdetails: 1, limit: 5,
  }, signal)
  if (!Array.isArray(places)) throw new Error('Dịch vụ bản đồ trả dữ liệu không hợp lệ.')
  return places.flatMap((place) => {
    const lat = Number.parseFloat(place.lat)
    const lng = Number.parseFloat(place.lon)
    const name = place.display_name
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 ||
        !Number.isFinite(lng) || Math.abs(lng) > 180 || !name) return []
    const [south, north, west, east] = (place.boundingbox || []).map(Number)
    const bounds =
      south < north && west < east && south >= -90 && north <= 90 && west >= -180 && east <= 180
        ? [[south, west], [north, east]]
        : null
    return [{
      id: place.place_id ?? name + ':' + lat + ',' + lng,
      lat, lng, name, bounds,
      label: shortLabel(place.address, name),
    }]
  })
}
