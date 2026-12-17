import {DEFAULT_PARAMS,validateParams} from './bridge.mjs';
export function localeIndex(locale='zh-CN'){return locale==='en-US'?1:locale==='ja-JP'?2:0;}
export class PracticeMenu {
  constructor({params={},difficulty=1,locale='zh-CN'}={}){
    this.params=validateParams({...DEFAULT_PARAMS,...params});this.difficulty=difficulty>=0&&difficulty<=3?difficulty:1;this.locale=locale;
  }
}
