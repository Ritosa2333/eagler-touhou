import type {ReactNode} from 'react';
import {TicketPrint} from '../launcher/TicketPrint';
import './room-ticket.css';

interface RoomTicketProps {
  heading: ReactNode;
  details: ReactNode;
  info: ReactNode;
  players: ReactNode;
  action: ReactNode;
}

export function RoomTicket({heading, details, info, players, action}: RoomTicketProps) {
  return <article className="room-pass">
    <TicketPrint/>
    <div className="pass-work">
      <div className="pass-heading">{heading}{details}</div>
      {info}
    </div>
    {players}
    {action}
  </article>;
}
