import {createUserFiles} from '../../../common/families/pc98/user-files.mjs';

export const {openUserFiles, userPath, manageFiles, canWriteInViewer} = createUserFiles({
  root:'/savesth04', saves:['GENSOU.SCR','MIKO.CFG'], replayExtension:'.th04r',
  rejectExistingReplay:true,
  async validateReplay(bytes) {
    const {decodeExternalReplay} = await import('./replay/external-codec.js');
    await decodeExternalReplay(new Blob([bytes]), '04');
  },
});
