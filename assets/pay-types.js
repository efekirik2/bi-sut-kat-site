"use strict";
const payTypes={
  salary:"Aylık maaş",daily:"Yevmiye",overtime:"Fazla mesai",bonus:"Prim",
  advance:"Avans",payment:"Ücret ödemesi",insurance:"Sigorta gideri",meal:"Yemek",travel:"Yol"
};
const wages=["salary","daily","overtime","bonus"];
const transfers=["payment","advance"];
function payrollTotals(entries){
  const cents={earned:0,paid:0,extra:0};
  for(const e of entries){
    const key=wages.includes(e.kind)?"earned":transfers.includes(e.kind)?"paid":"extra";
    cents[key]+=Math.round(Number(e.amount)*100);
  }
  return {earned:cents.earned/100,paid:cents.paid/100,extra:cents.extra/100,balance:(cents.earned-cents.paid)/100,cost:(cents.earned+cents.extra)/100};
}
if(typeof module!=="undefined")module.exports={payTypes,wages,transfers,payrollTotals};
