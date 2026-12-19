import { useCallback, useEffect, useRef, useState } from 'react'
import { point, type Point } from '../../shared/dataModels'

const denied =
  'Location permission denied. Allow location for this site in the browser and for the browser in your device settings, then try again.'
const unavailable =
  'Your browser could not find a position after two attempts. Check its access to Location Services and your Wi-Fi connection, then try again.'
const timedOut = 'The location request timed out. Check your connection, then try again.'
const unsupported = 'Location access requires a supported browser on localhost or HTTPS.'

// Keep the original picker settings on both attempts. Switching accuracy
// or forcing a fresh fix would discard a recent standard browser position.
const positionOptions: PositionOptions = { timeout: 10000, maximumAge: 60000, enableHighAccuracy: false }

export function requestDeviceLocation(
  accept: (p: Point) => void,
  fail: (message: string) => void,
  retrying: () => void,
) {
  let cancelled = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  function attempt(retry: boolean) {
    if (cancelled) return
    function reject(code: number) {
      if (cancelled) return
      if (code === 1) return fail(denied)
      if (retry) return fail(code === 3 ? timedOut : unavailable)
      retrying()
      retryTimer = setTimeout(() => attempt(true), 800)
    }
    try {
      if (!navigator.geolocation || window.isSecureContext === false) return fail(unsupported)
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (cancelled) return
          const result = point.safeParse({ lat: coords.latitude, lon: coords.longitude })
          if (!result.success) return reject(2)
          accept(result.data)
        },
        (error) => reject(error.code),
        positionOptions,
      )
    } catch (error) {
      reject(
        error instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(error.name)
          ? 1
          : 2,
      )
    }
  }

  attempt(false)
  return () => {
    cancelled = true
    clearTimeout(retryTimer)
  }
}

export function useDeviceLocation() {
  const stop = useRef<(() => void) | undefined>(undefined)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const cancel = useCallback(() => {
    stop.current?.()
    setProgress('')
    setError('')
  }, [])
  useEffect(() => () => stop.current?.(), [])
  const locate = useCallback((accept: (point: Point) => void) => {
    stop.current?.()
    setError('')
    setProgress('Locating…')
    stop.current = requestDeviceLocation(
      (p) => {
        setProgress('')
        accept(p)
      },
      (message) => {
        setProgress('')
        setError(message)
      },
      () => setProgress('Retrying location…'),
    )
  }, [])
  return { locate, cancel, progress, error }
}
