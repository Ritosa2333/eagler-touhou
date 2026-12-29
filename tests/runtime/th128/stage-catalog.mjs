export function stageCatalog() {
  const routes = ['a1_1','a1_2','a1_3','a2_2','a2_3','b1_1','b1_2','b1_3','b2_2','b2_3','c1_1','c1_2','c1_3','c2_2','c2_3','ex'];
  return {stages:routes.map((route,index)=>({id:index+1,ecl:'st_'+route+'.ecl'}))};
}
