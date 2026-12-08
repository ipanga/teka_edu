"""Provider interface. Engines are replaceable: the plan is engine-neutral data, only `synthesize` differs."""
import unicodedata


class UnknownPhoneme(ValueError):
    """A phoneme override uses a symbol the voice does not know (Piper would drop it silently)."""


class TTSProvider:
    id = "abstract"

    def describe(self):
        raise NotImplementedError

    def phonemize(self, text):
        raise NotImplementedError

    def inventory(self):
        raise NotImplementedError

    def synthesize(self, phonemes, settings):
        raise NotImplementedError

    def check_inventory(self, phonemes):
        inv = self.inventory()
        bad = sorted({c for c in unicodedata.normalize("NFD", phonemes) if c not in inv})
        if bad:
            raise UnknownPhoneme("symbols not in the voice inventory: %s (in %r)" % (bad, phonemes))
