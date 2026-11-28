import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import api from '../api/apiService'
import { useAuth } from '../context/auth'
import { Empty, Feedback, Loading } from '../components/UI'
import { datetime } from '../utils/format'

const MAX_LENGTH = 2000
const REFRESH_MS = 10000

function mergeMessages(previous, incoming) {
  const messages = new Map(previous.map((message) => [message.id, message]))
  for (const message of incoming) {
    const known = messages.get(message.id)
    messages.set(message.id, { ...message, readAt: message.readAt || known?.readAt })
  }
  return [...messages.values()].sort((a, b) => a.id - b.id)
}

export default function Conversation() {
  const { id } = useParams()
  return <Navigate replace to={'/messages?conversation=' + id} />
}

export function Thread({ id }) {
  const { user } = useAuth()
  const employer = user.role === 'EMPLOYER'
  const viewport = useRef(null)
  const scroll = useRef(null)
  const readingLatest = useRef(null)
  const sendingMessage = useRef(false)
  const [thread, setThread] = useState(null)
  const [messages, setMessages] = useState([])
  const [page, setPage] = useState(0)
  const [hasOlder, setHasOlder] = useState(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')

  const keepNearBottom = () => {
    const node = viewport.current
    if (!node || node.scrollHeight - node.scrollTop - node.clientHeight < 64) {
      scroll.current = { bottom: true }
    }
  }

  const load = useCallback(async () => {
    if (readingLatest.current) return
    const controller = new AbortController()
    readingLatest.current = controller
    try {
      const latest = await api.conversation(id, 0, controller.signal)
      if (controller.signal.aborted) return
      keepNearBottom()
      setMessages((previous) => mergeMessages(previous, latest.messages))
      setThread(latest)
      setLoadError('')
      if (latest.unread && latest.messages[0] && !document.hidden) {
        // A read-receipt failure should not prevent viewing the conversation.
        await api.readMessages(id, latest.messages[0].id, controller.signal)
          .then(() => window.dispatchEvent(new Event('conversations-updated')))
          .catch(() => {})
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error.status === 403 || error.status === 404) {
          setThread(null)
          setMessages([])
        }
        setLoadError(error.message)
      }
    } finally {
      if (readingLatest.current === controller) readingLatest.current = null
    }
  }, [id])

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) load()
    }
    const initial = setTimeout(load, 0)
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      readingLatest.current?.abort()
      readingLatest.current = null
      clearTimeout(initial)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])

  useLayoutEffect(() => {
    const node = viewport.current
    const position = scroll.current
    if (!node || !position) return
    node.scrollTop = position.bottom ? node.scrollHeight : node.scrollHeight - position.distance
    scroll.current = null
  }, [messages])

  async function history() {
    if (loadingHistory) return
    setLoadingHistory(true)
    setActionError('')
    try {
      const next = await api.conversation(id, page + 1)
      const node = viewport.current
      if (node) scroll.current = { distance: node.scrollHeight - node.scrollTop }
      setMessages((previous) => mergeMessages(previous, next.messages))
      setPage(page + 1)
      setHasOlder(next.hasOlder)
    } catch (error) {
      setActionError(error.message)
    } finally {
      setLoadingHistory(false)
    }
  }

  async function send(event) {
    event.preventDefault()
    if (sendingMessage.current || !text.trim()) return
    sendingMessage.current = true
    setSending(true)
    setActionError('')
    try {
      const message = await api.sendMessage(id, text.trim())
      scroll.current = { bottom: true }
      setMessages((previous) => mergeMessages(previous, [message]))
      setText('')
      window.dispatchEvent(new Event('conversations-updated'))
    } catch (error) {
      setActionError(error.message)
    } finally {
      sendingMessage.current = false
      setSending(false)
    }
  }

  return (
    <div className="inbox-thread">
      {!thread && (
        <>
          <Feedback error={loadError} />
          {loadError ? <button type="button" className="btn secondary" onClick={load}>Thử lại</button> : <Loading />}
        </>
      )}
      {thread && (
        <section className="surface conversation-box" aria-label="Hộp thoại nhắn tin">
          <header className="conversation-header">
            <p>{employer ? 'Ứng viên' : 'Nhà tuyển dụng'}</p>
            <h2>{thread.participant}</h2>
            <p>{thread.jobTitle}</p>
            <nav className="conversation-links" aria-label="Thông tin liên quan">
              <Link to={'/jobs/' + thread.jobId}>Xem công việc</Link>
              {employer
                ? <Link to={'/employer/jobs/' + thread.jobId + '/applications?application=' + id}>Hồ sơ ứng viên</Link>
                : <Link to={'/employers/' + thread.participantId}>Hồ sơ công ty</Link>}
            </nav>
          </header>
          {(hasOlder ?? thread.hasOlder) && (
            <div className="conversation-history">
              <button type="button" className="btn secondary small" disabled={loadingHistory} onClick={history}>
                {loadingHistory ? 'Đang tải…' : 'Tải tin nhắn cũ hơn'}
              </button>
            </div>
          )}
          <div ref={viewport} className="conversation-viewport" role="log" aria-label="Lịch sử hội thoại" tabIndex={0}>
            {messages.length ? (
              <ol className="conversation-messages">
                {messages.map((item) => (
                  <li key={item.id} className={item.mine ? 'mine' : ''}>
                    <small>
                      {item.mine ? 'Bạn' : thread.participant} ·{' '}
                      <time dateTime={item.sentAt}>{datetime(item.sentAt)}</time>
                      {item.mine && item.readAt ? ' · Đã đọc' : ''}
                    </small>
                    <p>{item.body}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title="Chưa có tin nhắn">
                Bạn có thể bắt đầu trao đổi về lịch và địa điểm làm việc.
              </Empty>
            )}
          </div>
          {loadError && (
            <div className="conversation-feedback">
              <Feedback error={loadError} />
              <button type="button" className="btn secondary small" onClick={load}>Tải lại tin nhắn</button>
            </div>
          )}
          <form className="conversation-compose" onSubmit={send}>
            <Feedback error={actionError} />
            <label htmlFor="message-body">Tin nhắn</label>
            <textarea
              id="message-body"
              rows={2}
              maxLength={MAX_LENGTH}
              value={text}
              disabled={sending}
              placeholder="Nhập tin nhắn…"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                event.preventDefault()
                event.currentTarget.form.requestSubmit()
              }}
              required
            />
            <div className="conversation-compose-footer">
              <small>Shift + Enter để xuống dòng</small>
              <button type="submit" className="btn primary" disabled={sending || !text.trim()}>
                {sending ? 'Đang gửi…' : 'Gửi tin nhắn'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  )
}
