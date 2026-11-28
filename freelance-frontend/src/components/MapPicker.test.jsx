import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import L from 'leaflet'
import MapPicker from './MapPicker'

vi.mock('leaflet', () => {
  const mapEvents = new Map()
  const instance = {
    on: vi.fn((event, callback) => mapEvents.set(event, callback)),
    fitBounds: vi.fn(),
    setView: vi.fn(),
    remove: vi.fn(),
  }
  const layer = () => ({ addTo: vi.fn() })
  return {
    default: {
      divIcon: vi.fn(),
      map: vi.fn(() => instance),
      control: { zoom: layer },
      tileLayer: layer,
      marker: vi.fn((position) => {
        let [lat, lng] = position
        const marker = {
          addTo() { mapEvents.get('layeradd')?.({ layer: marker }); return marker },
          on: vi.fn(),
          remove: vi.fn(),
          setLatLng([y, x]) { lat = y; lng = x },
          getLatLng() { return { lat, lng } },
        }
        return marker
      }),
    },
  }
})

const caMau = {
  place_id: 1, lat: '9.176', lon: '105.152', display_name: 'Cà Mau, Việt Nam',
  boundingbox: ['8.5', '9.5', '104.7', '105.5'], address: { state: 'Cà Mau' },
}
const saiGon = {
  place_id: 2, lat: '10.779', lon: '106.700', display_name: 'Phường Sài Gòn, TP. Hồ Chí Minh',
  address: { suburb: 'Phường Sài Gòn', city: 'TP. Hồ Chí Minh' },
}

function form(initial = null) {
  const submit = vi.fn((event) => event.preventDefault())
  function Example() {
    const [value, setValue] = useState(initial)
    return (
      <form onSubmit={submit}>
        <MapPicker value={value} onChange={setValue} />
        <output aria-label="Tọa độ">{value && value.lat + ',' + value.lng}</output>
        <button type="submit">Lưu</button>
      </form>
    )
  }
  return { ...render(<Example />), submit }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('MapPicker within a profile or job form', () => {
  it('searches on Enter without submitting the parent form, then pins the first result and offers alternatives', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => [caMau, saiGon] }))
    vi.stubGlobal('fetch', fetch)
    const { submit } = form()
    const input = screen.getByRole('textbox', { name: 'Tìm địa chỉ' })
    fireEvent.change(input, { target: { value: 'Cà Mau' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(screen.getByLabelText('Tọa độ')).toHaveTextContent('9.176,105.152'))
    expect(submit).not.toHaveBeenCalled()
    expect(fetch.mock.calls[0][0].searchParams.get('q')).toBe('Cà Mau')
    expect(fetch.mock.calls[0][0].searchParams.get('countrycodes')).toBe('vn')
    expect(L.map.mock.results[0].value.fitBounds).toHaveBeenCalledWith(
      [[8.5, 104.7], [9.5, 105.5]], { padding: [20, 20], maxZoom: 17 },
    )

    fireEvent.click(screen.getByRole('button', { name: saiGon.display_name }))
    expect(screen.getByLabelText('Tọa độ')).toHaveTextContent('10.779,106.7')
    expect(screen.getByText(saiGon.display_name)).toBeVisible()
    expect(L.map.mock.results[0].value.setView).toHaveBeenCalledWith([10.779, 106.7], 15)
    expect(submit).not.toHaveBeenCalled()
  })

  it('centers the saved coordinates and keeps them after an empty or failed search', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [] })
      .mockRejectedValueOnce(new TypeError('network')))
    form({ lat: 9.176, lng: 105.152, label: 'Cà Mau' })
    expect(screen.getByText('Cà Mau')).toBeVisible()
    expect(L.marker).toHaveBeenCalledWith([9.176, 105.152], expect.objectContaining({ draggable: true }))
    expect(L.map.mock.results[0].value.setView).toHaveBeenCalledWith([9.176, 105.152], 15)

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm địa chỉ' }), { target: { value: 'Ca Mau' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }))
    expect(await screen.findByText(/Không tìm thấy địa điểm/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }))
    expect(await screen.findByText(/Không kết nối được dịch vụ bản đồ/)).toBeVisible()
    expect(screen.getByLabelText('Tọa độ')).toHaveTextContent('9.176,105.152')
  })
  it('ignores an old lookup when the user picks or drags the pin manually', async () => {
    let finishSearch
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { finishSearch = resolve }))
      .mockResolvedValue({ ok: true, json: async () => ({
        display_name: 'Phường Sài Gòn, TP. Hồ Chí Minh',
        address: { suburb: 'Phường Sài Gòn', city: 'TP. Hồ Chí Minh' },
      }) })
    vi.stubGlobal('fetch', fetch)
    form()
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm địa chỉ' }), { target: { value: 'Cà Mau' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }))
    expect(screen.getByRole('button', { name: 'Đang tìm…' })).toBeDisabled()

    const instance = L.map.mock.results[0].value
    const click = instance.on.mock.calls.find(([event]) => event === 'click')[1]
    await act(async () => click({ latlng: { lat: 10.77, lng: 106.70 } }))
    await act(async () => finishSearch({ ok: true, json: async () => [caMau] }))
    expect(screen.getByLabelText('Tọa độ')).toHaveTextContent('10.77,106.7')
    expect(screen.getByRole('button', { name: 'Tìm' })).toBeEnabled()

    const marker = L.marker.mock.results[0].value
    const drag = marker.on.mock.calls.find(([event]) => event === 'dragend')[1]
    marker.setLatLng([10.779, 106.701])
    await act(async () => drag({ target: marker }))
    expect(screen.getByLabelText('Tọa độ')).toHaveTextContent('10.779,106.701')
  })
})
