import {sdlProgramFiles} from '../../../common/contracts/product-catalog.mjs';
import {resolve} from 'node:path';
import {TH10_PRESENTATION_LAB_EXPORTS} from './native-abi.mjs';
import {webTarget} from '../../runtime/web-target.mjs';
export const root=resolve(webTarget('th10').web,'..');
export default {
  game:'th10',runtimeEntry:'th10.html',wasm:sdlProgramFiles('th10').wasm,
  buildRoot:resolve(root,'web/artifacts/presentation-lab'),
  runtimeRoot:resolve(root,'artifacts/presentation-lab/runtime'),
  artifactRoot:resolve(root,'artifacts/presentation-lab'),
  requiredExports:TH10_PRESENTATION_LAB_EXPORTS,
};
