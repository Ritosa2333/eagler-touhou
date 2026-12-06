export async function enableTouch(page,{alwaysHitbox=true,mode='touch-unlimited',music,language='lang_en'}={}){
  await page.evaluateOnNewDocument(({alwaysHitbox,mode,music,language})=>{
    if(window!==window.top){
      const present=OffscreenCanvasRenderingContext2D.prototype.putImageData;
      OffscreenCanvasRenderingContext2D.prototype.putImageData=function(data,...args){
        if(data.width===640&&data.height===400)window.nativeTouchPixels=data.data;
        return present.call(this,data,...args);
      };
      return;
    }
    localStorage.setItem('eagler-touhou-game-options-v1-th02',JSON.stringify({
      options:{touchEnabled:true,alwaysHitbox},...(music?{music,musicPreferenceExplicit:true}:{}),
    }));
    localStorage.setItem('eagler-touhou-language-v1-th02',language);
    localStorage.setItem('eagler-touhou-touch-options-v1',JSON.stringify({
      touchMovementMode:mode,touchSensitivity:150,touchFocusMode:'hold-button',
    }));
  },{alwaysHitbox,mode,music,language});
}

export async function startGameTouch(page){
  const surface=await page.waitForSelector('#touchDirectSurface',{visible:true});
  const {x,y,width,height}=await surface.boundingBox();
  const cx=Math.round(x+width/2),cy=Math.round(y+height/2);
  return {finger:await page.touchscreen.touchStart(cx,cy),cx,cy};
}

export async function touchGame(page,dx=0,dy=0,hold=0){
  const {finger,cx,cy}=await startGameTouch(page);
  if(dx||dy){
    for(let i=1;i<=8;++i)await finger.move(cx+dx*i/8,cy+dy*i/8);
  }
  if(hold)await new Promise(resolve=>setTimeout(resolve,hold));
  await finger.end();
}

export async function touchCanvas(page,frame,x,y,dx=0,dy=0){
  const canvas=await frame.$('#canvas');
  const box=await canvas.boundingBox();
  const point=(x,y)=>[Math.round(box.x+x*box.width/640),Math.round(box.y+y*box.height/400)];
  if(!dx&&!dy)return page.touchscreen.tap(...point(x,y));
  const finger=await page.touchscreen.touchStart(...point(x,y));
  for(let i=1;i<=6;++i){
    await finger.move(...point(x+dx*i/6,y+dy*i/6));
    await new Promise(resolve=>setTimeout(resolve,45));
  }
  await finger.end();
}

export async function touchButton(page,selector){
  const element=await page.waitForSelector(selector,{visible:true});
  const {x,y,width,height}=await element.boundingBox();
  await page.touchscreen.tap(Math.round(x+width/2),Math.round(y+height/2));
}

export async function startTouchFire(page){
  if(await page.$eval('#touchFire',e=>e.getAttribute('aria-pressed'))==='true')await touchButton(page,'#touchFire');
  await touchButton(page,'#touchFire');
  await page.waitForFunction(()=>document.querySelector('#touchFire')?.getAttribute('aria-pressed')==='true',{timeout:5000});
}

export function hitboxPoints(){
  const canvas=document.querySelector('#game canvas');
  const copy=document.createElement('canvas');copy.width=640;copy.height=400;
  const ctx=copy.getContext('2d');ctx.imageSmoothingEnabled=false;
  ctx.drawImage(canvas,0,0,640,400);
  const visible=ctx.getImageData(0,0,640,400).data;
  const data=window.nativeTouchPixels;
  const rgb=i=>(data[i]<<16)|(data[i+1]<<8)|data[i+2];
  const points=[];
  for(let y=33;y<376;++y)for(let x=37;x<415;++x){
    const i=(y*640+x)*4;
    if(rgb(i)===0xffffff&&rgb(i-4)===0xffd9dc&&rgb(i-8)===0xff697d&&
        rgb(i+4)===0xffd9dc&&rgb(i+8)===0xff697d&&
        visible[i]>=245&&visible[i+1]>=185&&visible[i+2]>=185)points.push({x,y});
  }
  return points;
}
