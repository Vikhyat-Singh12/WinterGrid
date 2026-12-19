import { useId } from 'react'
export function WinterLandscape({ cover = false }: { cover?: boolean }) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 760 420"
      preserveAspectRatio="xMidYMid slice"
      className="landscape"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id + 'sky'} x2="0" y2="1">
          <stop stopColor="#93cfdb" />
          <stop offset=".54" stopColor="#ffecd0" />
          <stop offset="1" stopColor="#d4e9ed" />
        </linearGradient>
        <linearGradient id={id + 'ice'} x2=".3" y2="1">
          <stop stopColor="#d9f5f6" />
          <stop offset="1" stopColor="#5fa4b1" />
        </linearGradient>
        <linearGradient id={id + 'hill'} x2=".8" y2="1">
          <stop stopColor="#357986" />
          <stop offset="1" stopColor="#092e47" />
        </linearGradient>
        <g id={id + 'fir'}>
          <path d="M0 0l-11 33 5-3-12 23 9-3-14 24 20-3v9h6v-9l20 3L9 50l9 3L6 30l5 3Z" />
          <path d="M0 1l-10 31 7-6-8 20 10-5-12 21L0 55Z" fill="#e4fdff" opacity=".37" />
        </g>
      </defs>
      <rect width="760" height="420" fill={'url(#' + id + 'sky)'} />
      <circle cx="515" cy="118" r="76" fill="#fff1c9" opacity=".36" />
      <circle cx="515" cy="118" r="51" fill="#fff6d5" />
      <path
        d="M0 142Q110 107 233 126T441 135Q236 153 0 167M390 88Q578 61 760 80L760 88Z"
        fill="#fff"
        opacity=".45"
      />
      <path d="M0 182L134 115 196 148 334 68 498 179 607 115 760 217V330H0" fill="#8fbac7" />
      <path
        d="M138 115L194 148 334 68 455 150 379 120 359 124 332 87 317 109 293 109 248 151 244 141 197 160Z"
        fill="#e6f7f6"
      />
      <path d="M275 250L465 147 491 156 617 46 732 159 760 151V317Z" fill={'url(#' + id + 'ice)'} />
      <path
        d="M617 46L731 159 668 126 647 93 633 95 610 70 606 112 583 100 537 155 479 180Z"
        fill="#f7fcfc"
      />
      <path d="M617 46L608 112 579 151 601 102 610 70 630 94 650 98 677 139 631 122Z" fill="#77adbd" />
      <path d="M0 114L70 85 279 208 360 163 571 245 760 140V360H0" fill="#6a9fad" />
      <path d="M0 150Q206 191 352 241T760 198V420H0" fill="#acd3da" />
      {Array.from({ length: 84 }, (_, i) => (
        <use
          key={i}
          href={'#' + id + 'fir'}
          transform={
            'translate(' +
            i * 10 +
            ' ' +
            (232 - 22 * Math.sin(i / 9) - i * 0.38) +
            ') scale(' +
            (0.22 + ((i * 7) % 12) / 45) +
            ')'
          }
          fill="#5c929f"
        />
      ))}
      <path d="M0 190Q218 250 389 235T760 211V282Q577 216 403 253T0 271" fill="#e0f5f6" opacity=".68" />
      <path d="M0 209Q183 223 292 258T760 184V420H0" fill="#42818a" />
      <path d="M0 288Q188 237 381 263T760 230V420H0" fill="#dff1f1" />
      <path
        d="M363 260Q616 277 451 301C281 326 288 356 713 430"
        stroke="#65939f"
        strokeWidth="4"
        fill="none"
      />
      <path
        d="M363 260Q599 277 449 300C250 326 312 378 559 425H759C354 345 335 337 470 308Q628 275 363 260"
        fill="#315368"
      />
      <path
        d="M388 262Q598 279 457 304C292 334 334 359 642 425"
        stroke="#f9e19c"
        strokeWidth="3"
        strokeDasharray="15 11"
        fill="none"
      />
      <path
        d="M0 283Q139 234 280 290L328 420H0M760 265Q658 270 576 368L760 396Z"
        fill={'url(#' + id + 'hill)'}
      />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
        <use
          key={i}
          href={'#' + id + 'fir'}
          transform={
            'translate(' +
            (i < 7 ? i * 48 : 760 - (i - 7) * 36) +
            ' ' +
            (120 + (i % 7) * 21) +
            ') scale(' +
            (2.45 - (i % 7) * 0.24) +
            ')'
          }
          fill={i % 2 ? '#174c60' : '#0b3c52'}
        />
      ))}
      {cover && (
        <>
          <path
            d="M349 260Q562 239 570 311Q573 343 747 398L714 441H577Q487 364 506 316Q539 249 349 260"
            fill="#315368"
          />
          <path
            d="M368 260Q547 245 543 302T658 420"
            stroke="#ffde91"
            strokeWidth="3.5"
            strokeDasharray="14 10"
            fill="none"
          />
        </>
      )}
      <g transform={cover ? 'translate(535 274) rotate(7) scale(.85)' : 'translate(437 298) rotate(7)'}>
        <ellipse fill="#092f43" opacity=".28" rx="53" ry="10" cy="50" />
        <rect x="-32" y="29" width="12" height="23" rx="4" fill="#112938" />
        <rect x="16" y="29" width="12" height="23" rx="4" fill="#112938" />
        <path
          d="M-31 -14Q-32 -24 -18 -24H17Q26 -24 29 -16L34 29Q34 44 22 44H-26Q-36 44 -35 33Z"
          fill="#ffb740"
          stroke="#b26820"
          strokeWidth="2"
        />
        <rect x="-27" y="-13" width="52" height="29" rx="5" fill="#113a51" />
        <path d="M-23 -10H17L-7 12H-23Z" fill="#6a9da8" />
        <rect x="-11" y="23" width="20" height="11" rx="3" fill="#354b53" />
        <circle cx="-23" cy="28" r="6" fill="#fff9cf" />
        <circle cx="21" cy="28" r="6" fill="#fff9cf" />
        <path d="M-23 28L-104 115H-30ZM21 28L-45 115H40Z" fill="#fff1ae" opacity=".32" />
      </g>
    </svg>
  )
}
