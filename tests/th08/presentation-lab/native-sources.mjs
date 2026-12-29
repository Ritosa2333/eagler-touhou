import {relative,resolve} from 'node:path';

// Only diagnostic builds import this module. Include the lab files in both the
// incremental build key and the package input list for either TH08 source tree.
export function addPresentationAudit(root,sources,flags){
  const lab=import.meta.dirname;
  flags.push('-DTH_PRESENTATION_AUDIT=1','-I'+lab,'-I'+resolve(root,'cpp/game'));
  for(const file of ['PresentationAudit.cpp','PresentationSamples.cpp']){
    sources.push(relative(root,resolve(lab,file)).replaceAll('\\','/'));
  }
  return ['PresentationProbe.hpp','PresentationHost.inc'].map(file=>resolve(lab,file));
}
