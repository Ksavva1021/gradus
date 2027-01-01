const P = {
  weight: 'M7 7v10M4 9v6M17 7v10M20 9v6M7 12h10', level: 'M5 3v18M19 3v18M5 8h14M9 8v3M9 11h6v8H9zM9 15h6',
  body: 'M12 3a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 1 0 0-4.400M4 10l5 1v4l-2 6M20 10l-5 1v4l2 6M9 11h6', cardio: 'M3 12h4l3-8 4 16 3-8h4',
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z', progress: 'M5 20v-6M12 20V5M19 20v-10', plan: 'M5 6h14v14H5zM5 11h14M9 3.500V7M15 3.500V7',
  settings: 'M4 8h8M18 8h2M4 16h2M12 16h8M15 5.400a2.600 2.600 0 1 0 0 5.200a2.600 2.600 0 1 0 0-5.200M9 13.400a2.600 2.600 0 1 0 0 5.200a2.600 2.600 0 1 0 0-5.200',
  minus: 'M5 12h14', back: 'M15 5l-7 7 7 7', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', check: 'M5 12.5l4.500 4.500L19 7.500', note: 'M5 4h14v11H12l-4 4v-4H5z',
  shuffle: 'M4 7h3l9 10h4M4 17h3l2.500-2.800M13.500 9.500L16 7h4M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500',
  plus: 'M12 5v14M5 12h14', cloud: 'M7 18a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1.500A3.300 3.300 0 0 1 17 18z',
};
export type IconName = keyof typeof P;
export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[name]} /></svg>
);
