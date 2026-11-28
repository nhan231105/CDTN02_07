import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api from '../api/apiService'
import CompanyLogo from '../components/CompanyLogo'
import { Empty, Feedback, Loading } from '../components/UI'
import { useAuth } from '../context/auth'
import { datetime } from '../utils/format'
import { Thread } from './Conversation'

function StudentAvatar({ item }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!item.imageRef) return
    const controller = new AbortController()
    let url
    api.conversationAvatar(item.applicationId, controller.signal).then((image) => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(image)
      setSrc(url)
    }).catch(() => {})
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [item.applicationId, item.imageRef])

  return <span className="company-logo">{src
    ? <img src={src} alt="" onError={() => setSrc('')} />
    : (item.participant || 'S').charAt(0)}</span>
}

export default function Messages() {
  const { user } = useAuth()
  const student = user.role === 'STUDENT'
  const [params, setParams] = useSearchParams()
  const selected = params.get('conversation')
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState({ q: '', page: 0 })
  const [inbox, setInbox] = useState(null)
  const [error, setError] = useState('')
  const items = inbox?.conversations ?? []

  useEffect(() => {
    let pending
    let refreshAgain = false
    let active = true
    async function load() {
      if (!active || document.hidden) return
      if (pending) {
        refreshAgain = true
        return
      }
      pending = new AbortController()
      const signal = pending.signal
      try {
        const data = await api.inbox(search.page, search.q, signal)
        if (signal.aborted) return
        setInbox(data)
        setError('')
        window.dispatchEvent(new CustomEvent('message-count', { detail: data.unread }))
      } catch (err) {
        if (!signal.aborted) setError(err.message)
      } finally {
        pending = null
        if (refreshAgain) {
          refreshAgain = false
          load()
        }
      }
    }
    // Only the first page refreshes periodically, so older pages do not shift while browsing.
    const timer = search.page === 0 ? setInterval(load, 30000) : null
    window.addEventListener('conversations-updated', load)
    document.addEventListener('visibilitychange', load)
    load()
    return () => {
      active = false
      pending?.abort()
      clearInterval(timer)
      window.removeEventListener('conversations-updated', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [search])

  const go = (page, q = search.q) => {
    setError('')
    setInbox(null)
    setSearch({ q, page })
  }

  return (
    <div className="container section messages-page">
      <h1>Tin nhắn</h1>
      <div className={'messages-grid' + (selected ? ' has-thread' : '')}>
        <aside className="surface messages-sidebar" aria-label="Danh sách hội thoại">
          <form className="messages-search" onSubmit={(event) => {
            event.preventDefault()
            go(0, draft.trim())
          }}>
            <input aria-label="Tìm hội thoại" placeholder="Tên người hoặc công việc…" maxLength={150}
              value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="btn secondary small">Tìm</button>
          </form>
          <Feedback error={error} />
          {error && <button type="button" className="btn secondary small" onClick={() => go(search.page)}>Thử lại</button>}
          {!inbox && !error && <Loading />}
          {inbox && !items.length && (
            <Empty title={search.q ? 'Không tìm thấy hội thoại' : 'Chưa có hội thoại'}>
              {search.q ? 'Thử tìm bằng tên hoặc từ khóa khác.' : 'Bạn có thể nhắn tin sau khi đơn ứng tuyển được duyệt.'}
            </Empty>
          )}
          <ul className="messages-list">
            {items.map((item) => {
              const open = selected === String(item.applicationId)
              return <li key={item.applicationId}>
                <Link to={'/messages?conversation=' + item.applicationId} aria-current={open ? 'true' : undefined}
                  className={'messages-item' + (open ? ' selected' : '') + (item.unread ? ' has-unread' : '')}>
                  {student ? <CompanyLogo id={item.participantId} name={item.participant} version={item.imageRef} />
                    : <StudentAvatar key={item.imageRef} item={item} />}
                  <div className="messages-preview">
                    <strong>{item.participant}</strong>
                    <span>{item.jobTitle}</span>
                    <span>{item.lastBody ? (item.lastMine ? 'Bạn: ' : '') + item.lastBody : 'Chưa có tin nhắn'}</span>
                  </div>
                  <div className="messages-meta">
                    {item.lastSentAt && <time dateTime={item.lastSentAt}>{datetime(item.lastSentAt)}</time>}
                    {item.unread > 0 && <span className="badge" aria-label={item.unread + ' tin nhắn chưa đọc'}>{item.unread}</span>}
                  </div>
                </Link>
              </li>
            })}
          </ul>
          {(search.page > 0 || inbox?.hasNext) && <div className="messages-pagination">
            <button className="btn secondary small" type="button" disabled={!inbox || search.page === 0}
              onClick={() => go(search.page - 1)}>Trang trước</button>
            <button className="btn secondary small" type="button" disabled={!inbox?.hasNext}
              onClick={() => go(search.page + 1)}>Trang sau</button>
          </div>}
        </aside>
        <div className="messages-pane">
          {selected ? <>
            <div className="messages-tools">
              <button className="btn secondary small messages-back" type="button"
                onClick={() => setParams({})}>← Hội thoại</button>
            </div>
            <Thread key={selected} id={selected} />
          </> : <div className="surface"><Empty title="Chọn một hội thoại">
            Trao đổi về lịch phỏng vấn, ca làm hoặc ngày bắt đầu công việc.
          </Empty></div>}
        </div>
      </div>
    </div>
  )
}
