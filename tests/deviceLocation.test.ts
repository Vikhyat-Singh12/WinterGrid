// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { requestDeviceLocation } from '../frontend/maps/useDeviceLocation'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function start() {
  vi.useFakeTimers()
  const getCurrentPosition = vi.fn()
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })
  const accept = vi.fn(),
    fail = vi.fn(),
    retry = vi.fn()
  const stop = requestDeviceLocation(accept, fail, retry)
  return { accept, fail, retry, stop, getCurrentPosition }
}

it('accepts a standard browser fix that takes eight seconds without starting over', () => {
  vi.useFakeTimers()
  const getCurrentPosition = vi.fn((success, error, options: PositionOptions) => {
    if (options.enableHighAccuracy) return error({ code: 2 })
    if (options.timeout! < 8000) return setTimeout(() => error({ code: 3 }), options.timeout)
    setTimeout(() => success({ coords: { latitude: 19.1, longitude: 72.9 } }), 8000)
  })
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })
  const accept = vi.fn(),
    fail = vi.fn(),
    retry = vi.fn()
  requestDeviceLocation(accept, fail, retry)
  vi.advanceTimersByTime(8000)
  expect(accept).toHaveBeenCalledWith({ lat: 19.1, lon: 72.9 })
  expect(getCurrentPosition).toHaveBeenCalledOnce()
  expect(retry).not.toHaveBeenCalled()
  expect(fail).not.toHaveBeenCalled()
})
it.each([2, 3])('keeps standard accuracy and recent fixes available after position error %s', (code) => {
  const { accept, fail, retry, getCurrentPosition } = start()
  getCurrentPosition.mock.calls[0][1]({ code })
  expect(retry).toHaveBeenCalledOnce()
  vi.runAllTimers()
  for (const call of getCurrentPosition.mock.calls) {
    expect(call[2]).toEqual({ enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 })
  }
  getCurrentPosition.mock.calls[1][0]({ coords: { latitude: 0, longitude: 78.12 } })
  expect(accept).toHaveBeenCalledWith({ lat: 0, lon: 78.12 })
  expect(fail).not.toHaveBeenCalled()
})
it('stops at denial without retrying or returning a point', () => {
  const { accept, fail, getCurrentPosition } = start()
  getCurrentPosition.mock.calls[0][1]({ code: 1 })
  vi.runAllTimers()
  expect(getCurrentPosition).toHaveBeenCalledOnce()
  expect(fail).toHaveBeenCalledWith(expect.stringMatching(/permission denied/))
  expect(accept).not.toHaveBeenCalled()
})
it('cancels delayed retries and ignores a late callback', () => {
  const { accept, stop, getCurrentPosition } = start()
  getCurrentPosition.mock.calls[0][1]({ code: 2 })
  stop()
  vi.runAllTimers()
  getCurrentPosition.mock.calls[0][0]({ coords: { latitude: 17, longitude: 70 } })
  expect(accept).not.toHaveBeenCalled()
  expect(getCurrentPosition).toHaveBeenCalledOnce()
})
it('reports persistent failure without inventing a position', () => {
  const { accept, fail, getCurrentPosition } = start()
  getCurrentPosition.mock.calls[0][1]({ code: 2 })
  vi.runAllTimers()
  getCurrentPosition.mock.calls[1][1]({ code: 2 })
  vi.runAllTimers()
  expect(getCurrentPosition).toHaveBeenCalledTimes(2)
  expect(fail).toHaveBeenCalledWith(expect.stringMatching(/Location Services/))
  expect(accept).not.toHaveBeenCalled()
})
