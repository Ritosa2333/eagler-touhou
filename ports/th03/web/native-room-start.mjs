// Attach the inbox before negotiating a route. The peer's own input window
// bounds how far ahead it can get while this engine loads.
export function prepareRoomChannel(channel){
  const pending=[];
  let reject,failure,open=false,bytes=0;
  const opened=new Promise((resolve,fail)=>{
    reject=fail;
    channel.onopen=()=>{open=true;resolve();};
  });
  const encoder=new TextEncoder();
  const enqueue=batch=>{
    for(const text of batch){
      bytes+=encoder.encode(text).length;
      if(pending.length===512||bytes>262144)throw Error('开局接收队列已满');
      pending.push(text);
    }
  };
  channel.onmessage=({data})=>enqueue([data]);
  channel.oninputbatch=enqueue;
  channel.onclose=()=>fail(Error('连接已关闭'));
  function fail(error){failure=error;pending.length=0;reject(error);}
  return {opened,fail,attach(bind){
    if(failure)throw failure;
    if(!open)throw Error('连接未就绪');
    const target=bind();
    if(pending.length){
      if(channel.oninputbatch===enqueue)for(const data of pending)channel.onmessage({data});
      else channel.oninputbatch(pending);
      pending.length=0;
    }
    return target;
  }};
}
