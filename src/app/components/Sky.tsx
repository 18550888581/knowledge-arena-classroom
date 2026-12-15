import { useId, type CSSProperties } from 'react';

type Mark = 'solo' | 'pk' | 'relay' | 'profile' | 'timed';

// A common emblem for the hall and the relay. The number of lit stars is the
// actual number of correct submissions, not a timer-driven approximation.
export function Orrery({ count = 0, total = 0 }: { count?: number; total?: number }) {
  return (
    <svg viewBox="-200 -200 400 400" className="orrery" fill="none" aria-hidden="true">
      <g stroke="currentColor">
        <circle r="173" opacity=".28" />
        <circle r="145" strokeDasharray="1 6.592" strokeWidth="4" opacity=".5" />
        <circle r="132" opacity=".7" />
        <circle r="123" opacity=".3" />
        <g className="sky-turn">
          {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
            <path key={a} transform={`rotate(${a})`} d="M0 -189L4 -173L0 -157L-4 -173Z M-4 -150L0 -140L4 -150" fill="currentColor" />
          ))}
          <path d="M-95 -144A173 173 0 0 1 95 -144 M-95 144A173 173 0 0 0 95 144" strokeWidth="3" />
        </g>
        <g className="sky-turn reverse" opacity=".58">
          <ellipse rx="155" ry="86" transform="rotate(32)" />
          <ellipse rx="155" ry="86" transform="rotate(-32)" />
          <circle r="8" cx="-106" cy="-106" fill="currentColor" />
          <circle r="4" cx="106" cy="106" fill="currentColor" />
        </g>
      </g>
      {Array.from({ length: total }, (_, i) =>
        <g key={i} transform={`rotate(${i * 360 / total}) translate(0 -132)`}>
          <path d="M0 -15L11 0L0 15L-11 0Z" fill="#132039" stroke="currentColor" strokeWidth="1.2" />
          <path d="M0 -10L7 0L0 10L-7 0Z" fill={i < count ? '#ffe4a1' : '#405277'} className={i < count ? 'sky-lit' : ''} />
        </g>)}
    </svg>
  );
}

export function Sky() {
  return <div className="night-sky" aria-hidden="true">
    {Array.from({ length: 46 }, (_, i) => <i key={i} style={{
      left: ((i * 71 + i * i * 5) % 101) + '%', top: (i * 29 % 80) + '%',
      animationDelay: `${-i * .67}s`, animationDuration: `${5 + i % 8}s`
    }} />)}
  </div>;
}

