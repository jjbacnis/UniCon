import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { api } from './api'
import 'maplibre-gl/dist/maplibre-gl.css'

const CAMPUS_CENTER = [-79.2272, 43.7855]
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'
const INITIAL_MAP_ZOOM = 10
const MAX_EVENT_MAP_ZOOM = 12
setWorkerUrl(workerUrl)

function createMap(container, center, zoom) {
  const map = new MapLibreMap({
    container,
    style: MAP_STYLE,
    center,
    zoom,
    attributionControl: false
  })
  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
  map.addControl(new AttributionControl({ compact: true }), 'bottom-left')
  return map
}

function Auth({ onAuth, initialError = '' }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' })
  const [error, setError] = useState(initialError)
  const [submitting, setSubmitting] = useState(false)
  const set = key => event => setForm({ ...form, [key]: event.target.value })

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const result = await (mode === 'login' ? api.login(form) : api.register(form))
      onAuth(api.saveAuth(result))
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return <main className="auth">
    <div className="rings" aria-hidden><i /><i /><i /></div>
    <h1>UniCon</h1>
    <p className="lead">Discover and share events on campus.</p>
    <form onSubmit={submit}>
      {mode === 'register' && <>
        <label>First name<input value={form.firstName} onChange={set('firstName')} required /></label>
        <label>Last name<input value={form.lastName} onChange={set('lastName')} required /></label>
      </>}
      <label>Email<input type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></label>
      <label>Password<input type="password" value={form.password} onChange={set('password')} minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required /></label>
      {error && <p className="err" role="alert">{error}</p>}
      <button className="primary" disabled={submitting}>{submitting ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
    </form>
    <button className="link" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login') }}>
      {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
    </button>
  </main>
}

function localDateTime(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60 * 1000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function fitMapToEvents(map, events) {
  const points = events
    .filter(event => Number.isFinite(event.lat) && Number.isFinite(event.lng))
    .map(event => [event.lng, event.lat])
  if (points.length === 0) return
  if (points.length === 1) {
    map.easeTo({ center: points[0], zoom: MAX_EVENT_MAP_ZOOM, duration: 450 })
    return
  }

  const longitudes = points.map(point => point[0])
  const latitudes = points.map(point => point[1])
  const bounds = [
    [Math.min(...longitudes), Math.min(...latitudes)],
    [Math.max(...longitudes), Math.max(...latitudes)]
  ]
  if (bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]) {
    map.easeTo({ center: points[0], zoom: MAX_EVENT_MAP_ZOOM, duration: 450 })
  } else {
    map.fitBounds(bounds, { padding: { top: 110, right: 48, bottom: 48, left: 48 }, maxZoom: MAX_EVENT_MAP_ZOOM })
  }
}

function eventPopup(event) {
  const content = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent = event.title
  const location = document.createElement('p')
  location.textContent = event.location || 'Event location'
  const date = document.createElement('p')
  date.textContent = new Date(event.date).toLocaleString()
  content.append(title, location, date)
  return content
}

function EventMap({ events, totalEvents, loading, query, onQueryChange, apiError }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef([])
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState('')
  const mappedEvents = events.filter(event => Number.isFinite(event.lat) && Number.isFinite(event.lng))
  const emptyMessage = loading
    ? 'Loading public events…'
    : events.length === 0
      ? totalEvents > 0 ? 'No events match your search.' : 'No public events yet.'
      : 'These events do not have map pins yet.'

  useEffect(() => {
    const map = createMap(container.current, CAMPUS_CENTER, INITIAL_MAP_ZOOM)
    mapRef.current = map
    map.once('load', () => setMapReady(true))
    map.on('error', () => setMapError('The map could not be loaded. Check your connection and try again.'))
    return () => {
      markersRef.current.forEach(marker => marker.remove())
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    markersRef.current.forEach(marker => marker.remove())
    markersRef.current = mappedEvents.map(event => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'event-map-marker'
      element.setAttribute('aria-label', `Show ${event.title}`)
      element.innerHTML = '<span aria-hidden="true"></span>'
      return new Marker({ element, anchor: 'center' })
        .setLngLat([event.lng, event.lat])
        .setPopup(new Popup({ offset: 16, closeButton: false }).setDOMContent(eventPopup(event)))
        .addTo(map)
    })
    fitMapToEvents(map, mappedEvents)
  }, [mappedEvents, mapReady])

  return <section className="event-map" aria-label="Map of event locations">
    <div className="event-map-canvas" ref={container} />
    <div className="map-search-panel">
      <label className="sr-only" htmlFor="public-event-search">Search public events</label>
      <div className="map-search-input">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
        <input
          id="public-event-search"
          type="search"
          value={query}
          onChange={event => onQueryChange(event.target.value)}
          placeholder="Search events or places"
          autoComplete="off"
        />
      </div>
      <p className="map-search-count" aria-live="polite">
        {events.length} {events.length === 1 ? 'event' : 'events'} · {mappedEvents.length} on map
      </p>
    </div>
    {(mapError || apiError) && <p className="map-error" role="alert">{mapError || apiError}</p>}
    {mappedEvents.length === 0 && <p className="map-empty">{emptyMessage}</p>}
  </section>
}

function LocationPicker({ lat, lng, onPick }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lng)
  const [mapReady, setMapReady] = useState(false)
  const center = useMemo(() => hasLocation ? [lng, lat] : CAMPUS_CENTER, [hasLocation, lat, lng])

  useEffect(() => {
    const map = createMap(container.current, center, hasLocation ? 15 : 12)
    mapRef.current = map
    map.once('load', () => setMapReady(true))
    map.on('click', event => {
      onPick({ lat: Number(event.lngLat.lat.toFixed(6)), lng: Number(event.lngLat.lng.toFixed(6)) })
    })
    return () => {
      markerRef.current?.remove()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!mapReady || !mapRef.current) return
    if (!hasLocation) {
      markerRef.current?.remove()
      markerRef.current = null
      return
    }
    if (markerRef.current) markerRef.current.setLngLat(center)
    else markerRef.current = new Marker({ color: '#5b3df5' }).setLngLat(center).addTo(mapRef.current)
  }, [center, hasLocation, mapReady])

  return <>
    <p className="muted">Click or tap the map to place the event pin.</p>
    <div className="location-picker" ref={container} />
    {hasLocation && <small className="coordinates">Pin: {lat.toFixed(5)}, {lng.toFixed(5)}</small>}
  </>
}

function EventForm({ event, onSave, onCancel }) {
  const [form, setForm] = useState({
    title: event?.title || '',
    description: event?.description || '',
    location: event?.location || '',
    date: localDateTime(event?.date),
    lat: event?.lat ?? null,
    lng: event?.lng ?? null,
    status: event?.status || 'published'
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const set = key => change => setForm(current => ({ ...current, [key]: change.target.value }))

  async function submit(change) {
    change.preventDefault()
    setError('')
    if (!Number.isFinite(form.lat) || !Number.isFinite(form.lng)) {
      setError('Choose a location on the map.')
      return
    }
    setSubmitting(true)
    try {
      await onSave({ ...form, lat: Number(form.lat), lng: Number(form.lng), date: new Date(form.date).toISOString() })
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return <form className="event-form" onSubmit={submit}>
    <h2>{event ? 'Edit event' : 'Create an event'}</h2>
    <label>Title<input value={form.title} onChange={set('title')} maxLength={150} required /></label>
    <label>Description<textarea value={form.description} onChange={set('description')} maxLength={2000} required /></label>
    <label>Location<input value={form.location} onChange={set('location')} maxLength={250} /></label>
    <label>Date and time<input type="datetime-local" value={form.date} onChange={set('date')} required /></label>
    <div className="map-field">
      <b>Map location</b>
      <LocationPicker
        lat={form.lat}
        lng={form.lng}
        onPick={location => setForm(current => ({ ...current, ...location }))}
      />
    </div>
    {event && <label>Status<select value={form.status} onChange={set('status')}>
      <option value="published">Published</option>
      <option value="cancelled">Cancelled</option>
      <option value="deleted">Deleted</option>
    </select></label>}
    {error && <p className="err" role="alert">{error}</p>}
    <div className="form-actions">
      <button className="primary" disabled={submitting}>{submitting ? 'Saving…' : 'Save event'}</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>
}

function EventCard({ event, canEdit, canDelete, onEdit, onDelete }) {
  const date = new Date(event.date)
  return <article className="event-card">
    <div className="event-heading">
      <h2>{event.title}</h2>
      <span className={`event-status ${event.status}`}>{event.status}</span>
    </div>
    <p className="event-date">{Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()}</p>
    {event.location && <p className="event-location">{event.location}</p>}
    <p className="event-description">{event.description}</p>
    {(canEdit || canDelete) && <div className="form-actions">
      {canEdit && <button onClick={onEdit}>Edit</button>}
      {canDelete && <button onClick={onDelete}>Delete</button>}
    </div>}
  </article>
}

function Events({ user, onLogout }) {
  const [events, setEvents] = useState([])
  const [editing, setEditing] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState('map')
  const matchingEvents = useMemo(() => {
    const search = query.trim().toLocaleLowerCase()
    if (!search) return events
    return events.filter(event =>
      [event.title, event.location, event.description]
        .some(value => String(value || '').toLocaleLowerCase().includes(search))
    )
  }, [events, query])

  async function loadEvents() {
    setLoading(true)
    setError('')
    try {
      setEvents(await api.events())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadEvents() }, [])

  async function saveEvent(values) {
    const saved = editing
      ? await api.updateEvent(editing._id, values)
      : await api.createEvent(values)
    setEvents(current => editing
      ? current.map(event => event._id === saved._id ? saved : event)
      : [saved, ...current])
    setEditing(null)
  }

  async function deleteEvent(event) {
    if (!window.confirm(`Delete "${event.title}"?`)) return
    try {
      await api.deleteEvent(event._id)
      setEvents(current => current.filter(item => item._id !== event._id))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  return <div className="app">
    <header className="top">
      <b className="brand">UniCon</b>
      <nav className="main-nav" aria-label="Main navigation">
        <button className={page === 'map' ? 'active' : ''} aria-current={page === 'map' ? 'page' : undefined} onClick={() => setPage('map')}>Map</button>
        <button className={page === 'events' ? 'active' : ''} aria-current={page === 'events' ? 'page' : undefined} onClick={() => setPage('events')}>Explore events</button>
      </nav>
      <div className="top-user">
        <span>{user.fullName || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email}</span>
        <button className="link" onClick={onLogout}>Log out</button>
      </div>
    </header>
    {page === 'map'
      ? <EventMap
        events={matchingEvents}
        totalEvents={events.length}
        loading={loading}
        query={query}
        onQueryChange={setQuery}
        apiError={error}
      />
      : <main className="events-page">
        <div className="events-heading">
          <div><h1>Explore public events</h1><p className="muted">Search by event name, place, or description.</p></div>
          <button className="primary" onClick={() => setEditing(false)}>Create event</button>
        </div>
        <label className="sr-only" htmlFor="directory-event-search">Search public events</label>
        <input
          className="directory-search"
          id="directory-event-search"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search events or places"
          autoComplete="off"
        />
        {error && <p className="err" role="alert">{error}</p>}
        {editing !== null && <EventForm
          key={editing ? editing._id : 'new'}
          event={editing || null}
          onSave={saveEvent}
          onCancel={() => setEditing(null)}
        />}
        {loading ? <p role="status">Loading events…</p>
          : matchingEvents.length === 0 ? <p className="muted">{query ? 'No public events match your search.' : 'No events yet. Create the first one.'}</p>
            : <div className="event-list">{matchingEvents.map(event => {
              const isOwner = String(event.createdBy) === String(user.id || user._id)
              return <EventCard
                key={event._id}
                event={event}
                canEdit={isOwner || user.admin}
                canDelete={user.admin}
                onEdit={() => setEditing(event)}
                onDelete={() => deleteEvent(event)}
              />
            })}</div>}
        {!loading && <button className="link" onClick={loadEvents}>Refresh events</button>}
      </main>}
  </div>
}

export default function App() {
  const [user, setUser] = useState(api.hasToken() ? api.savedUser() : null)
  const [authReady, setAuthReady] = useState(!api.hasToken())
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!api.hasToken()) return
    api.me().then(profile => {
      setUser(profile)
      setAuthError('')
    }).catch(err => {
      if (err.status === 401 || err.status === 404) {
        api.logout()
        setUser(null)
      }
      setAuthError(err.message)
    }).finally(() => setAuthReady(true))
  }, [])

  function logout() {
    api.logout()
    setAuthError('')
    setUser(null)
  }

  if (!authReady) return <main className="auth" role="status">Checking your account…</main>
  return user
    ? <Events user={user} onLogout={logout} />
    : <Auth onAuth={setUser} initialError={authError} />
}
