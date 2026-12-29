import assert from 'node:assert/strict';
import test from 'node:test';
import {bootPlay} from './play.mjs';
async function setup(controller,{world=false}={}){
  const pages=[],returns=[];
  const api=await bootPlay({worldMode:world,expose:['cancelLaunch','backFromLaunch'],replace:{
    showMenuPage:page=>pages.push(page),enterFaultMenu:message=>{throw Error(message);},
    returnToTitle(){returns.push(true);api.state.active=true;api.state.paused=false;}}});
  Object.assign(api.state,{mainController:controller,active:false,paused:true,action:0,autoFlow:true});
  Object.assign(api.menu,{launching:true,launchId:3,launchPreviousAutoFlow:false,launchReturn:'route'});
  return{...api,pages,returns};
}
for(const name of ['cancelLaunch','backFromLaunch']){
  for(const controller of [null,{prepared:true,disposed:true}]){
    test(name+' rebuilds title after the native route owner was disposed '+String(controller===null?'missing':'disposed'),async()=>{
      const env=await setup(controller);if(name==='backFromLaunch')env.menu.launching=false;
      env[name]();
      assert.equal(env.returns.length,1,'a missing title controller must not be recreated on route page2');
      assert.equal(env.pages.length,0);
    });
  }
  test(name+' preserves a live prepared route during canceled preloading',async()=>{
    const env=await setup({prepared:true,disposed:false});if(name==='backFromLaunch')env.menu.launching=false;
    env[name]();assert.equal(env.returns.length,0);assert.deepEqual(env.pages,['route']);
  });
  test(name+' retains the existing world pause path',async()=>{
    const env=await setup(null,{world:true});if(name==='backFromLaunch')env.menu.launching=false;
    env[name]();assert.equal(env.returns.length,0);assert.deepEqual(env.pages,['pause']);assert.equal(env.state.paused,true);
  });
}
