import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
export const commonRoot=resolve(process.env.EAGLER_COMMON_ROOT||resolve(root,'../../common'));
if(!existsSync(resolve(commonRoot,'include/eagler/netplay/SessionChannel.hpp')))throw Error('Shared netplay source is missing; set EAGLER_COMMON_ROOT for an explicit diagnostic override.');
export const commonInclude=resolve(commonRoot,'include');
