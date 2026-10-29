"use client";

import { useCallback, useEffect, useState } from "react";
import { confirmIdentity, stepUpFieldErrors, type StepUpOutcome } from "@/components/account/StepUp";
import type { FormError } from "@/components/ui/ErrorSummary";

/**
 * Phase 3D.3 fresh identity confirmation (password + a NEW code of the authenticator) right
 * before a sensitive editorial action (decision, visibility, withdrawal, restore). The proof is
 * created by the accepted 3B route (POST /api/v1/account/step-up: bound to this session, single
 * use, 10 minutes) and CONSUMED inside SQL by the action itself.
 * - The password and code live in React state only, are cleared as soon as the confirmation
 *   answers (whatever the outcome), on pagehide and on unmount; never stored, logged or put in a
 *   URL. Staff always confirm with password + code (the server would refuse less).
 * - It is never repeated for an exact retry of a frozen action (the stored answer of a committed
 *   request needs no proof; an uncommitted one still has its unconsumed proof).
 */
export function useStepUp(idPrefix: string) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const clear = useCallback(() => {
    setPassword("");
    setCode("");
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      clear();
    };
  }, [clear]);
  const errors = useCallback((): FormError[] => stepUpFieldErrors(idPrefix, "password_totp", password, code), [idPrefix, password, code]);
  const confirm = useCallback(async (): Promise<StepUpOutcome> => {
    const pw = password;
    const c = code;
    clear();
    return confirmIdentity("password_totp", pw, c);
  }, [password, code, clear]);
  return { password, setPassword, code, setCode, clear, errors, confirm };
}
