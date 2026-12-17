import path from 'node:path';
import {practiceSources} from '../../../tools/build/thprac.mjs';
export function practiceBuild(root,common=process.env.EAGLER_COMMON_ROOT??path.resolve(root,'../../common')){
  const plan=practiceSources({workspace:root,common,game:'th12'});
  const inputs=[...plan.sources,...plan.headers,...['PracticePointer.hpp','PracticeMobilePanels.hpp']
    .map(name=>path.join(common,'include/eagler/thprac',name))];
  return {...plan,inputs,flags:[...plan.flags,'-DTH12_ENABLE_THPRAC=1','-I'+path.join(common,'include'),
    '--use-port=sdl3','-fno-access-control','-fsigned-char','-fexceptions']};
}
