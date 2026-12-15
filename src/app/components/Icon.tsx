const P: Record<string, string> = {
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  play: 'M8 5l12 7-12 7z',
  back: 'M15 5l-7 7 7 7',
  home: 'M3 11l9-8 9 8M5.5 10v10h5v-6h3v6h5V10',
  next: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  exitfs: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  sound: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11',
  mute: 'M4 10v4h4l5 4V6L8 10zM17 9l5 6M22 9l-5 6',
  swords: 'M4 4l9 9M20 4l-9 9M5 15l4 4M19 15l-4 4M3 21l3-3M21 21l-3-3',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-7 8-7s8 3 8 7',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-3.4 3-6 7-6s7 2.6 7 6M17 11a3 3 0 100-6M18 14c2.4.5 4 2.2 4 5',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  dice: 'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01',
  crown: 'M3 8l4 4 5-7 5 7 4-4-2 11H5z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  timer: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l3 2M9 2h6',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h.01',
  book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19a2 2 0 012-2h13',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 .5-1.5-1L15 4h-4l-.5 2.5-1.5 1L7 7 5 11l2 1v1l-2 1 2 4 2-.5 1.5 1L11 20h4l.5-2.5 1.5-1 2 .5 2-4-2-1z',
  stop: 'M6 6h12v12H6z',
  refresh: 'M20 12a8 8 0 10-3 6.2M20 4v5h-5',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  heart: 'M12 21s-8-5.2-8-11a4.5 4.5 0 018-2.7A4.5 4.5 0 0120 10c0 5.8-8 11-8 11z',
  skull: 'M12 3a8 8 0 00-5 14v3h3v-2h4v2h3v-3a8 8 0 00-5-14zM9 11h.01M15 11h.01'
};

export function Icon({ name, size = 24, className }: { name: keyof typeof P | string; size?: number; className?: string }) {
  return (
    <svg style={{ width: `${size / 20}rem`, height: `${size / 20}rem`, flex: 'none' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={P[name] ?? ''} />
    </svg>
  );
}
