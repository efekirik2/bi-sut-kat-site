const test=require("node:test"),assert=require("node:assert/strict");
const {payrollTotals}=require("../assets/pay-types");
test("Avans ve ödeme maliyeti iki kez artırmaz",()=>{
  const entries=[["salary",30000],["bonus",500],["overtime",187.88],["advance",5000],["payment",20000],["meal",750]].map(([kind,amount])=>({kind,amount}));
  assert.deepEqual(payrollTotals(entries),{earned:30687.88,paid:25000,extra:750,cost:31437.88,balance:5687.88});
});
test("Giderler ödeme tarihine göre süzülür",async t=>{
  const db=require("../netlify/functions/lib/supabase");
  t.mock.method(db,"sb",async path=>{
    assert.ok(path.includes("restaurant_id=eq.demo&entry_date=gte.2027-01-01&entry_date=lt.2027-02-01"));
    assert.ok(path.includes("kind=not.in.(salary,daily,overtime,bonus)"));
    return [{employees:{name:"Test"},kind:"advance",amount:500,entry_date:"2027-01-05",method:"Nakit"}];
  });
  const rows=await require("../netlify/functions/lib/personnel").staffExpenses("demo","2027-01-01","2027-02-01");
  assert.equal(rows[0].amount,500);assert.equal(rows[0].spent_on,"2027-01-05");
});
