import type {ReactNode} from 'react';
import {TicketPrint} from '../launcher/TicketPrint';
import './room-ticket.css';

interface RoomTicketProps {
  heading: ReactNode;
  info: ReactNode;
  players: ReactNode;
  facts: ReactNode;
  action: ReactNode;
}

export function RoomTicket({heading, info, players, facts, action}: RoomTicketProps) {
  return <article className="room-pass">
    <TicketPrint/>
    <div className="pass-work">
      {heading}
      {info}
    </div>
    {players}
    {facts}
    {action}
  </article>;
}