export function Sigil({ mark }: { mark: Mark }) {
  const id = useId();
  const lit = `url(#${id}-lit)`;
  const shade = `url(#${id}-shade)`;
  const star = 'M0 -51 L9 -12 L37 0 L9 10 L0 51 L-9 10 L-37 0 L-9 -12 Z';
  return (
    <svg className="sigil" viewBox="-120 -90 240 180" aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <linearGradient id={id+'-lit'} x2=".32" y2="1">
          <stop stopColor="#fff" /><stop offset=".42" stopColor="currentColor" /><stop offset="1" stopColor="var(--deep)" />
        </linearGradient>
        <linearGradient id={id+'-shade'} x2=".8" y2="1">
          <stop stopColor="var(--deep)" /><stop offset="1" stopColor="currentColor" stopOpacity=".1" />
        </linearGradient>
      </defs>
      <circle r="63" stroke="currentColor" opacity=".27" />
      <circle r="68" stroke="currentColor" strokeDasharray="1 4" opacity=".62"/>
      {[-1,1].map(n=><g key={n} transform={`scale(${n},1)`} stroke="currentColor">
        <path d="M62 0H101M70 -6H83M70 6H83" opacity=".6" />
        <path d="M91 -6L97 0L91 6L85 0Z" fill="currentColor" />
        <path d="M48 -48L55 -55M48 48L55 55" />
      </g>)}
      {mark === 'solo' && <>
        <path d="M-81 35L-48 -24L-28 1L-3 -39L16 -1L42 -18L81 35Z" fill={shade} stroke="currentColor"/>
        <path d="M-68 32L-45 -15L-49 8L-38 4L-30 17L-4 -36L-6 1L9 -8L32 30L42 -14L74 33Z" fill={lit}/>
        <path d="M-6 -36V-70M-4 -67Q11 -72 29 -62L13 -55L26 -48Q12 -54 -4 -51Z" fill={lit} stroke="#fff5ca" strokeWidth="2"/>
        <path d="M-77 39H77M-54 46H49M-21 53H23" stroke={lit} strokeWidth="2"/>
      </>}
      {mark === 'pk' && <>
        {[-1,1].map(n=><g key={n} transform={`scale(${n},1)`}>
          <path d="M9 -25L87 -57L69 -26L23 -4L65 -18L52 1L23 14L44 9L30 30L8 39Z" fill={lit} stroke="currentColor" />
          <path d="M26 -26L76 -49L62 -34L30 -17" fill={shade}/>
          <path d="M64 28L70 34L64 40L58 34Z" fill="currentColor" />
        </g>)}
        <path d="M0 -62L43 -26L32 24L0 65L-32 24L-43 -26Z" fill="#362338" stroke={lit} strokeWidth="4" />
        <path d="M0 -53L34 -23L25 21L0 54L-25 21L-34 -23Z" fill={shade} stroke="#fff0bb" />
        <path d="M0 -53L0 54L-25 21L-34 -23Z" fill="#ffe19c" opacity=".35"/>
        <path d={star} transform="scale(.78)" fill="#fffad8" className="sky-lit" />
      </>}
      {mark === 'relay' && <>
        {[-36,36].map(a=><g key={a} transform={`rotate(${a})`}>
          <ellipse rx="84" ry="27" stroke={lit} strokeWidth="2.5"/>
          <circle cx="84" r="5" fill="#fff5db" /><circle cx="-84" r="6" fill="currentColor"/>
        </g>)}
        <path d="M0 -74L34 -16L29 20L0 69L-29 20L-34 -16Z" fill={shade} stroke={lit} strokeWidth="2"/>
        <path d="M0 -74L-15 -10L0 69L-34 -16Z M0 -74L15 -10L34 -16Z M0 69L15 -10L29 20Z" fill={lit} />
        <path d="M-34 -16L0 11L34 -16M0 11V69" stroke="#fdf4ff" opacity=".65"/>
        <path d={star} transform="translate(0 -6) scale(.62)" fill="#fff" className="sky-lit"/>
      </>}
      {mark === 'timed' && <>
        <circle r="52" fill={shade} stroke={lit} strokeWidth="5" />
        <circle r="43" stroke="#fff5d1" strokeDasharray="2 9.26" strokeWidth="5" />
        <path d="M-12 -64H12 M0 -54V-63 M39 -40L47 -48" stroke={lit} strokeWidth="8" />
        <path d="M0 -40L6 -4L30 18L-6 3Z" fill="#fff7df" />
        <circle r="6" fill="currentColor" />
      </>}
      {mark === 'profile' && <>
        {[-1, 1].map(n=><g key={n} transform={`scale(${n},1)`}>
          <path d="M0 -13Q27 -37 63 -31V35Q28 30 0 51Z" fill={shade} stroke={lit} strokeWidth="4"/>
          <path d="M0 -12Q21 -38 52 -42V21Q24 23 0 47Z" fill={lit}/>
          <path d="M10 -6Q26 -21 44 -23M10 5Q26 -9 44 -12M10 16Q26 3 35 2" stroke="var(--deep)" strokeWidth="3"/>
        </g>)}
        <path d={star} transform="translate(0 -45) scale(.49)" fill="#faffed" className="sky-lit" />
      </>}
      <path d="M0 68l4 6-4 6-4-6Z" fill="currentColor" />
    </svg>
  );
}

export const gemStyle = (color: string, deep: string) => ({ '--gem': color, '--deep': deep } as CSSProperties);
