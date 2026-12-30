import {createUserFiles} from '../../../common/families/pc98/user-files.mjs';
import {validateReplay} from './th02-replay.mjs';

export const {openUserFiles, userPath, manageFiles} = createUserFiles({
  root:'/soew/save', replayRoot:'/soew/rep',
  saves:['soew-native-scores.dat','soew-settings.json','soew-practice.json'],
  replayExtension:'.rep', validateReplay, rejectExistingReplay:true,
});
