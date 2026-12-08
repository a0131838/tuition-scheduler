import { test } from "node:test";
import assert from "node:assert/strict";
import { receiptDestination, receiptProgress, renewalCreditDisplay } from "../lib/package-workflow-display";

test("a linked reversal is not a pending top-up",()=>{
 const entry={deltaMinutes:300,correctionSources:[{unit:"MINUTES",deltaUnits:-300}]};
 assert.equal(renewalCreditDisplay([entry],300),"reversed");
 assert.equal(renewalCreditDisplay([entry],600),"adjusted");
 assert.equal(renewalCreditDisplay([entry,entry],600),"adjusted");
 assert.equal(renewalCreditDisplay([{...entry,correctionSources:[]}],300),"unchanged");
 assert.equal(renewalCreditDisplay([],300),"unchanged");
});
test("proof-aware receipt navigation, stale links and manual review",()=>{
 const base={requested:"auto",invoiceUnavailable:false,invalidProof:false,usable:0,pending:false,outstanding:true,missing:false};
 for(const requested of ["auto","create"])assert.equal(receiptDestination({...base,requested}),"upload");
 for(const key of ["invoiceUnavailable","invalidProof","missing"])assert.equal(receiptDestination({...base,[key]:true}),"records");
 assert.equal(receiptDestination({...base,usable:1}),"records");
 assert.equal(receiptDestination({...base,requested:"create",usable:1}),"create");
 for(const extra of [{requested:"review"},{pending:true},{outstanding:false}])assert.equal(receiptDestination({...base,...extra}),"review");
});
test("receipt submission, rejection and approval have distinct meanings",()=>{
 const p=(approvedAmount:number,pendingAmount=0,rejectedAmount=0)=>receiptProgress({approvedAmount,pendingAmount,rejectedAmount},940);
 assert.equal(p(0),"unconfirmed");
 assert.equal(p(0,940),"pending");
 assert.equal(p(0,0,940),"review");
 assert.equal(p(400),"partial");
 assert.equal(p(940),"complete");
 assert.equal(p(940,0,940),"complete");
 assert.equal(p(941),"review");
});
