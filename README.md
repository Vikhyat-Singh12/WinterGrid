# WinterGrid

WinterGrid is a winter travel and outdoor planning app. It compares driving routes, outdoor time windows and multi-stop itineraries, then monitors the plans you choose to save.

## Start locally

Use Node.js 24 or newer. Run these commands in the project root. Skip the install on an existing checkout with installed dependencies.

```sh
npm ci
npm run dev
```

Open [WinterGrid](http://localhost:5173/app). Vite proxies requests to the [loopback API](http://127.0.0.1:3001/api/v1/health). The default live configuration needs internet access and no API keys. See [.env.example](.env.example) for optional port and cache settings. Keep the origin allowlist in sync with any port change.

Use a guest session to plan immediately. Sign in or create a local account to save plans and receive updates. After sign-in the dashboard requests browser location permission if you have no manually saved forecast location. Search, enter coordinates or select a map pin at any time. A confirmed manual forecast location remains on your account until you replace it or successfully choose your device position. All displayed times use IST.

## Plan and monitor

| Screen | What to do |
|---|---|
| [Overview](http://localhost:5173/app) | Check current conditions, hourly forecasts, upcoming plans, alerts and shortcuts. |
| [FogGuard](http://localhost:5173/app/travel) | Select two points and a departure window. Compare forecast exposure and extra minutes relative to the fastest eligible drive. |
| [SmogSense](http://localhost:5173/app/air) | Set a duration, preferred start and time window. Compare air quality, temperature, wind, visibility and precipitation. |
| [TripShield](http://localhost:5173/app/trip) | Add one to five destinations. Set visit lengths, indoor or outdoor activities, appointments, visiting hours, departure flexibility and a final deadline. Choose whether to return. Review the numbered map and timeline. |
| [JourneyWatch](http://localhost:5173/app/watch) | Enable, pause, resume or disable checks. Compare forecasts and accept or reject a proposed change. |
| [Saved Plans](http://localhost:5173/app/plans) | Reopen, edit, refresh or delete your own plans. |
| [Notifications](http://localhost:5173/app/alerts) | Review forecast changes and update read status. |
| [Profile & Settings](http://localhost:5173/app/profile) | Choose a default planning point and notification preferences. |

TripShield recalculates as inputs change. **Use suggested schedule** previews a new departure and order. **Restore original** undoes the preview. **Save plan** uses the values in the form. JourneyWatch never applies changes automatically. Progress during a trip is estimated from its timetable. Keep the backend running for scheduled checks. Closing the browser is fine.

Personal records live in `.local/private/live.sqlite`. Preserve this file and keep it private. Existing accounts continue to work without a destructive migration. Older unused records remain on disk. Explicit [demo mode](docs/demo.md) runs in separate memory and never supplies fallback data to live requests.

## Verify

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e:live
npm run build
npm run docs
```

Browser tests use Chrome, temporary SQLite and isolated ports 5197 and 3097. They include real public-provider requests and controlled browser-location tests. With the normal server running, `npm run verify:live` checks two public trips. Provider limits and forecast gaps can affect results. All recommendations are experimental. Check current conditions and official guidance.

## Project guides

- [Folder and file guide](docs/architecture.md) and [checkpoints](docs/PROGRESS.md)
- [Decisions and persistence](docs/data.md), [providers and attribution](docs/providers.md)
- [API guide](docs/api.md) and [generated OpenAPI](docs/openapi.yaml)
- [Offline demo](docs/demo.md) and [optional AWS packaging](docs/deployment.md)

No cloud services are needed locally. Deployment, paid services and email delivery require separate approval.
