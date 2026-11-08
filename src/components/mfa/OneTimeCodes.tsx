"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckboxChoice } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";

/**
 * Recovery codes shown ONCE. They are never written anywhere by the page; the adult keeps
 * them (paper, password manager). « Terminer » requires the acknowledgement and then hands
 * back to the caller, which drops the codes from memory.
 */
export function OneTimeCodes({
  id,
  codes,
  staff,
  title,
  intro,
  doneLabel,
  onDone,
}: {
  id: string;
  codes: string[];
  /** The adult holds a global role: these (A2) codes let them replace the application themselves. */
  staff: boolean;
  title: string;
  intro: string;
  doneLabel: string;
  onDone: () => void;
}) {
  const [kept, setKept] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <section className="stack" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {title}
      </h2>
      <p>{intro}</p>
      <Notice tone="ochre" icon="key" role="note">
        <p>
          Ces {codes.length} codes ne seront plus jamais affichés. Chaque code ne sert qu’une fois, si vous perdez votre téléphone : il ne vous connecte
          pas, il vous permet d’enregistrer une nouvelle application, puis de vous reconnecter avec elle.
          {staff ? " Pour un compte de l’équipe Teka aussi, l’un de ces codes suffit, avec votre mot de passe, pour enregistrer vous-même une nouvelle application." : ""}
        </p>
        <p>Si vous perdez à la fois l’application et tous ces codes, l’accès ne pourra pas être rétabli depuis ce site.</p>
        <p>Conservez-les hors de ce téléphone, par exemple sur papier ou dans un gestionnaire de mots de passe.</p>
      </Notice>
      <ul className="code-list" aria-label="Codes de récupération">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <CheckboxChoice
        id={`${id}-kept`}
        checked={kept}
        onChange={(v) => {
          setKept(v);
          if (v) setError(undefined);
        }}
        error={error}
      >
        J’ai conservé ces codes en lieu sûr
      </CheckboxChoice>
      <div className="row">
        <Button
          onClick={() => {
            if (!kept) {
              setError("Cochez la case une fois les codes conservés : ils ne seront plus affichés.");
              document.getElementById(`${id}-kept`)?.focus();
              return;
            }
            onDone();
          }}
        >
          {doneLabel}
        </Button>
      </div>
    </section>
  );
}
