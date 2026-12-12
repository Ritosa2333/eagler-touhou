// Guest routine assembled from common/families/pc98/challenge-hud.asm.
const routine='000000000000000000000000e8dddc666006b800a08ec031ed69fde00181c7b606b90b00b8200551e857dc59e2f983ef16e80c00452e3b2e288572dd076661c3665066536651665289ebc1e3022e668b87808f6685c0790d66f7d86650b82de1e81fdc665831c966bb0a0000006631d266f7f380c23052416685c075f058b4e151e8fedb59e2f6665a6659665b6658c3';

export function prepareHud({source,hs,fromHex,check,insertImage},patch,insertAfter){
    let result,cs,offset,call,gap;
    // Place the HUD after the pause and rescue extensions; Bomb and bonus use the old near-code space.
    cs=patch.codeSegment;offset=0x8f80;call=0x6b33;const base=hs+cs*16,code=fromHex(routine);
    if(insertAfter!==cs*16+offset||!check(source,base+call,fromHex('e83601')))throw Error('TH02 挑战模式 HUD 原程序不匹配');
    if(!check(source,base+0x6b00,fromHex('83c7066a46e83d0083c70231c02e80be2a85007503a02d0be85e06')))throw Error('TH02 挑战模式 HUD Bomb 绘制不匹配');
    gap=code.length;result=insertImage(source,insertAfter,gap,code);result.fill(0x90,base+0x6b00,base+0x6b1b);
    // In challenge mode pickups belong to the collector, not the whole team.
    // Raise native per-step caps so several simultaneous pickups still count.
    for(const [at,expected,replacement] of [
      [0x7f0b,'2e803e147d02','e98400909090'],
      [0x2595,'3d0500','3d6400'],[0x289e,'3d0500','3d6400'],
      [0x2940,'3d0500','3d6400'],[0x2cb8,'3d0500','3d6400'],
      [0x2d31,'3d0500','3d6400'],
    ]){if(!check(result,base+at,fromHex(expected)))throw Error('TH02 挑战模式奖励补丁不匹配');result.set(fromHex(replacement),base+at);}
    return {result,cs,offset,call,gap};
}

export function stockSlots(mailbox,patch){
    if(!Number.isSafeInteger(mailbox)||mailbox<0)throw Error('Invalid challenge mailbox');
    const cb=mailbox-patch.entries.mailbox,data=cb+(patch.dataSegment-patch.codeSegment)*16;
    const life=patch.bankMap?.['2860'],bomb=patch.bankMap?.['2861'];
    if(!Number.isInteger(life)||!Number.isInteger(bomb))throw Error('TH02 资源交换表无效');
    const addresses=[{lives:data+0xb2c,bombs:data+0xb2d},
      {lives:cb+patch.entries.guest_bank+life,bombs:cb+patch.entries.guest_bank+bomb},
      {lives:cb+patch.entries.third_bank+life,bombs:cb+patch.entries.third_bank+bomb}];
    return addresses;
}

export const bossResistance={
  scale:0x81ff, expected:[0x52,0x51,0x53,0xd1,0xe3,0xb9,0x0a,0x00,0xf7,0xe1,0x2e,0x03,0x87,0x04,0x7d,0x83,0xd2,0x00,0x2e,0xf7,0x36,0x14,0x7c], numerator:6,divisor:18,
  segment: patch => patch.codeSegment,
  denominator: [0xb9,5,0,0xf7,0xf1],
  slots(mailbox,{entries}){
    const code=mailbox-entries.mailbox;
    return {code, offline:code+entries.offline_mask, out:[entries.p1_out,entries.p2_out,entries.p3_out].map(offset=>code+offset)};
  }
};
