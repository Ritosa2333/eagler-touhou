import {competitionForProduct,normalizeMatch,COMPETITIONS} from '../../../common/contracts/competition.mjs';
import {th19PlayerStats} from './th19-room-stats.mjs';
import {randomUUID} from 'node:crypto';

function currentSeats(room, ids) {
  return ids?.length === 2 && ids[0] !== ids[1] && ids.every((id, side) => id && room.lobby.seats?.[side]?.clientId === id);
}

export function reconcileDuel(room) {
  if (room.competitionDuel && !currentSeats(room, room.competitionDuel.clientIds)) room.competitionDuel = null;
}

export function bindDuel(room, run, players = null) {
  if (!competitionForProduct(room.id) || !currentSeats(room, run.lobbyClientIds)) return;
  reconcileDuel(room);
  const duel = room.competitionDuel;
  if (!duel || players?.some((player, side) => player !== duel.players?.[side])) {
    room.competitionDuel = {id: randomUUID(), startedAt: Date.now(), clientIds: [...run.lobbyClientIds], players, wins: [0, 0], frames: 0};
  }
  run.competitionDuel = room.competitionDuel;
}

export function playerStats(room, clientId) {
  if (room.id.startsWith('th19mp-')) return th19PlayerStats(room, clientId);
  if (room.id.startsWith('th03mp-')&&!room.competitionDuel) {const value=room.th09Stats?.get(clientId);return {wins:value?.wins||0,losses:value?.losses||0,minutes:Math.floor((value?.frames||0)/3600)};}
  if (!competitionForProduct(room.id)) return undefined;
  const duel = room.competitionDuel;
  const side = duel && currentSeats(room, duel.clientIds) ? duel.clientIds.indexOf(clientId) : -1;
  return side < 0 ? {wins:0, losses:0, minutes:0} :
    {wins:duel.wins[side], losses:duel.wins[1 - side], minutes:Math.floor(duel.frames*COMPETITIONS[competitionForProduct(room.id)].frameMs/60000)};
}

function confirmResult(room, run, side, message, recordRound, active) {
  const duel = run.competitionDuel;
  const players = duel.players;
  if (!recordRound || !players || (players[0] && players[0] === players[1])) return;
  const {serial, start, frames, winner, characters} = message;
  const confirmations = run.competitionFinals ||= [{last:-1, results:new Map()}, {last:-1, results:new Map()}];
  const own = confirmations[side];
  const peer = confirmations[1 - side].results.get(start);
  if (start <= own.last || (!active && !peer)) return;
  const nicknames = peer?.nicknames ?? run.lobbyClientIds.map((_, index) => room.lobby.seats[index]?.name || null);
  own.last = start;
  own.results.set(start, {frames, winner, characters, nicknames});
  if (own.results.size > 16) own.results.delete(own.results.keys().next().value);
  if (peer?.frames !== frames || peer.winner !== winner) return;
  const bothHaveCharacters = characters && peer.characters;
  if(competitionForProduct(room.id)!=='th09'&&!bothHaveCharacters)return;
  if (bothHaveCharacters && characters.some((character, index) => character !== peer.characters[index])) return;
  recordRound({duelId:duel.id, roundId:serial + ':' + start, startedAt:duel.startedAt, players, winner, frames,
    ...(bothHaveCharacters ? {characters, nicknames} : {})});
}

// Legacy clients still supply the room's live scoreboard. Account history
// requires identical confirmed results from both admitted seats.
export function acceptMatchStats(room, run, clientId, message, recordRound) {
  const game=competitionForProduct(room.id),ratedProduct=!!game;
  if (!normalizeMatch(game,message))return false;
  if (!ratedProduct || !run?.competitionDuel || message.serial !== room.lobby.startSerial) return false;
  const active = !run.ended && run.competitionDuel === room.competitionDuel && currentSeats(room, run.lobbyClientIds);
  const side = run.lobbyClientIds.indexOf(clientId);
  const {start, frames, winner, characters} = message;
  if(side<0)return false;
  // A seat can disconnect after its report reaches the Relay. While this run
  // exists, the other bound seat may still complete that pending result.
  if (ratedProduct && winner !== undefined) confirmResult(room, run, side, message, recordRound, active);
  if (side !== 0 || !active) return false;
  let cursor = run.competitionStatsCursor;
  if (cursor && (start < cursor.start || (start > cursor.start && start < cursor.start + cursor.frames))) return false;
  const newMatch = !cursor || start > cursor.start;
  if (newMatch) cursor = run.competitionStatsCursor = {start,frames:0,ended:false};
  if (cursor.ended || frames < cursor.frames) return false;
  const delta = frames - cursor.frames;
  if (!delta && winner === undefined && !newMatch) return false;
  const duel = run.competitionDuel;
  duel.frames += delta;
  cursor.frames = frames;
  cursor.ended = winner !== undefined;
  if (cursor.ended) duel.wins[winner]++;
  return true;
}

export function acceptTh03MatchStats(room, run, clientId, message) {
  if (!room.id.startsWith('th03mp-') || !run || run.ended ||
      run.lobbyClientIds?.[0] !== clientId || run.lobbyClientIds.length !== 2 ||
      message.serial !== room.lobby.startSerial) return false;
  const {start, frames, winner} = message;
  if (!Number.isInteger(start) || start < 0 || start > 0xffffffff ||
      !Number.isInteger(frames) || frames < 0 || frames > 60*60*60 ||
      start + frames > 0xffffffff || (winner !== undefined && winner !== 0 && winner !== 1)) return false;
  let cursor = run.competitionStatsCursor;
  if (cursor && (start < cursor.start ||
      (start > cursor.start && start < cursor.start + cursor.frames))) return false;
  const newMatch = !cursor || start > cursor.start;
  if (newMatch) cursor = run.competitionStatsCursor = {start,frames:0,ended:false};
  if (cursor.ended || frames < cursor.frames || (winner !== undefined && frames === 0)) return false;
  const delta = frames - cursor.frames;
  if (!delta && winner === undefined && !newMatch) return false;
  room.th09Stats ||= new Map();
  for (const [index,id] of run.lobbyClientIds.entries()) {
    let value = room.th09Stats.get(id);
    if (!value) {value={wins:0,losses:0};room.th09Stats.set(id,value);}
    value.frames = (value.frames || 0) + delta;
    if (winner !== undefined) value[index === winner ? 'wins' : 'losses']++;
  }
  cursor.frames = frames; cursor.ended = winner !== undefined;
  room.th09CurrentMatch = {serial:message.serial,start,frames,clientIds:[...run.lobbyClientIds]};
  // Bound departed-member records while retaining the current two players.
  for (const id of room.th09Stats.keys()) {
    if (room.th09Stats.size <= 64) break;
    if (!run.lobbyClientIds.includes(id)) room.th09Stats.delete(id);
  }
  return true;
}
