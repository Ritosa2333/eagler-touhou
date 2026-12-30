import {createUserFiles} from '../../../common/families/pc98/user-files.mjs';
import {decodeTape} from './replay/tape.js';
import {AUDITED_CORE} from './replay/native-state.js';

export const {openUserFiles, userPath, manageFiles} = createUserFiles({
  root:'/savesth01', saves:['scores.dat'], replayExtension:'.th01r',
  rejectExistingReplay:true,
  async validateReplay(bytes) {
    const {header, rows} = await decodeTape(new Blob([bytes]));
    if (!rows.length || header.opening?.version !== header.adapter || header.opening.core !== AUDITED_CORE)
      throw Error('原生单人开局身份无效');
  },
});
