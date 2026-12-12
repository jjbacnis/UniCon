/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Calls the UniCon API and manages the current password-auth client storage.
 */

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const store = {
  get: key => localStorage.getItem(key),
  set: (key, value) => localStorage.setItem(key, value),
  del: key => localStorage.removeItem(key)
}

async function req(path, method = 'GET', body) {
  const token = store.get('token')
  const res = await fetch(BASE + '/api' + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` })
    },
    ...(body && { body: JSON.stringify(body) })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.message || 'Something went wrong. Try again.')
    error.status = res.status
    throw error
  }
  return data
}

export const api = {
  register: body => req('/auth/register', 'POST', body),
  login: body => req('/auth/login', 'POST', body),
  saveAuth: ({ token, user }) => {
    store.set('token', token)
    store.set('user', JSON.stringify(user))
    return user
  },
  hasToken: () => Boolean(store.get('token')),
  savedUser: () => {
    try {
      return JSON.parse(store.get('user'))
    } catch {
      return null
    }
  },
  logout: () => {
    store.del('token')
    store.del('user')
  },
  me: async () => (await req('/users/me')).data,
  events: async () => (await req('/events')).events,
  createEvent: async body => (await req('/events', 'POST', body)).event,
  updateEvent: async (id, body) => (await req(`/events/${id}`, 'PATCH', body)).event
}
