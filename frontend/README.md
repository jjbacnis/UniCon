# UniCon frontend

## Run locally

```sh
npm install
npm run dev
```

The Vite development server proxies `/api` requests to `http://localhost:3000`, the backend's default port.

## Deploy

- Build command: `npm install && npm run build`
- Publish directory: `dist`
- Set `VITE_API_URL` to the backend origin, such as `https://your-backend.onrender.com`.
- Configure the backend's CORS policy to allow the deployed frontend origin.

## Backend API

The frontend uses the routes defined by the backend:

- `POST /api/auth/register` with `{ firstName, lastName, email, password }`
- `POST /api/auth/login` with `{ email, password }`
- `GET /api/users/me` to load the authenticated user's profile
- `GET /api/events` to list events
- `POST /api/events` with `{ title, description, location, date, status, lat, lng }`
- `PATCH /api/events/:id` to update an event
- `DELETE /api/events/:id` to delete an event (admin only)

Authenticated requests send the JWT in the `Authorization: Bearer <token>` header. Event dates are sent as ISO date strings. Event coordinates are selected on the map and stored as latitude (`lat`) and longitude (`lng`). Older events without coordinates remain visible in the list but do not appear as map markers until updated with a pin.

After login, the public event map fills the viewport below the navbar and supports searching event titles, places, and descriptions. The separate Explore events page is available from the navbar. The map uses MapLibre GL with OpenFreeMap's Positron light style; the style provides OpenStreetMap attribution and requires no API key.
