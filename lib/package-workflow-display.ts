// Presentation only. Do not use these hints to authorise receipts or post hours.
export function renewalCreditDisplay(entries: {deltaMinutes:number; correctionSources: {unit:string;deltaUnits:number}[]}[], minutes:number) {
  const purchase = entries.reduce((sum,e)=>sum+e.deltaMinutes,0);
  const corrections = entries.flatMap(e=>e.correctionSources).filter(c=>c.unit==="MINUTES");
  if (!corrections.length) return "unchanged";
  const net = purchase + corrections.reduce((sum,c)=>sum+c.deltaUnits,0);
  return net===0 && purchase===minutes && entries.length===1 ? "reversed" : "adjusted";
}

export function receiptDestination(input: {
  requested:string; invoiceUnavailable:boolean; invalidProof:boolean; usable:number; pending:boolean;
  outstanding:boolean; missing:boolean;
}): "upload"|"records"|"review"|"create" {
  const {requested,invoiceUnavailable,invalidProof,usable,pending,outstanding,missing}=input;
  if (requested==="review" || requested==="upload" || requested==="records") return requested;
  if (invoiceUnavailable || invalidProof) return "records";
  if (requested==="auto" && (pending || !outstanding)) return "review";
  if (!usable) return missing ? "records" : "upload";
  return requested==="create" ? "create" : "records";
}

export function receiptProgress({approvedAmount,pendingAmount,rejectedAmount}:{approvedAmount:number;pendingAmount:number;rejectedAmount:number},total:number){
  if (pendingAmount>0) return "pending";
  if (total>0 && approvedAmount===total) return "complete";
  if (rejectedAmount>0 || approvedAmount>total || total<=0) return "review";
  return approvedAmount>0 ? "partial" : "unconfirmed";
}
