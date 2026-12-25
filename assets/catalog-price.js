function catalogPrice(s){
  let n=String(s).replace(/\s/g,"").replace(/^(?:₺|TL)|(?:₺|TL)$/gi,"");
  if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(n)) n=n.replaceAll(".","");
  return /^\d+(?:[.,]\d{1,2})?$/.test(n)?Number(n.replace(",",".")):null;
}
if(typeof module!=="undefined")module.exports=catalogPrice;
