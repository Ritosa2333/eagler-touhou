// Guest routine assembled from common/families/pc98/challenge-hud.asm.
const routine='000000000000000000000000e8f6d7666006b800a08ec031ed69fd400181c7ea04b90b00b8200551e87ad759e2f983ef16e80f00452e0fb606a29539c572da076661c3665066536651665289ebc1e3022e668b8720b96685c0790d66f7d86650b82de1e83fd7665831c966bb0a0000006631d266f7f380c23052416685c075f058b4e151e81ed759e2f6665a6659665b6658c3';

export function prepareHud({source,hs,fromHex,check,insertImage},patch){
    let result,cs,offset,call,gap;
    cs=patch.code_segment;offset=0xb920;call=0x8fe3;const base=hs+cs*16,insert=patch.insert_image_offset+patch.insert_size,guard=fromHex(patch.near_code_guard.original),code=fromHex(routine);
    if(insert!==cs*16+offset||!check(source,base+call,fromHex('e83f01'))||!check(source,hs+insert,guard))throw Error('TH04 挑战模式 HUD 原程序不匹配');
    gap=160;result=insertImage(source,insert,gap,code);
    if(!check(result,base+0x8ce0,fromHex('e81200')))throw Error('TH04 挑战模式奖励补丁不匹配');
    result.fill(0x90,base+0x8ce0,base+0x8ce3);
    return {result,cs,offset,call,gap};
}

export function stockSlots(mailbox,patch,resident){
    if(!Number.isSafeInteger(mailbox)||mailbox<0)throw Error('Invalid challenge mailbox');
    const spec=patch.resource_schema;
    if(!spec||!Number.isInteger(spec.offset)||!Number.isInteger(spec.stride)||spec.stride<7||!Number.isSafeInteger(resident)||resident<0)throw Error('TH04 资源表无效');
    const addresses=Array.from({length:3},(_,i)=>({lives:mailbox+spec.offset+i*spec.stride+4,bombs:mailbox+spec.offset+i*spec.stride+5}));
    addresses[0].mirror={lives:resident+11,bombs:resident+13};
    return addresses;
}

export const bossResistance={
  scale:0xad7c, expected:[0xb9,0x0a,0x00,0xf7,0xe1,0x2e,0x03,0x04,0x83,0xd2,0x00,0xb9,0x0f,0x00,0x2e,0x80,0x3e,0xa2,0x95,0x03,0x75,0x03,0xb9,0x16,0x00,0xf7,0xf1], numerator:1,divisor:11,
  segment: patch => patch.code_segment,
  denominator: [0xb9,5,0,...Array(11).fill(0x90)],
  slots(mailbox,patch){
    const code=mailbox-patch.mailbox_cs_offset, table=patch.resource_schema;
    return {code, offline:code+patch.offline_mask_cs_offset, out:[0,1,2].map(i=>mailbox+table.offset+i*table.stride+6)};
  }
};
