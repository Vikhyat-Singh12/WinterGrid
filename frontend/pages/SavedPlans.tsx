import { copy, ui } from '../uiText'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Bookmark, Check, RefreshCw, Trash2 } from 'lucide-react'
import { hm, localDate, type Plan, type PlanData } from '../../shared/dataModels'
import { useApiMutation, useGet, useMe } from '../apiClient'
import { Heading, Label, State, Status } from '../components/SharedUI'
export function usePlanToEdit() {
  return (useLocation().state as { plan?: Plan } | null)?.plan
}
export function SavePlan({ input }: { input: PlanData['input'] }) {
  const edit = usePlanToEdit()
  const [open, set] = useState(false),
    act = useApiMutation()
  if (act.isSuccess)
    return (
      <Link className="btn" to="/app/plans">
        <Check />
        {ui.savedViewPlans}
      </Link>
    )
  return (
    <div>
      <button onClick={() => set(!open)}>
        <Bookmark />
        {edit ? 'Update plan' : copy.save}
      </button>
      {open && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            act.mutate({
              path: '/plans' + (edit ? '/' + edit.id : ''),
              method: edit ? 'PATCH' : 'POST',
              body: {
                title: fd.get('title'),
                alerts: fd.has('alerts'),
                input,
                revision: edit?.revision,
              },
            })
          }}
        >
          <Label title={ui.planName}>
            <input
              name="title"
              required
              maxLength={70}
              defaultValue={
                edit?.title ||
                ('stops' in input
                  ? 'Multi-stop trip'
                  : 'mode' in input
                    ? 'Morning road trip'
                    : input.activity)
              }
            />
          </Label>
          <label className="check">
            <input type="checkbox" name="alerts" defaultChecked={edit?.alerts} /> Monitor with
            JourneyWatch
          </label>
          <p className="small">{ui.savesYourSelectedLocationsAndComparison}</p>
          <div className="actions">
            <button disabled={act.isPending}>{ui.confirmSave}</button>
            <button type="button" className="sub" onClick={() => set(false)}>
              {ui.cancel}
            </button>
          </div>
          {act.error && <State error={act.error} />}
        </form>
      )}
    </div>
  )
}
export function SavedPlans() {
  const me = useMe(),
    q = useGet<Plan[]>('/plans'),
    a = useApiMutation()
  return (
    <>
      <Heading title={ui.savedPlans} desc={ui.revisitAComparisonOrCheckThe} />
      {a.error && <State error={a.error} />}
      {!q.data ? (
        <State error={q.error} retry={q.refetch} />
      ) : (
        ['Upcoming', 'Past'].map((label, i) => {
          const list = q.data.filter(
            (p) =>
              Number(
                Date.parse(p.watch?.finish ?? p.start) < (me.dataMode === 'demo' ? me.now : Date.now()),
              ) === i,
          )
          return (
            <section className="card stack" key={label}>
              <h2>{label}</h2>
              {!list.length && <p>{copy.empty}</p>}
              {list.map((p) => (
                <div key={p.id} className="item">
                  <div className="row">
                    <h3>{p.title}</h3>
                    <Status value={p.status} />
                  </div>
                  <p>
                    {localDate(Date.parse(p.start))} · {hm(p.start)} IST · {p.summary}
                  </p>
                  <div className="actions">
                    <Link
                      className="btn"
                      state={{ plan: p }}
                      to={
                        'stops' in p.input ? '/app/trip' : 'mode' in p.input ? '/app/travel' : '/app/air'
                      }
                    >
                      {ui.openEdit}
                    </Link>
                    {!i && (
                      <>
                        <button
                          className="sub"
                          disabled={a.isPending}
                          onClick={() => a.mutate({ path: '/plans/' + p.id + '/refresh' })}
                        >
                          <RefreshCw />
                          {ui.reEvaluate}
                        </button>
                        <Link className="sub" to={'/app/watch#' + p.id}>
                          {p.alerts ? 'Monitoring · JourneyWatch' : 'JourneyWatch'}
                        </Link>
                      </>
                    )}
                    <button
                      className="sub"
                      onClick={() => {
                        if (confirm('Delete this saved plan?'))
                          a.mutate({ path: '/plans/' + p.id, method: 'DELETE' })
                      }}
                    >
                      <Trash2 />
                      {ui.delete}
                    </button>
                  </div>
                  <small>
                    Revision {p.revision} · checked at {hm(p.generatedAt)} IST
                  </small>
                </div>
              ))}
            </section>
          )
        })
      )}
    </>
  )
}
