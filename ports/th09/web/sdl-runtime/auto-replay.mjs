import {parseTh09ReplayMatch, th09ReplayMetadataPath, TH09_REPLAY_MATCH_SCHEMA} from './motion-replay.mjs';

export function createAutoReplay({core, saveRoot, temporarySave = false, options, enabled, sync, notice, publish, now = Date.now}) {
  let match = null, lastEnd = -1;
  const readMatch = path => {
    if (!/\.rpyx?$/.test(path)) return null;
    try {return parseTh09ReplayMatch(JSON.parse(new TextDecoder().decode(core.FS.readFile(th09ReplayMetadataPath(path)))));}
    catch {return null;}
  };
  const writeMatch = (path, value) => {
    if (!/\.rpyx?$/.test(path)) return;
    const parsed = parseTh09ReplayMatch(value);
    if (parsed) core.FS.writeFile(th09ReplayMetadataPath(path), new TextEncoder().encode(JSON.stringify(parsed)));
  };
  return {
    readMatch, writeMatch,
    removeMatch(path) {if (!/\.rpyx?$/.test(path)) return;try {core.FS.unlink(th09ReplayMetadataPath(path));} catch {}},
    begin(frame) {
      const {netplayReplayNames: names, netplayPlayer} = options();
      match = {frame, startedAt: now(), opponent: netplayPlayer === 1 ? 0 : 1, roundStarts: [0],
        names: [0, 1].map(side => String(names?.[side] || `P${side + 1}`).slice(0, 64))};
      lastEnd = -1;
    },
    // Native supplies the next input offset in the Replay stream, not a network
    // tick. Publish only confirmed boundaries, on both players, after rollback.
    roundStart(frame) {
      if (match && Number.isSafeInteger(frame) && frame > match.roundStarts.at(-1) && match.roundStarts.length < 10)
        match.roundStarts.push(frame);
    },
    end(frame, winner, replay) {
      const keepLocal = options().netplayReplayAutoSave !== false;
      if (!enabled() || options().netplaySpectator || (!keepLocal && !publish) ||
          !match || frame <= match.frame || lastEnd >= 0 || ![0, 1].includes(winner)) return;
      lastEnd = frame;
      try {
        if (replay) {
          publish?.(match.frame, replay);
          if (!keepLocal) return;
        }
        const folder = match.names[match.opponent].replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').slice(0, 128).replace(/[. ]+$/g, '') || `P${match.opponent + 1}`;
        const directory = `${saveRoot}/replay/${folder}`;
        const encoded = new TextEncoder().encode(folder);
        if (encoded.length >= 512) throw Error('录像目录名过长');
        const pointer = core._th09_auto_replay_folder_buffer();
        core.HEAPU8.set(encoded, pointer); core.HEAPU8[pointer + encoded.length] = 0;
        const transientDirectory = !keepLocal && !core.FS.analyzePath(directory).exists;
        core.FS.mkdirTree(directory);
        const occupied = new Set(core.FS.readdir(directory).map(name => name.toLowerCase()));
        let slot = 0;
        for (; slot <= 0xffff; slot++) {
          const base = `th9_ud${slot.toString(16).padStart(4, '0')}`;
          if (![base + '.rpy', base + '.rpyx', base + '.json'].some(name => occupied.has(name))) break;
        }
        if (slot > 0xffff) throw Error('自动保存 Replay 失败：录像存储已满，请下载并整理旧录像');
        const path = `${directory}/th9_ud${slot.toString(16).padStart(4, '0')}.rpy`;
        if (replay) core.FS.writeFile(path, replay);
        else if (!core._th09_auto_save_replay(slot)) throw Error('自动保存 Replay 失败，请在游戏内手动保存');
        if (!keepLocal) {
          try {publish(match.frame, core.FS.readFile(path));}
          finally {
            core.FS.unlink(path);
            if (transientDirectory) core.FS.rmdir(directory);
          }
          return;
        }
        writeMatch(path, {schema: TH09_REPLAY_MATCH_SCHEMA, names: match.names,
          startedAt: match.startedAt, frames: frame - match.frame, winner,
          roundStarts: match.roundStarts.filter(offset => offset < frame - match.frame)});
        if (!replay) publish?.(match.frame, core.FS.readFile(path));
        const label = match.names.join(' vs ');
        // Capture synchronously before another match can replace the recording.
        // A flush failure must not terminate the player's connection.
        const saved = temporarySave ? 'Replay 仅在当前页可用，关闭后将丢失：' : 'Replay 已自动保存：';
        void sync().then(() => notice(saved + label),
          () => notice('Replay 尚未写入浏览器存储，请下载备份后再退出'));
      } catch (error) {notice(error.message || String(error));}
    },
  };
}
