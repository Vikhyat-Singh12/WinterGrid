import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { State } from './components/SharedUI'
import { SavedPlans } from './pages/SavedPlans'
import { FogGuard } from './pages/FogGuard'
import { Home, Landing } from './pages/HomePages'
import { Alerts, Profile } from './pages/AccountPages'
import { AppLayout, SignInPage } from './AppLayout'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import './styles/global.css'

const JourneyWatch = lazy(() => import('./pages/JourneyWatch'))
const TripShield = lazy(() => import('./pages/TripShield'))
const SmogSense = lazy(() =>
  import('./pages/SmogSense').then((module) => ({ default: module.SmogSense })),
)
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10000 } } })
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Suspense fallback={<State />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/auth" element={<SignInPage />} />
          <Route element={<AppLayout />}>
            <Route path="/app" element={<Home />} />
            <Route path="/app/watch" element={<JourneyWatch />} />
            <Route path="/app/trip" element={<TripShield />} />
            <Route path="/app/air" element={<SmogSense />} />
            <Route path="/app/plans" element={<SavedPlans />} />
            <Route path="/app/travel" element={<FogGuard />} />
            <Route path="/app/profile" element={<Profile />} />
            <Route path="/app/alerts" element={<Alerts />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </QueryClientProvider>,
)
