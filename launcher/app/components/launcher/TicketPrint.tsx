import {useId} from 'react';
import './ticket-print.css';

export function TicketPrint() {
  const id = useId();
  return <span className="ticket-print" aria-hidden="true">
    <svg aria-hidden="true" viewBox="0 0 300 100">
      <defs>
        <clipPath id={id + '-fan'}>
          <path d="M-18 -21H18V-10.3923A20.7846 20.7846 0 0 0 0 0A20.7846 20.7846 0 0 0 -18 -10.3923Z"/>
        </clipPath>
        <path id={id + '-wave'} clipPath={`url(#${id}-fan)`} fill="none" stroke="currentColor" strokeWidth="1.08"
          d="M-20.7846 0a20.7846 20.7846 0 0 1 41.5692 0 M-16.64 0a16.64 16.64 0 0 1 33.28 0 M-12.47 0a12.47 12.47 0 0 1 24.94 0 M-8.31 0a8.31 8.31 0 0 1 16.62 0 M-4.16 0a4.16 4.16 0 0 1 8.32 0"/>
        <pattern id={id} width="36" height="20.7846" patternUnits="userSpaceOnUse">
          <use href={'#'+id+'-wave'} x="18" y="20.7846"/>
          <use href={'#'+id+'-wave'} y="10.3923"/><use href={'#'+id+'-wave'} x="36" y="10.3923"/>
          <use href={'#'+id+'-wave'} y="31.1769"/><use href={'#'+id+'-wave'} x="36" y="31.1769"/>
        </pattern>
      </defs>
      <path fill={`url(#${id})`} opacity=".62" d="M0 45Q48 28 110 77L275 3H300V100H0Z"/>
      <path fill="currentColor" opacity=".16" transform="translate(-9 -17) scale(.53 .52)"
        d="M600 46H390a6 6 0 0 0 0 12h85a5 5 0 0 1 0 10H254a10 10 0 0 0 0 20h78a6 6 0 0 1 0 12H130a7 7 0 0 0 0 14h92a5 5 0 0 1 0 10H42a10 10 0 0 0 0 20h313a6 6 0 0 1 0 12H251a12 12 0 0 0 0 24h179a5 5 0 0 1 0 10H175a5 5 0 0 0 0 10h92a5 5 0 0 1 0 10H88a12 12 0 0 0 0 24h512Z"/>
    </svg>
    <svg aria-hidden="true" viewBox="0 0 56 100" preserveAspectRatio="xMidYMid slice">
      <rect width="100%" height="100%" fill={`url(#${id})`}/>
    </svg>
  </span>;
}
