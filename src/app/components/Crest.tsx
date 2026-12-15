import { useId } from 'react';

// Small original heraldic marks, keyed by the existing local hero manifest.
const symbols: Record<string, string> = {
  sword: 'M0 24C-26 19-29 3-29-6Q-7-4 0 24M0 24C26 19 29 3 29-6Q7-4 0 24M0 12Q-19-8 0-31Q19-8 0 12',
  spear: 'M-22 21L-15-4L-24 2L0-29L-4-4L9-14L-5 9L-1 4ZM-4 24L21-16L16 2L25-3L16 17Z',
  star: 'M0-32L7-10L29-9L12 5L18 26L0 14L-18 26L-12 5L-29-9L-7-10Z M0-20L-5-4L-16-5L0 6Z',
  fan: 'M-29-13Q-22-21-16-21L-6 13ZM-12-24Q0-29 12-24L0 18ZM16-21Q22-21 29-13L6 13ZM-5 22L0 16L5 22L0 28Z',
  staff: 'M0 29C-40 13-7-13-8-19Q-6-12-5-2Q7-12 3-30C19-20 13-8 18-8L23-12Q32 13 6 28Q15 13 3 4Q-10 15 0 29',
  bow: 'M0-32L7-19L20-23L19-9L32 0L19 9L20 23L7 19L0 32L-7 19L-20 23L-19 9L-32 0L-19-9L-20-23L-7-19Z M0-14A14 14 0 1 0 0 14A14 14 0 1 0 0-14 M0-8L7 0L0 8L-7 0Z',
  halberd: 'M-31 19L-14-11L-10-3L0-27L13 0L18-8L31 19ZM0-15L-12 9L-2 3L0 7L6 1Z',
  blade: 'M-33-23L-7-10L0 23L-17 9L-24-3L-14 2L-26-9ZM33-23L7-10L0 23L17 9L24-3L14 2L26-9ZM0-25L5-16L0-8L-5-16Z',
  hammer: 'M-25-15L0-29L25-15L0-3ZM-26-10L-3 3V29L-26 14ZM26-10L3 3V29L26 14Z',
  axe: 'M-23 26C-17 4-34-10 28-25Q25 20-7 23L-14 24L17-13L-18 17Z',
  serpent: 'M-29 3L-9-20L8-20L-4-5L23-10L-10 27L-5 8L-18 10L-10 0Z',
  horn: 'M6-29A29 29 0 1 0 28 9A24 24 0 0 1 6-29M16-22L20-11L31-8L20-4L16 6L12-4L1-8L12-11Z'
};

export function Crest({ symbol }: { symbol: string }) {
  const id = useId();
  return <svg className="crest" viewBox="-52 -52 104 104" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id={id} x2=".3" y2="1">
        <stop stopColor="#fff" /><stop offset=".48" stopColor="currentColor" /><stop offset="1" stopColor="var(--hero-accent)" />
      </linearGradient>
    </defs>
    <path d="M0-48L39-24V22L0 48L-39 22V-24Z" stroke="currentColor" fill="#030b1a" fillOpacity=".56" strokeOpacity=".62"/>
    <circle r="36.5" stroke="currentColor" opacity=".6" strokeDasharray="1 4.1"/>
    <path d={symbols[symbol] ?? symbols.star} fillRule="evenodd" fill={`url(#${id})`} />
    <path d="M0-51L4-44L0-37L-4-44ZM0 51L4 44L0 37L-4 44Z" fill="#ffedbf"/>
  </svg>;
}
