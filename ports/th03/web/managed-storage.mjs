import {createUserFiles} from '../../../common/families/pc98/user-files.mjs';

export const {openUserFiles, userPath, manageFiles, canWriteInViewer} = createUserFiles({
  root:'/savesth03', saves:['YUME.NEM','YUME.CFG','PODD.CFG'], replayExtension:'.th03r',
  async validateReplay(bytes, multiplayer) {
    const {decodeReplay} = await import('./native-replay.mjs');
    await decodeReplay(bytes, multiplayer ? 'room' : 'solo');
  },
});

export async function writeRoomReplay(path, bytes) {
  if (!bytes.length || bytes.length > 32 * 1024 * 1024) throw Error('录像大小无效');
  if (!userPath(path).startsWith('replay/')) throw Error('录像路径无效');
  const store = await openUserFiles({multiplayer:true, populate:false});
  try { await store.write(path, bytes, {exclusive:true}); }
  finally { await store.close(); }
}
