import { useId } from 'react'
import type { Journey } from '../../backend/planning/forecastRanking'
export function Terrain() {
  const id = useId()
  return (
    <>
      <defs>
        <pattern
          id={id}
          width="105"
          height="68"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-21)"
        >
          <rect width="105" height="68" fill="#e8eeef" />
          <path
            d="M0 0H105V68H0Z M0 27H105M35 0V68M77 27V68"
            stroke="white"
            strokeWidth="3"
            fill="none"
          />
        </pattern>
      </defs>
      <rect width="640" height="400" fill={'url(#' + id + ')'} />
      <path
        fill="#cce7d8"
        d="M0 0H168L127 43L144 80L0 133ZM640 250L521 292L552 375H640ZM239 240l54 -18 24 58 -58 24zM415 0h121l-16 36 -57 32Z"
      />
      <g stroke="white" strokeWidth="9" fill="none">
        <path d="M-10 340L225 144L435 61L645 108M96 -8L190 190L178 405M350 411L308 172L407 -5M0 150L118 174L244 324L633 179M512 -15L456 220L593 352" />
      </g>
      <path
        d="M240 -10Q310 69 378 94T402 194T430 305T461 414"
        stroke="#add9ef"
        strokeWidth="26"
        fill="none"
      />
      <g fill="#587784" fontSize="12" fontWeight="700" letterSpacing="2">
        <text x="34" y="66">
          NORTH PARK
        </text>
        <text x="478" y="330">
          EAST END
        </text>
        <text x="270" y="180">
          CENTRAL
        </text>
      </g>
    </>
  )
}
const lines = [
  [
    [64, 284],
    [190, 122],
    [359, 81],
    [565, 103],
  ],
  [
    [64, 284],
    [240, 318],
    [446, 249],
    [565, 103],
  ],
  [
    [64, 284],
    [238, 194],
    [412, 150],
    [565, 103],
  ],
]
export function DemoRouteDiagram({
  options,
  active,
  select,
}: {
  options: Journey[]
  active: Journey
  select: (j: Journey) => void
}) {
  return (
    <div className="diagram">
      <svg viewBox="0 0 640 380" role="group" aria-label="Schematic route comparison">
        <Terrain />
        {options
          .map((j, i) => ({ j, i }))
          .sort((a, b) => Number(a.j === active) - Number(b.j === active))
          .map(({ j, i }) => {
            const pts = lines[i],
              selected = j === active
            return (
              <g
                key={j.id}
                role="button"
                tabIndex={0}
                aria-label={'Show route ' + j.route}
                onClick={() => select(j)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') select(j)
                }}
                style={{ cursor: 'pointer' }}
              >
                {pts.slice(1).map(([x, y], k) => {
                  const [a, b] = pts[k],
                    path =
                      'M' +
                      a +
                      ' ' +
                      b +
                      ' L' +
                      (a + (x - a) * 0.45) +
                      ' ' +
                      (b + (y - b) * 0.6) +
                      ' L' +
                      x +
                      ' ' +
                      y
                  const unknown = j.evidence.some(
                    (e) => e.score == null && Math.floor((e.leg * 3) / (j.checkpoints.length - 1)) === k,
                  )
                  const affected = j.evidence.some(
                    (e) => e.flag && Math.floor((e.leg * 3) / (j.checkpoints.length - 1)) === k,
                  )
                  return (
                    <g key={k} fill="none" strokeLinecap="round" strokeLinejoin="round">
                      <path d={path} stroke="white" strokeWidth={selected ? 14 : 10} />
                      <path
                        d={path}
                        stroke={
                          unknown ? '#7d708e' : affected ? '#d95334' : selected ? '#008881' : '#627996'
                        }
                        strokeWidth={selected ? 8 : 5}
                        strokeDasharray={unknown ? '3 9' : affected ? '10 7' : undefined}
                      />
                      <circle cx={x} cy={y} r="6" fill="white" stroke="#1e3a50" strokeWidth="3" />
                    </g>
                  )
                })}
                <g transform={'translate(' + pts[1][0] + ',' + (pts[1][1] - 33) + ')'}>
                  <rect
                    x="-49"
                    y="-17"
                    width="98"
                    height="34"
                    rx="10"
                    fill={selected ? '#0b3044' : 'white'}
                  />
                  <text
                    textAnchor="middle"
                    y="6"
                    fill={selected ? 'white' : '#193146'}
                    fontWeight="800"
                    fontSize="16"
                  >
                    {j.route} · {Math.round(j.minutes)} min
                  </text>
                </g>
              </g>
            )
          })}
        {[
          [64, 284, 'Start'],
          [565, 103, 'End'],
        ].map(([x, y, label]) => (
          <g key={x} transform={'translate(' + x + ',' + y + ')'}>
            <circle r="12" fill="#09273e" stroke="white" strokeWidth="4" />
            <text
              y="34"
              fontWeight="800"
              textAnchor="middle"
              stroke="white"
              strokeWidth="5"
              paintOrder="stroke"
            >
              {label}
            </text>
          </g>
        ))}
      </svg>
      <div className="legend">
        <span>━ Selected</span>
        <span>┄ Flagged section</span>
        {options.some((j) => j.score === null) && <span>··· Unknown</span>}
        <span>Route diagram · schematic</span>
      </div>
    </div>
  )
}
