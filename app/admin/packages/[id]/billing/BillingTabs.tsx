"use client";
import { useEffect, useState, type ReactNode } from "react";
import styles from "./workspace.module.css";

const anchors = ["progress","contract-flow","invoices","hours"];
export default function BillingTabs({labels,children}:{labels:string[];children:ReactNode[]}) {
  const [active,setActive]=useState(0);
  useEffect(()=>{
    function navigate(){
      const id=location.hash.slice(1);
      const index=anchors.indexOf(id);
      setActive(index>=0?index:["create-invoice","receipts","receipt-finance-processing","deleted-invoice-history"].includes(id)?2:0);
      if (!id) return;
      requestAnimationFrame(()=>{
        const target=document.getElementById(id);
        if (target instanceof HTMLDetailsElement) target.open=true;
        target?.scrollIntoView({block:"nearest"});
      });
    }
    navigate();
    window.addEventListener("hashchange",navigate);
    return ()=>window.removeEventListener("hashchange",navigate);
  },[]);
  return <>
    <nav className={styles.tabs}>{labels.map((label,i)=><a key={i} href={"#"+anchors[i]}
      aria-current={active===i?"page":undefined} onClick={()=>setActive(i)}>{label}</a>)}</nav>
    {children.map((child,i)=><section className={styles.panel} key={i} hidden={active!==i} aria-label={labels[i]}>{child}</section>)}
  </>;
}
