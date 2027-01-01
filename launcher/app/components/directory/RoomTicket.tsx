import type {ReactNode} from 'react';
import {TicketPrint} from '../launcher/TicketPrint';
import './room-ticket.css';

interface RoomTicketProps {
  heading: ReactNode;
  details: ReactNode;
  info: ReactNode;
  players: ReactNode;
  facts: ReactNode;
  action: ReactNode;
}

export function RoomTicket({heading, details, info, players, facts, action}: RoomTicketProps) {
  return <article className="room-pass">
    <TicketPrint/>
    <div className="pass-work">
      <div className="pass-heading">{heading}{details}</div>
      {info}
    </div>
    {players}
    {facts}
    {action}
  </article>;
}
