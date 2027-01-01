"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Refresh only this small page while its existing background integration is active. */
export function MailRefresh({active}:{active:boolean}) {
  const router=useRouter();
  useEffect(()=>{
    if(!active)return;
    const refresh=()=>{if(!document.hidden)router.refresh();};
    const timer=window.setInterval(refresh,60_000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[active,router]);
  return null;
}
