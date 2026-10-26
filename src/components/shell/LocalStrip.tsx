/** Honest environment notice: this build only runs locally with fictional data. */
export function LocalStrip() {
  return (
    <p className="proto-strip">
      <span>
        <span className="dot" aria-hidden="true" />
        Version locale de test · utilisez uniquement des adresses et des données fictives
      </span>
    </p>
  );
}
