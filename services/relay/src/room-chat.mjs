const HISTORY_LIMIT = 50;
const CONTEXT_LINES = 2;
let sequence = 0;

export function normalizeChatText(value) {
  if (typeof value !== 'string') return;
  const text = value.normalize('NFC').trim();
  if (text && text.length <= 500 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text)) return text;
}

export function createRoomChat() {
  let entries = [];
  let throughId = 0;
  return {
    append({userId, name, profile}, {clientId, serial, seat, text, createdAt}) {
      const message = {
        type: 'free-chat', messageId: ++sequence, authorId: userId, clientId, serial, seat,
        spectator: seat === -1, name, text, createdAt,
        profile: profile && {username: profile.username, avatar: profile.avatar},
      };
      entries.push(message);
      throughId = message.messageId;
      if (entries.length > HISTORY_LIMIT) entries.shift();
      return message;
    },
    history({id:room, instanceId}) {
      return {type: 'chat-history', room, instanceId, throughId, entries: entries.map(entry => ({...entry, room}))};
    },
    evidence(messageId, reporter) {
      const index = entries.findIndex(entry => entry.messageId === messageId);
      const target = entries[index];
      if (!target || (reporter.userId ? target.authorId === reporter.userId : target.clientId === reporter.clientId)) return;
      const speakers = new Map([[target.authorId, 0]]);
      function context({authorId, text}) {
        if (!speakers.has(authorId)) speakers.set(authorId, speakers.size);
        return {speaker: speakers.get(authorId), text};
      }
      return {
        authorId: target.authorId, createdAt: target.createdAt, text: target.text,
        before: entries.slice(Math.max(0, index - CONTEXT_LINES), index).map(context),
        after: entries.slice(index + 1, index + 1 + CONTEXT_LINES).map(context),
      };
    },
    retract({authorId, createdAt, bannedUntil}) {
      const newer = entries.find(entry => entry.authorId === authorId && entry.createdAt > createdAt);
      const cutoff = newer ? newer.messageId - 1 : throughId;
      entries = entries.filter(entry => entry.authorId !== authorId || entry.messageId > cutoff);
      return {type:'chat-retract', authorId, throughId: cutoff, bannedUntil};
    },
  };
}
